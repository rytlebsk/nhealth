import { mountUI, showError, restoreSettings, runRestoreHooks } from './ui.js';
import { api, onUnauthorized } from './api.js';
import { loginUrl } from './auth.js';
import { toApiError } from './errors.js';
import { translateDom } from './i18n.js';
const view = document.body.dataset.view;
// 從 bfcache 解凍（按上一頁）時不整頁重載，只更新可能變舊的東西：設定、登入帳號、各頁登記的 hook
window.addEventListener('pageshow', event => { if(event.persisted)restorePage(); });
async function restorePage() {
  const result = restoreSettings();
  if (result === 'reload') { location.reload(); return; } // 介面語言變了，整頁文字要重畫
  // 登入頁、日誌頁不需要登入，只要重新套用設定
  if (view === 'login' || view === 'logs') return;
  try {
    const me = await api.me(); // 401 時 onUnauthorized 已經會導去登入頁
    if (me.username !== user?.username) { location.reload(); return; } // 在別頁換了帳號
  } catch (raw) {
    if (toApiError(raw).status === 401) return; // 已在導向登入頁
    // 網路錯誤：維持現有畫面
  }
  await runRestoreHooks(result);
}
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
