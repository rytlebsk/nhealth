// 帳號相關的純函式：驗證規則與登入後的導向網址（與後端 auth.rs 的檢查一致）
import { t } from './i18n.js';
export const USERNAME_MAX = 32;
export const PASSWORD_MIN = 8;

// 後端用 chars().count() 算帳號長度、用 len()（位元組）算密碼長度，這裡照做以免前後端判斷不一致
const charCount = value => [...value].length;
const byteLength = value => new TextEncoder().encode(value).length;

// 回傳第一個不合格的欄位 { field, message }；全部合格回傳 null
export function credentialProblem({ username, password, confirm }, mode = 'login') {
  if (!username) return { field: 'username', message: t('login.needUsername') };
  if (charCount(username) > USERNAME_MAX) return { field: 'username', message: t('login.usernameTooLong', { max: USERNAME_MAX }) };
  if (!password) return { field: 'password', message: t('login.needPassword') };
  if (mode === 'register') {
    if (byteLength(password) < PASSWORD_MIN) return { field: 'password', message: t('login.passwordTooShort', { min: PASSWORD_MIN }) };
    if (password !== confirm) return { field: 'confirm', message: t('login.mismatch') };
  }
  return null;
}

// 只接受同網站、非登入頁的路徑，避免 ?next= 被拿來導向外部網站
export function safeNext(raw, base = location.href) {
  try {
    const url = new URL(raw || './', base);
    if (url.origin !== new URL(base).origin || url.pathname.endsWith('/login.html')) return './';
    return url.pathname + url.search + url.hash;
  } catch {
    return './';
  }
}

// 從目前頁面前往登入頁，登入後回到這裡
export const loginUrl = (here = location) => `login.html?next=${encodeURIComponent(here.pathname + here.search + here.hash)}`;
