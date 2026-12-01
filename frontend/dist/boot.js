// 第一次繪製前就套用外觀設定，避免深色模式重新載入時先閃白。
// 必須是 <body> 裡第一個、同步（非 module）的 script：module 會延後到 HTML 解析完才執行，那時畫面已經畫出明亮版本。
// 之後 ui.js 的 applySettings 會用同一份 moye:settings 再套用一次（並處理切換）。
(function () {
  var stored = {};
  try { stored = JSON.parse(localStorage.getItem('moye:settings')) || {}; } catch (e) { /* 無法讀取就用預設值 */ }
  var pick = function (value, allowed, fallback) { return allowed.indexOf(value) >= 0 ? value : fallback; };
  var mode = pick(stored.theme, ['light', 'dark'], 'auto');
  var dark = mode === 'dark' || (mode === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  var data = document.body.dataset;
  data.theme = dark ? 'dark' : 'light';
  data.accent = pick(stored.accent, ['purple', 'blue', 'green', 'rose', 'amber'], 'purple');
  data.hand = pick(stored.hand, ['left', 'right'], 'right');
  data.width = pick(stored.width, ['normal', 'wide'], 'normal');
  data.protect = pick(stored.protect, ['on', 'off'], 'off'); // 保護模式也要在圖片畫出來前生效
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#23252c' : '#f4f5f8';
  document.documentElement.dataset.theme = data.theme; // 頁面外圍（捲動超出範圍時露出的區域）也跟著變深
  // 介面語言：先設好 <html lang>，瀏覽器才會用對的中文字型（繁／簡字形不同）。判斷規則與 i18n.js 的 resolveLocale 相同
  var locales = ['zh-Hant', 'zh-Hans', 'en'];
  var lang = locales.indexOf(stored.locale) >= 0 ? stored.locale : null;
  var tags = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
  for (var i = 0; !lang && i < tags.length; i++) {
    var tag = String(tags[i]).toLowerCase();
    if (tag === 'zh' || tag.indexOf('zh-') === 0) lang = /hans|-cn|-sg|-my/.test(tag) ? 'zh-Hans' : 'zh-Hant';
    else if (tag === 'en' || tag.indexOf('en-') === 0) lang = 'en';
  }
  document.documentElement.lang = lang || 'en';
})();
