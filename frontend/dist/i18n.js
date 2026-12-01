// 介面多語系：字典在 locales/，以 t('分類.鍵', { 參數 }) 取字串。
// 語言決定順序：閱讀設定 moye:settings.locale → 瀏覽器語言（navigator.languages）→ 英文。
// 某語言缺字時退回繁體中文，再缺就顯示 key 本身，方便發現漏翻。
import zhHant from './locales/zh-Hant.js';
import zhHans from './locales/zh-Hans.js';
import en from './locales/en.js';

// name 用該語言自己的寫法顯示（語言選單的慣例）
export const LOCALES = {
  'zh-Hant': { name: '繁體中文', dict: zhHant },
  'zh-Hans': { name: '简体中文', dict: zhHans },
  en: { name: 'English', dict: en },
};
const FALLBACK = 'zh-Hant';

// 瀏覽器語言標籤 → 支援的語言；zh-CN、zh-SG、zh-Hans 為簡體，其餘中文（含只寫 zh）為繁體
export function matchLocale(tags = []) {
  for (const tag of tags) {
    const value = String(tag).toLowerCase();
    if (value === 'zh' || value.startsWith('zh-')) return /hans|-cn|-sg|-my/.test(value) ? 'zh-Hans' : 'zh-Hant';
    if (value === 'en' || value.startsWith('en-')) return 'en';
  }
  return null;
}

function storedLocale() {
  try { return JSON.parse(localStorage.getItem('moye:settings'))?.locale; } catch { return null; }
}
export function resolveLocale() {
  const stored = storedLocale();
  if (Object.hasOwn(LOCALES, stored ?? '')) return stored;
  const nav = globalThis.navigator;
  return matchLocale(nav?.languages?.length ? nav.languages : [nav?.language]) ?? 'en';
}

let current = null;
export const locale = () => (current ??= resolveLocale());
// 測試或切換語言時使用；傳入不支援的值則重新依設定與瀏覽器判斷
export function setLocale(value) { current = Object.hasOwn(LOCALES, value ?? '') ? value : resolveLocale(); }

const lookup = (dict, key) => key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dict);
export const hasMessage = key => lookup(LOCALES[locale()].dict, key) !== undefined || lookup(LOCALES[FALLBACK].dict, key) !== undefined;

export function t(key, params = {}) {
  const value = lookup(LOCALES[locale()].dict, key) ?? lookup(LOCALES[FALLBACK].dict, key) ?? key;
  const text = typeof value === 'function' ? value(params) : String(value);
  return text.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(params, name) ? String(params[name]) : match));
}

// HTML 裡的靜態文字：data-i18n 換文字、data-i18n-label 換 aria-label
export function translateDom(root = document) {
  document.documentElement.lang = locale();
  root.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  root.querySelectorAll('[data-i18n-label]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.i18nLabel)); });
}

// 頁面標題：「標題 — 墨頁」
export const pageTitle = title => `${title} — ${t('app.name')}`;
