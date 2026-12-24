import { storeCredential } from '../src/utils/auth';
import { type FingerData, sendMessage } from '../src/utils/finger';

const FINGER_POLL_INTERVAL_MS = 50;
const FINGER_POLL_TIMEOUT_MS = 2500;

async function readFinger3FromIndexedDB(): Promise<string> {
  try {
    if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
      return '';
    }
    const dbs = await indexedDB.databases();
    const lfInfo = dbs.find((db) => db.name === 'localforage');
    if (!lfInfo?.version) return '';

    return await new Promise<string>((resolve) => {
      const req = indexedDB.open('localforage', lfInfo.version);
      req.onerror = () => resolve('');
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('keyvaluepairs')) {
            db.close();
            resolve('');
            return;
          }
          const tx = db.transaction('keyvaluepairs', 'readonly');
          const store = tx.objectStore('keyvaluepairs');
          const getReq = store.get('browser_fp');
          getReq.onerror = () => {
            db.close();
            resolve('');
          };
          getReq.onsuccess = () => {
            const val = getReq.result;
            if (typeof val === 'string' && val && val !== 'undefined' && !val.startsWith('[202')) {
              db.close();
              resolve(val);
              return;
            }
            const allKeysReq = store.getAllKeys();
            allKeysReq.onerror = () => {
              db.close();
              resolve('');
            };
            allKeysReq.onsuccess = () => {
              const legacyKey = allKeysReq.result.find(
                (k): k is string => typeof k === 'string' && k.endsWith('fingerKey'),
              );
              if (!legacyKey) {
                db.close();
                resolve('');
                return;
              }
              const legacyReq = store.get(legacyKey);
              legacyReq.onerror = () => {
                db.close();
                resolve('');
              };
              legacyReq.onsuccess = () => {
                db.close();
                const legacyVal = legacyReq.result;
                resolve(
                  typeof legacyVal === 'string' && legacyVal !== 'undefined' ? legacyVal : '',
                );
              };
            };
          };
        } catch {
          db.close();
          resolve('');
        }
      };
    });
  } catch {
    return '';
  }
}

function readDomFinger(): { fingerPrint: string; genFinger: string } {
  const fingerPrint = document.querySelector<HTMLInputElement>('#fingerPrint')?.value.trim() ?? '';
  const genFinger = (
    document.querySelector<HTMLInputElement>('#fingerGenPrint3')?.value ||
    document.querySelector<HTMLInputElement>('#fingerGenPrint')?.value ||
    ''
  ).trim();
  return { fingerPrint, genFinger };
}

async function collectFingerData(): Promise<FingerData | undefined> {
  let idbGenFinger = await readFinger3FromIndexedDB();
  const deadline = Date.now() + FINGER_POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const { fingerPrint, genFinger: domGenFinger } = readDomFinger();
    const genFinger = domGenFinger || idbGenFinger;
    if (fingerPrint && genFinger) {
      return {
        fingerPrint,
        fingerGenPrint: genFinger,
        fingerGenPrint3: genFinger,
      };
    }
    await new Promise((r) => setTimeout(r, FINGER_POLL_INTERVAL_MS));
    if (!idbGenFinger) {
      idbGenFinger = await readFinger3FromIndexedDB();
    }
  }

  const { fingerPrint, genFinger: domGenFinger } = readDomFinger();
  if (!fingerPrint) return undefined;
  const genFinger = domGenFinger || idbGenFinger || (await readFinger3FromIndexedDB());
  return {
    fingerPrint,
    fingerGenPrint: genFinger,
    fingerGenPrint3: genFinger,
  };
}

async function reportFinger(): Promise<void> {
  try {
    const fingerData = await collectFingerData();
    if (fingerData) {
      await sendMessage('sendFinger', fingerData);
    }
  } catch (_e) {}
}

