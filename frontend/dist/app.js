import { mountUI, showError } from './ui.js';
import { api, onUnauthorized } from './api.js';
import { loginUrl } from './auth.js';
import { toApiError } from './errors.js';
import { translateDom } from './i18n.js';
// Refresh persisted state when the browser restores an earlier document from memory.
window.addEventListener('pageshow', event => { if(event.persisted)location.reload(); });
const view = document.body.dataset.view;
translateDom(); // 先換掉 HTML 裡的靜態文字（載入中提示等），不必等「我是誰」的請求
// 全站都要先登入：先問後端「我是誰」，沒登入就導到登入頁，登入後再回來
async function signedInUser() {
  if (view === 'login' || view === 'logs') return null; // 日誌頁不需要登入：後端只檢查是否為本機連線
  onUnauthorized(() => location.replace(loginUrl())); // 之後任何請求遇到 401（例如 session 過期）也導向登入頁
  try { return await api.me(); }
  catch (raw) { if (toApiError(raw).status === 401) return new Promise(() => {}); throw raw; } // 已在導向中，不再往下執行
}
let user = null, failure = null;
try { user = await signedInUser(); } catch (error) { failure = error; }
mountUI(user);
try {
  if (failure) throw failure;
  if (view === 'login') await (await import('./login.js')).initLogin();
  else if (view === 'logs') await (await import('./logs.js')).initLogs();
  else if (view === 'reader') await (await import('./reader.js')).initReader();
  else if (view === 'detail') await (await import('./detail.js')).initDetail();
  else await (await import('./catalog.js')).initCatalog();
} catch (error) { showError(document.querySelector('main'), error); }
