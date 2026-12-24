import { defineExtensionMessaging } from '@webext-core/messaging';

import { LEARN_TSINGHUA_LOGIN_URL } from '../constants';
import { storeCredential } from './auth';
import { hasPermission } from './permission';

const STORAGE_KEY_FINGER = 'finger';
const FINGER_TIMEOUT_MS = 15_000;
const LEARN_PORTAL_PREFIX = 'https://learn.tsinghua.edu.cn/f/wlxt/';

export interface FingerData {
  fingerPrint: string;
  fingerGenPrint: string;
  fingerGenPrint3: string;
}

export class TabAutoRoamedError extends Error {
  constructor() {
    super('TAB_AUTO_ROAMED');
    this.name = 'TabAutoRoamedError';
  }
}

export function isValidFingerData(value: unknown): value is FingerData {
  return (
    typeof value === 'object' &&
    value !== null &&
    'fingerPrint' in value &&
    typeof value.fingerPrint === 'string' &&
    value.fingerPrint.length > 0 &&
    'fingerGenPrint' in value &&
    typeof value.fingerGenPrint === 'string' &&
    'fingerGenPrint3' in value &&
    typeof value.fingerGenPrint3 === 'string'
  );
}

async function getStoredFinger(): Promise<FingerData | undefined> {
  const { [STORAGE_KEY_FINGER]: finger } = await browser.storage.session.get([STORAGE_KEY_FINGER]);
  if (isValidFingerData(finger)) {
    return finger;
  }
  return undefined;
}

export async function storeFinger(finger: FingerData): Promise<FingerData> {
  if (!finger.fingerPrint) return finger;
  const existing = await getStoredFinger();
  const merged: FingerData = {
    fingerPrint: finger.fingerPrint,
    fingerGenPrint: finger.fingerGenPrint || existing?.fingerGenPrint || '',
    fingerGenPrint3: finger.fingerGenPrint3 || existing?.fingerGenPrint3 || '',
  };
  await browser.storage.session.set({ [STORAGE_KEY_FINGER]: merged });
  return merged;
}

export interface CredentialPayload {
  username: string;
  password: string;
}

interface ProtocolMap {
  sendFinger(finger: FingerData): void;
  saveCredential(credential: CredentialPayload): void;
}

const { onMessage, sendMessage } = defineExtensionMessaging<ProtocolMap>();

export { onMessage, sendMessage };

const activeFingerTabIds = new Set<number>();
const fingerWaiters = new Set<(finger: FingerData) => void>();
let listenerInitialized = false;
let inFlightFingerPromise: Promise<FingerData> | undefined;

export function isFingerTab(tabId?: number): boolean {
  return tabId !== undefined && activeFingerTabIds.has(tabId);
}

export function initFingerListener(): void {
  if (listenerInitialized) return;
  listenerInitialized = true;
  onMessage('sendFinger', async (msg) => {
    const data = msg.data;
    if (!isValidFingerData(data)) return;
    const stored = await storeFinger(data);
    for (const resolve of [...fingerWaiters]) {
      resolve(stored);
    }
  });
  onMessage('saveCredential', async (msg) => {
    const { username, password } = msg.data ?? {};
    if (typeof username === 'string' && typeof password === 'string' && username && password) {
      await storeCredential(username, password);
    }
  });
}

export async function getFinger(): Promise<FingerData> {
  const cached = await getStoredFinger();
  if (cached) return cached;

  if (inFlightFingerPromise) {
    return inFlightFingerPromise;
  }

  inFlightFingerPromise = (async () => {
    if (!(await hasPermission())) {
      throw new Error('No permission to access learn.tsinghua.edu.cn');
    }

    initFingerListener();

    const tab = await browser.tabs.create({ url: LEARN_TSINGHUA_LOGIN_URL, active: false });
    const tabId = tab.id;
    if (tabId !== undefined) {
      activeFingerTabIds.add(tabId);
    }

    try {
      return await new Promise<FingerData>((resolve, reject) => {
        let settled = false;

        const cleanup = () => {
          fingerWaiters.delete(onFinger);
          browser.tabs.onUpdated.removeListener(onTabUpdated);
          browser.tabs.onRemoved.removeListener(onTabRemoved);
          clearTimeout(timer);
        };

        const finishResolve = (finger: FingerData) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(finger);
        };

        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };

        const onFinger = (finger: FingerData) => {
          finishResolve(finger);
        };

        const onTabUpdated = (
          updatedTabId: number,
          changeInfo: Browser.tabs.OnUpdatedInfo,
          updatedTab: Browser.tabs.Tab,
        ) => {
          if (tabId === undefined || updatedTabId !== tabId) return;
          const url = updatedTab.url ?? changeInfo.url;
          if (changeInfo.status === 'complete' && url?.startsWith(LEARN_PORTAL_PREFIX)) {
            finishReject(new TabAutoRoamedError());
          }
        };

        const onTabRemoved = (removedTabId: number) => {
          if (tabId !== undefined && removedTabId === tabId) {
            finishReject(new Error('TIMEOUT'));
          }
        };

        const timer = setTimeout(() => {
          finishReject(new Error('TIMEOUT'));
        }, FINGER_TIMEOUT_MS);

        fingerWaiters.add(onFinger);
        browser.tabs.onUpdated.addListener(onTabUpdated);
        browser.tabs.onRemoved.addListener(onTabRemoved);
      });
    } finally {
      if (tabId !== undefined) {
        activeFingerTabIds.delete(tabId);
        await browser.tabs.remove(tabId).catch(() => {});
      }
    }
  })();

  try {
    return await inFlightFingerPromise;
  } finally {
    inFlightFingerPromise = undefined;
  }
}