export default defineContentScript({
  matches: [
    'https://id.tsinghua.edu.cn/do/off/ui/auth/login/*',
    'https://id.tsinghua.edu.cn/f/login*',
  ],
  async main(_ctx) {
    void reportFinger();

    const form =
      document.querySelector<HTMLFormElement>('#theform') ??
      document.querySelector<HTMLFormElement>('#zhmi');
    if (!form) return;
    const btn = form.querySelector<HTMLElement>('a.btn, button.btn');
    if (!btn) return;
    const userInput =
      form.querySelector<HTMLInputElement>('#i_user') ??
      form.querySelector<HTMLInputElement>('#username');
    const passInput =
      form.querySelector<HTMLInputElement>('#i_pass') ??
      form.querySelector<HTMLInputElement>('#password');
    if (!userInput || !passInput) return;

    let label: string;
    let hint: string;
    if ((btn.textContent ?? '').includes('登录')) {
      label = '启用 Learn Helper 自动登录（此复选框由插件添加，悬浮可查看详情）';
      hint = '在 Learn Helper 中保存本次登录信息，打开 Learn Helper 时即可自动登录';
    } else {
      label = 'Enable Learn Helper auto login (added by extension, hover to see details)';
      hint = 'Save current credentials in Learn Helper for auto login';
    }

    const tmp = document.createElement('div');
    tmp.innerHTML = `<div style="display: flex; align-items: flex-start; color: #2e2e3f; text-align: left; margin-top: 6px;">
        <input type="checkbox" id="helperSave" style="margin-top: 5px; cursor: pointer;">
        <label for="helperSave" style="margin-left: 8px; line-height: 1.6; font-weight: normal; cursor: pointer; margin-bottom: 0;" title="${hint}">${label}</label>
      </div>`;
    const checkboxRow = tmp.firstElementChild!;
    const singleLoginBox = form
      .querySelector<HTMLInputElement>('input[name="singleLogin"]')
      ?.closest('div');
    if (singleLoginBox?.parentElement === form) {
      singleLoginBox.insertAdjacentElement('afterend', checkboxRow);
    } else if (form.children.length > 3) {
      form.insertBefore(checkboxRow, form.children[3]);
    } else {
      form.insertBefore(checkboxRow, btn.parentElement === form ? btn : btn.parentElement);
    }

    const saveCheckbox = form.querySelector<HTMLInputElement>('#helperSave')!;

    const persistCredential = async (username: string, password: string) => {
      await Promise.allSettled([
        storeCredential(username, password),
        sendMessage('saveCredential', { username, password }),
      ]);
      console.log('Learn Helper: Credential saved');
    };

    const saveCredentialIfNeeded = async () => {
      const username = userInput.value.trim();
      const password = passInput.value;
      const save = saveCheckbox.checked;

      if (save && username && password) {
        await persistCredential(username, password);
      }
    };

    // Save immediately when checkbox is checked or inputs change while checked
    // so form navigation can never abort an in-flight storage write.
    saveCheckbox.addEventListener('change', () => {
      void saveCredentialIfNeeded();
    });
    userInput.addEventListener('input', () => {
      void saveCredentialIfNeeded();
    });
    userInput.addEventListener('change', () => {
      void saveCredentialIfNeeded();
    });
    passInput.addEventListener('input', () => {
      void saveCredentialIfNeeded();
    });
    passInput.addEventListener('change', () => {
      void saveCredentialIfNeeded();
    });

    // Also capture right before click / submit / Enter key
    for (const eventName of ['pointerdown', 'mousedown', 'click'] as const) {
      btn.addEventListener(
        eventName,
        () => {
          void saveCredentialIfNeeded();
        },
        true,
      );
    }

    for (const inputEl of [userInput, passInput]) {
      inputEl.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Enter' || e.keyCode === 13) {
            void saveCredentialIfNeeded();
          }
        },
        true,
      );
    }

    form.addEventListener(
      'submit',
      () => {
        void saveCredentialIfNeeded();
      },
      true,
    );
  },
});
