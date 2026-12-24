const STORAGE_KEY_USERNAME = 'username';
const STORAGE_KEY_PASSWORD = 'password';
const STORAGE_SALT = 'L3arN_He1per_4.@_lS_G0od!';
const UTF8_PREFIX = 'u8:';

const textToChars = (text: string) => text.split('').map((c) => c.charCodeAt(0));
const byteHex = (n: number) => `0${Number(n).toString(16)}`.slice(-2);
const applySaltToChar = (salt: string) => (code: number) =>
  textToChars(salt).reduce((a, b) => a ^ b, code);

const hasNonLatin1 = (text: string) => {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0xff) return true;
  }
  return false;
};

const cipher = (salt: string) => (text: string) => {
  const apply = applySaltToChar(salt);
  if (!hasNonLatin1(text)) {
    return textToChars(text).map(apply).map(byteHex).join('');
  }
  const bytes = Array.from(new TextEncoder().encode(text));
  return UTF8_PREFIX + bytes.map(apply).map(byteHex).join('');
};

const decipher = (salt: string) => (encoded: string) => {
  const apply = applySaltToChar(salt);
  if (encoded.startsWith(UTF8_PREFIX)) {
    const hexBody = encoded.slice(UTF8_PREFIX.length);
    const matches = hexBody.match(/.{1,2}/g);
    if (!matches) return '';
    const bytes = new Uint8Array(matches.map((hex) => apply(Number.parseInt(hex, 16))));
    return new TextDecoder().decode(bytes);
  }
  const matches = encoded.match(/.{1,2}/g);
  if (!matches) return '';
  return matches
    .map((hex) => Number.parseInt(hex, 16))
    .map(apply)
    .map((charCode) => String.fromCharCode(charCode))
    .join('');
};

export async function storeCredential(username: string, password: string) {
  if (!username || !password) return;
  const cipherImpl = cipher(STORAGE_SALT);
  await browser.storage.local.set({
    [STORAGE_KEY_USERNAME]: cipherImpl(username),
    [STORAGE_KEY_PASSWORD]: cipherImpl(password),
  });
}

export async function getStoredCredential() {
  const res = await browser.storage.local.get([STORAGE_KEY_USERNAME, STORAGE_KEY_PASSWORD]);
  const username = res[STORAGE_KEY_USERNAME];
  const password = res[STORAGE_KEY_PASSWORD];
  if (
    typeof username === 'string' &&
    username.length > 0 &&
    typeof password === 'string' &&
    password.length > 0
  ) {
    const decipherImpl = decipher(STORAGE_SALT);
    const decodedUsername = decipherImpl(username);
    const decodedPassword = decipherImpl(password);
    if (decodedUsername && decodedPassword) {
      return {
        username: decodedUsername,
        password: decodedPassword,
      };
    }
  }
  return undefined;
}
