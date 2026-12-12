import { loadStored, saveStored } from './model.js';
import { icon, hydrateIcons } from './icons.js';
import { toApiError } from './errors.js';
import { api, defaultPerPage, SORTS } from './api.js';
import { currentToken, hintsFor, applyHint, idHint } from './search-hints.js';
import { CHINESE_FLAGS, refreshFlags } from './language.js';
import { t, LOCALES, locale, translateDom } from './i18n.js';
import { isLoopbackHost } from './logs-model.js';
export { icon, hydrateIcons };
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeImage = value => { try { const url = new URL(value, location.href); return ['https:', 'http:'].includes(url.protocol) ? escape(url.href) : ''; } catch { return ''; } };
export const comicUrl = id => `comic.html?comic=${encodeURIComponent(id)}`;
export const readerUrl = (id, page = 1) => `reader.html?comic=${encodeURIComponent(id)}#page=${page}`;
// tag 為 { id, name, label }：查詢送 id，tag_name 只用來顯示標題（帶類型，例如 artist:xxx）
export const tagUrl = tag => `./?tag=${encodeURIComponent(tag.id)}&tag_name=${encodeURIComponent(tag.label ?? tag.name)}`;
// 每頁漫畫數設定以 5 為單位（5–100）
const PER_PAGE_STEP = 5, PER_PAGE_MIN = 5, PER_PAGE_MAX = 100;
const snapPerPage = value => Math.min(PER_PAGE_MAX, Math.max(PER_PAGE_MIN, Math.round(value / PER_PAGE_STEP) * PER_PAGE_STEP));
const darkQuery = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
const colors = ['purple', 'blue', 'green', 'rose', 'amber'];
// locale：'auto'（跟隨瀏覽器）或 LOCALES 裡的語言
// 解析 moye:settings：不合法或缺少的值一律用預設值。初始化和從 bfcache 解凍時共用
export const parseSettings = raw => ({ hand:raw?.hand === 'left' ? 'left' : 'right',theme:['light','dark'].includes(raw?.theme) ? raw.theme : 'auto',width:raw?.width === 'wide' ? 'wide' : 'normal',accent:colors.includes(raw?.accent) ? raw.accent : 'purple',protect:raw?.protect === 'on' ? 'on' : 'off',chineseFlag:typeof raw?.chineseFlag === 'string' && Object.hasOwn(CHINESE_FLAGS,raw.chineseFlag) ? raw.chineseFlag : 'cn',perPage:Number.isInteger(raw?.perPage) && raw.perPage >= PER_PAGE_MIN && raw.perPage <= PER_PAGE_MAX && raw.perPage % PER_PAGE_STEP === 0 ? raw.perPage : null,locale:Object.hasOwn(LOCALES,raw?.locale ?? '') ? raw.locale : 'auto' });
export const settings = parseSettings(loadStored('moye:settings', {}));
// 從 bfcache 解凍時重讀設定（可能在別頁改過）：先讀到新值再套用，applySettings 寫回的才不會是舊值。
// 介面語言變了回傳 'reload'（整頁文字要重畫），否則回傳 { perPageChanged } 讓清單頁自己決定要不要重載
export function restoreSettings() {
  const next = parseSettings(loadStored('moye:settings', {}));
  if (next.locale !== settings.locale) return 'reload';
  const perPageChanged = next.perPage !== settings.perPage;
  Object.assign(settings, next); applySettings(); refreshFlags();
  return { perPageChanged };
}
// 解凍時要做的事：各頁初始化時登記，app.js 在 pageshow（persisted）時依序執行
const restoreHooks = [];
export const onRestore = hook => { restoreHooks.push(hook); };
export async function runRestoreHooks(result) {
  for (const hook of restoreHooks) {
    try { await hook(result); } catch (error) { console.error(error); } // 單一 hook 出錯不影響其他 hook
  }
}
// theme 為 auto 時跟隨系統的深色模式設定
export const resolvedTheme = () => settings.theme === 'auto' ? (darkQuery?.matches ? 'dark' : 'light') : settings.theme;
// 目前登入的帳號（app.js 透過 mountUI 傳入）；登入頁為 null
let account = null;
let toastTimer;
export function toast(message) { const node=document.querySelector('#toast');node.textContent=message;node.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.classList.remove('visible'),3200); }
export function applySettings() {
  const {perPage,chineseFlag,locale,...display}=settings,theme=resolvedTheme();Object.assign(document.body.dataset,display,{theme});document.documentElement.dataset.theme=theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#23252c':'#f4f5f8');
  // 保護模式按鈕（頁首與閱讀頁 dock）：顯示「按下去會做什麼」
  const protectLabel=t(settings.protect==='on'?'toggles.protectTurnOff':'toggles.protectTurnOn');
  document.querySelectorAll('[data-ui="toggle-protect"]').forEach(button=>{button.innerHTML=icon(settings.protect==='on'?'eyeOff':'eye')+(button.classList.contains('dock-button')?`<span class="tooltip">${protectLabel}</span>`:'');button.setAttribute('aria-label',protectLabel);button.setAttribute('aria-pressed',String(settings.protect==='on'));if(!button.classList.contains('dock-button'))button.title=protectLabel;});
  const themeButton=document.querySelector('[data-ui="toggle-theme"]');
  if(themeButton){const label=t(theme==='dark'?'toggles.toLight':'toggles.toDark');themeButton.innerHTML=icon(theme==='dark'?'sun':'moon');themeButton.setAttribute('aria-label',label);themeButton.title=label;}
  const switchButton=document.querySelector('[data-ui="switch-hand"]');
  if(switchButton) {const toLeft=settings.hand==='right';switchButton.innerHTML=`${icon('switch')}<span>${t(toLeft?'toggles.handShortLeft':'toggles.handShortRight')}</span>`;switchButton.setAttribute('aria-label',t(toLeft?'toggles.handToLeft':'toggles.handToRight'));}
  saveStored('moye:settings',settings);
}
// 複製文字：用區網 http 開啟時沒有 navigator.clipboard（只在 HTTPS／localhost 提供），
// 或瀏覽器拒絕權限時，改用隱藏的 textarea
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* 改用下面的方法 */ }
  const area = document.createElement('textarea');
  area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.append(area); area.select();
  const ok = document.execCommand('copy'); area.remove();
  if (!ok) throw new Error('copy failed');
}
export function openPanel(title, html) { document.querySelector('#panel-title').textContent=title;document.querySelector('#panel-content').innerHTML=html;const panel=document.querySelector('#panel');hydrateIcons(panel);if(!panel.open)panel.showModal(); }
export function closePanel() { document.querySelector('#panel').close(); }
// 錯誤畫面共用：request_id 小字、Retry-After 倒數（docs/api-errors.md 第 5 節）
export const errorRef = error => error.requestId ? `<p class="error-ref">${escape(t('common.errorRef', { id: error.requestId }))}</p>` : '';
const retryTimers = new WeakMap();
export function holdRetry(button, seconds, label = t('common.reload')) {
  if (!button) return;
  clearTimeout(retryTimers.get(button));
  let left = Math.ceil(seconds) || 0;
  const tick = () => {
    if (left <= 0) { button.disabled = false; button.textContent = label; return; }
    button.disabled = true; button.textContent = t('common.retryIn', { seconds: left, label }); left--;
    retryTimers.set(button, setTimeout(tick, 1000));
  };
  tick();
}
export function showError(container, raw) {
  const error = toApiError(raw);
  const title = t([401, 403, 404].includes(error.status) ? `errorTitle.${error.status}` : 'errorTitle.other');
  container.innerHTML = `<div class="empty-state" role="alert"><h2>${title}</h2><p>${escape(error.message)}</p>${error.retryable ? `<button class="primary-button" data-ui="reload">${t('common.reload')}</button> ` : ''}<a class="${error.retryable ? 'quiet-button' : 'primary-button'}" href="./">${t('common.backHome')}</a>${errorRef(error)}</div>`;
  if (error.retryable) holdRetry(container.querySelector('[data-ui="reload"]'), error.retryAfter);
}
// 有類型的標籤：「type:」前綴依類型上色並加粗（顏色規範在 pages.css），名稱維持一般樣式
export function tagLinks(tags) { return `<div class="tags">${tags.map(tag=>`<a class="tag" href="${escape(tagUrl(tag))}"${tag.type ? ` data-type="${escape(tag.type)}"` : ''}>${tag.type ? `<span class="tag-type">${escape(tag.type)}:</span>` : ''}${escape(tag.name)}</a>`).join('')}</div>`; }
// 設定面板的暫存值：調整時只改 draft，按「儲存設定」才一次套用
let draft = null;
function segmented(key, label, options, current = draft[key]) { return `<div class="segmented" role="group" aria-label="${label}">${options.map(([value,name])=>`<button type="button" data-setting="${key}" data-value="${value}" aria-pressed="${String(current)===String(value)}">${name}</button>`).join('')}</div>`; }
// 一個設定區塊：標題、說明（可省略）、控制項
const group = (title, desc, control, extra = '') => `<div class="setting-group"${extra}><h3>${title}</h3>${desc ? `<p>${desc}</p>` : ''}${control}</div>`;
export function showSettings() {
  draft = { ...settings, perPage: snapPerPage(defaultPerPage()) };
  const perPageText = t('settings.perPageValue', { count: draft.perPage });
  const accountGroup = account ? `<div class="setting-group account-group"><h3>${t('settings.account')}</h3><p>${t('settings.signedInAs', { name: `<strong>${escape(account.username)}</strong>` })}</p><button type="button" class="quiet-button" data-ui="logout">${icon('logout')}${t('common.logout')}</button></div>` : '';
  openPanel(t('settings.title'), `<form class="settings-form" data-form="settings">${accountGroup}`
    + group(t('settings.locale'), '', segmented('locale', t('settings.locale'), [['auto', t('settings.localeAuto')], ...Object.entries(LOCALES).map(([value, { name }]) => [value, name])]))
    + group(t('settings.hand'), t('settings.handDesc'), segmented('hand', t('settings.hand'), [['left', t('settings.handLeft')], ['right', t('settings.handRight')]]))
    + group(t('settings.protect'), t('settings.protectDesc'), segmented('protect', t('settings.protect'), [['off', t('settings.protectOff')], ['on', t('settings.protectOn')]]))
    + group(t('settings.theme'), t('settings.themeDesc'), segmented('theme', t('settings.theme'), [['auto', t('settings.themeAuto')], ['light', t('settings.themeLight')], ['dark', t('settings.themeDark')]]))
    + `<div class="setting-group"><h3 id="accent-title">${t('settings.accent')}</h3><div class="theme-options" role="group" aria-labelledby="accent-title">${colors.map(value=>`<button type="button" class="theme-option" data-setting="accent" data-value="${value}" aria-pressed="${draft.accent===value}"><span class="theme-swatch" aria-hidden="true">${icon('check')}</span><span>${t(`colors.${value}`)}</span></button>`).join('')}</div></div>`
    + group(t('settings.width'), t('settings.widthDesc'), segmented('width', t('settings.width'), [['normal', t('settings.widthNormal')], ['wide', t('settings.widthWide')]]))
    + group(t('settings.chineseFlag'), t('settings.chineseFlagDesc'), `<div class="segmented flag-options" role="group" aria-label="${t('settings.chineseFlag')}">${Object.entries(CHINESE_FLAGS).map(([value,flag])=>`<button type="button" data-setting="chineseFlag" data-value="${value}" aria-pressed="${draft.chineseFlag===value}"><span class="lang-flag" aria-hidden="true">${flag.html}</span>${flag.label}</button>`).join('')}</div>`)
    + group(t('settings.perPage'), t('settings.perPageDesc'), `<div class="range-setting"><input id="per-page" type="range" min="${PER_PAGE_MIN}" max="${PER_PAGE_MAX}" step="${PER_PAGE_STEP}" value="${draft.perPage}" aria-label="${t('settings.perPage')}" aria-valuetext="${perPageText}"><output for="per-page" id="per-page-value">${perPageText}</output></div>`)
    // 日誌 API 只接受本機連線，用區網網址開的頁面不顯示入口
    + `<div class="settings-links"><button type="button" class="quiet-button" data-ui="shortcuts">${icon('keyboard')}${t('settings.shortcuts')}</button>${isLoopbackHost() ? `<a class="quiet-button" href="logs.html">${icon('terminal')}${t('logs.open')}</a>` : ''}</div><div class="settings-actions"><button type="button" class="quiet-button" data-ui="close">${t('common.cancel')}</button><button type="submit" class="primary-button">${t('settings.save')}</button></div></form>`);
}
// 一次套用設定面板的所有變更
function saveSettings(next) {
  const perPageChanged=next.perPage!==defaultPerPage(), localeChanged=next.locale!==settings.locale;
  if(!perPageChanged)next.perPage=settings.perPage; // 沒動滑桿就不把預設值寫進設定
  Object.assign(settings,next);draft=null;applySettings();refreshFlags();closePanel();
  // 主頁清單（非收藏）改用新的每頁筆數：從第 1 頁重新載入，並移除網址上覆寫用的 per_page
  const url=new URL(location.href);
  if(perPageChanged&&document.body.dataset.view==='home'&&url.searchParams.get('favorites')!=='1'){url.searchParams.delete('page');url.searchParams.delete('per_page');location.assign(url);return;}
  // 換語言：整頁的文字都要重畫，直接重新載入最簡單可靠
  if(localeChanged){location.reload();return;}
  toast(t('settings.saved'));
}
// 登入頁的語言選單：立即儲存並重新載入
export function changeLocale(value) {
  settings.locale = Object.hasOwn(LOCALES, value) ? value : 'auto';
  applySettings(); location.reload();
}
// 登出後回到登入頁；失敗（例如連不上）就留在原頁提示
async function logout() {
  try { await api.logout(); location.replace('login.html'); }
  catch (raw) { toast(t('toggles.logoutFailed', { message: toApiError(raw).message })); }
}
// 品牌名稱：中文介面附上小字 moye，英文介面名稱本身就是 Moye
export const brandName = () => `${t('app.name')}${locale() === 'en' ? '' : '<span class="brand-en">moye</span>'}`;
// 頁首搜尋框：原生 GET 表單，不靠 JS 也能送到首頁 ?q=；在首頁時預先填入目前的關鍵字，並保留目前的排序
function searchForm() {
  const params = new URLSearchParams(location.search), home = document.body.dataset.view === 'home';
  const query = home ? (params.get('q') ?? '').trim() : '', sort = home ? params.get('sort') : null;
  return `<form class="site-search" role="search" action="./" data-form="search"><span class="site-search-icon">${icon('search')}</span>`
    + `<input type="search" name="q" value="${escape(query)}" placeholder="${escape(t('header.searchPlaceholder'))}" aria-label="${escape(t('header.search'))}" autocomplete="off" spellcheck="false" enterkeyhint="search" role="combobox" aria-expanded="false" aria-controls="search-hints" aria-autocomplete="list">`
    + (SORTS.includes(sort) ? `<input type="hidden" name="sort" value="${escape(sort)}">` : '')
    + `<ul class="search-hints" id="search-hints" role="listbox" aria-label="${escape(t('header.searchHints'))}" hidden></ul></form>`;
}
// 提示的說明文字：時間單位與語言名稱依介面語言顯示（7 天／7 days、英文／English），否定的提示加上「排除」
const describeHint = ({ key, params }) => {
  const time = params.unit ? t(`hints.unit.${params.unit}`, { count: params.count }) : '';
  const name = params.language ? t(`languages.${params.language}`) : '';
  const text = t(key, { ...params, time, name });
  return params.negated ? t('hints.not', { text }) : text;
};
// 語法提示彈窗（ARIA combobox）：↑↓ 選擇，Enter／Tab 套用選中的提示，Esc 關閉；沒選中時 Enter 照原文送出
function mountSearch(form) {
  const input = form.querySelector('input[name="q"]'), list = form.querySelector('#search-hints');
  let hints = [], active = -1, range = null;
  const close = () => {
    hints = []; active = -1; range = null; list.hidden = true; list.replaceChildren();
    input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
  };
  const render = () => {
    list.replaceChildren(...hints.map((hint, index) => {
      const option = document.createElement('li'), value = document.createElement('code'), note = document.createElement('span');
      option.id = `search-hint-${index}`; option.dataset.index = index;
      option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === active));
      value.textContent = hint.value; note.textContent = describeHint(hint);
      option.append(value, note);
      return option;
    }));
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    if (active >= 0) { input.setAttribute('aria-activedescendant', `search-hint-${active}`); list.children[active].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const update = () => {
    if (input.selectionStart !== input.selectionEnd) return close(); // 選取一段文字時不提示
    const token = currentToken(input.value, input.selectionStart ?? input.value.length);
    const open = idHint(input.value); // 只打一個 id 時，第一個提示是直接開資料頁
    const next = [...(open ? [open] : []), ...hintsFor(token.token)];
    if (!next.length) return close();
    const same = range && range.start === token.start && next.length === hints.length && next.every((hint, i) => hint.value === hints[i].value);
    if (!same) active = -1; // 提示換了就取消選取
    range = token; hints = next; render();
  };
  const apply = index => {
    if (hints[index].open) { location.assign(comicUrl(hints[index].params.id)); return; }
    const result = applyHint(input.value, range, hints[index].value);
    input.value = result.text; input.focus(); input.setSelectionRange(result.caret, result.caret); close();
  };
  input.addEventListener('input', update);
  input.addEventListener('click', update);
  input.addEventListener('keyup', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) update(); });
  input.addEventListener('blur', close);
  addEventListener('pagehide', close); // 離開前收起，從 bfcache 解凍回來時才不會還開著
  input.addEventListener('keydown', event => {
    if (list.hidden || event.isComposing) return; // 輸入法選字中的 Enter 不處理
    const last = hints.length - 1;
    if (event.key === 'ArrowDown') { event.preventDefault(); active = active >= last ? 0 : active + 1; render(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); active = active <= 0 ? last : active - 1; render(); }
    else if ((event.key === 'Enter' || event.key === 'Tab') && active >= 0) { event.preventDefault(); apply(active); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); } // 擋掉 type=search 按 Esc 清空的預設行為
  });
  // 先擋掉 mousedown，點選項時輸入框才不會先失焦把彈窗關掉
  list.addEventListener('mousedown', event => event.preventDefault());
  list.addEventListener('click', event => { const option = event.target.closest('[role="option"]'); if (option) apply(Number(option.dataset.index)); });
  form.addEventListener('submit', event => {
    const query = input.value.trim();
    if (!query) { event.preventDefault(); input.focus(); return; } // 空的不送出
    input.value = query;
  });
}
const SHORTCUTS = [['next','↓','→','Space'],['previous','↑','←'],['detail','Home'],['last','End'],['overview','G'],['favorite','F'],['hand','H'],['protect','B'],['close','Esc']];
export function mountUI(user = null) {
  account = user;
  translateDom();
  const header=document.querySelector('#site-header');
  const withSearch=document.body.dataset.view!=='logs'; // 日誌頁有自己的搜尋框，不放漫畫搜尋
  if(header)header.innerHTML=`<a class="brand" href="./" aria-label="${t('app.homeLabel')}"><span class="brand-icon">${icon('book')}</span><span>${brandName()}</span></a>${withSearch ? searchForm() : ''}<nav class="header-actions" aria-label="${t('header.nav')}"><a class="icon-button" href="./?favorites=1" aria-label="${t('header.library')}" title="${t('header.library')}">${icon('library')}</a><button class="icon-button" data-ui="toggle-protect"></button><button class="icon-button" data-ui="toggle-theme"></button><button class="icon-button" data-ui="settings" aria-label="${t('settings.title')}">${icon('sliders')}</button>${account ? `<span class="account-chip" title="${escape(t('header.signedInAs', { name: account.username }))}">${icon('user')}<span>${escape(account.username)}</span></span><button class="icon-button" data-ui="logout" aria-label="${t('common.logout')}" title="${t('common.logout')}">${icon('logout')}</button>` : ''}</nav>`;
  document.body.insertAdjacentHTML('beforeend',`<dialog id="panel" aria-labelledby="panel-title"><div class="panel-header"><h2 id="panel-title"></h2><button class="icon-button" data-ui="close" aria-label="${t('common.close')}">${icon('close')}</button></div><div id="panel-content"></div></dialog><div class="toast" id="toast" role="status" aria-live="polite"></div><div id="page-announcement" class="sr-only" aria-live="polite"></div>`);
  const search=header?.querySelector('[data-form="search"]');if(search)mountSearch(search);
  applySettings();
  darkQuery?.addEventListener?.('change',()=>{if(settings.theme==='auto')applySettings();});
  document.addEventListener('click',event=>{
    const setting=event.target.closest('[data-setting]');
    if(setting&&draft){draft[setting.dataset.setting]=setting.dataset.value;setting.parentElement.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button===setting)));return;}
    const action=event.target.closest('[data-ui]')?.dataset.ui;
    if(action==='settings')showSettings();
    if(action==='close')closePanel();
    if(action==='logout')logout();
    if(action==='reload')location.reload();
    if(action==='toggle-protect'){settings.protect=settings.protect==='on'?'off':'on';applySettings();toast(t(settings.protect==='on'?'toggles.protectOnToast':'toggles.protectOffToast'));}
    if(action==='toggle-theme'){settings.theme=resolvedTheme()==='dark'?'light':'dark';applySettings();toast(t(settings.theme==='dark'?'toggles.darkToast':'toggles.lightToast'));}
    if(action==='switch-hand'){settings.hand=settings.hand==='left'?'right':'left';applySettings();toast(t(settings.hand==='left'?'toggles.handLeftToast':'toggles.handRightToast'));}
    if(action==='shortcuts')openPanel(t('shortcuts.title'),`<p class="panel-note">${t('shortcuts.note')}</p><dl class="shortcuts">${SHORTCUTS.map(([key,...keys])=>`<div><dt>${t(`shortcuts.${key}`)}</dt><dd>${keys.map(k=>`<kbd>${k}</kbd>`).join('')}</dd></div>`).join('')}</dl>`);
  });
  document.addEventListener('input',event=>{
    if(event.target.id!=='per-page'||!draft)return;
    draft.perPage=snapPerPage(Number(event.target.value));
    const text=t('settings.perPageValue',{count:draft.perPage});
    document.querySelector('#per-page-value').textContent=text;event.target.setAttribute('aria-valuetext',text);
  });
  document.addEventListener('submit',event=>{
    if(event.target.dataset?.form!=='settings'||!draft)return;
    event.preventDefault();
    saveSettings({...draft});
  });
  // 離開前收起設定面板（丟掉未儲存的 draft）和 toast，從 bfcache 解凍回來時才不會還開著
  addEventListener('pagehide',()=>{const panel=document.querySelector('#panel');if(panel?.open)panel.close();draft=null;clearTimeout(toastTimer);document.querySelector('#toast')?.classList.remove('visible');});
  const panel=document.querySelector('#panel');panel.addEventListener('click',event=>{if(event.target===panel){const rect=panel.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closePanel();}});
}
