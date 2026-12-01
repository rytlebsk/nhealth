import { loadStored } from './model.js';
import { t } from './i18n.js';
// 漫畫語言（後端 comic.language）→ 國旗。未知語言（含 "unknown"）不顯示。
// 國旗用 emoji，字型由 Noto Color Emoji 提供：Windows 內建字型不畫國旗。
// tagId 是來源的語言標籤 id，與後端 comic.rs 的 find_language 對照表相同；點語言時用它搜尋同語言的漫畫
// label 是 getter：每次讀取都依目前介面語言翻譯（字典 languages.*）
const language = (key, flag, tagId) => ({ flag, tagId, get label() { return t(`languages.${key}`); } });
export const LANGUAGES = {
  japanese: language('japanese', '🇯🇵', 6346),
  english: language('english', '🇬🇧', 12227),
  chinese: language('chinese', '🇨🇳', 29963),
  ukrainian: language('ukrainian', '🇺🇦', 145695),
  hebrew: language('hebrew', '🇮🇱', 160067),
  arabic: language('arabic', '🇸🇦', 141693),
};
// 中文國旗可在閱讀設定切換。沒有 emoji 的歷史旗幟：黃龍旗用圖檔，五色旗用內嵌 SVG。
const svgFlag = (body, label) => `<svg class="flag-svg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><title>${label}</title>${body}<rect width="36" height="24" fill="none" stroke="#0002" stroke-width=".8"/></svg>`;
// label 與含名稱的 html 都是 getter，依目前介面語言翻譯（字典 flags.*）
const flagLabel = key => t(`flags.${key}`);
export const CHINESE_FLAGS = {
  cn: { get label() { return flagLabel('cn'); }, html: '🇨🇳' },
  tw: { get label() { return flagLabel('tw'); }, html: '🇹🇼' },
  // 大清黃龍旗：使用 assets/dragon_flag.png（547×365）
  qing: { get label() { return flagLabel('qing'); }, get html() { return `<img class="flag-img" src="assets/dragon_flag.png" alt="" title="${flagLabel('qing')}" width="547" height="365" decoding="async">`; } },
  // 北洋五色旗：紅黃藍白黑五橫條
  beiyang: { get label() { return flagLabel('beiyang'); }, get html() { return svgFlag(['#d52b1e', '#fdd116', '#2f6fbf', '#ffffff', '#111111'].map((color, i) => `<rect y="${i * 4.8}" width="36" height="4.8" fill="${color}"/>`).join(''), flagLabel('beiyang')); } },
};
const chineseFlag = () => {
  const key = loadStored('moye:settings', {})?.chineseFlag;
  return (typeof key === 'string' && Object.hasOwn(CHINESE_FLAGS, key) ? CHINESE_FLAGS[key] : CHINESE_FLAGS.cn).html;
};
const languageKey = language => {
  const key = typeof language === 'string' ? language.trim().toLowerCase() : '';
  return Object.hasOwn(LANGUAGES, key) ? key : null;
};
export function languageInfo(language) {
  const key = languageKey(language);
  if (!key) return null;
  return { ...LANGUAGES[key], key, flag: key === 'chinese' ? chineseFlag() : LANGUAGES[key].flag };
}
export function languageFlag(language) {
  const info = languageInfo(language);
  return info ? `<span class="lang-flag" data-language="${info.key}" role="img" aria-label="${info.label}" title="${info.label}">${info.flag}</span>` : '';
}
// 設定變更後更新畫面上已顯示的國旗，不必重新載入（flag 為固定的 emoji 或 SVG 字串）
export function refreshFlags(root = document) {
  root.querySelectorAll('.lang-flag[data-language]').forEach(node => { const info = languageInfo(node.dataset.language); if (info) node.innerHTML = info.flag; });
}
