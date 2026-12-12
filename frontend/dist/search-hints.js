// 搜尋語法提示：不碰 DOM 的純邏輯（有測試）。數字、時間提示 pages／favorites／uploaded，一般文字提示語言、精確片語、artist。
// 提示只負責改寫游標所在的那一段，不會自動送出；沒選提示就照原文送出。

// 時間單位與比較符號集中在這裡；後端之後若支援 y（年）或 h（小時），只要改 TIME_UNITS
export const TIME_UNITS = ['d', 'w', 'm'];
// 長的放前面，正規表示式才會先比對 >= 再比對 >
export const COMPARATORS = ['>=', '<=', '>', '<'];

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 例如 >=20、7d、<1m：(比較符號)?(數字)(時間單位)?
const PATTERN = new RegExp(`^(${COMPARATORS.map(escapeRegExp).join('|')})?(\\d+)(${TIME_UNITS.map(escapeRegExp).join('|')})?$`, 'i');

// 語言提示：鍵是後端的語言名稱（與 language.js 的 LANGUAGES 相同），值是可以比對的中文名稱。
// 英文名打開頭至少 LANGUAGE_MIN_PREFIX 個字母就比對（eng → english）；中文名打開頭任一字即可（英 → 英文）
export const LANGUAGE_MIN_PREFIX = 2;
export const LANGUAGE_NAMES = {
  japanese: ['日文', '日語', '日语', '日本語', '日本语'],
  english: ['英文', '英語', '英语'],
  chinese: ['中文', '漢語', '汉语', '華語', '华语'],
  ukrainian: ['烏克蘭文', '乌克兰文', '烏克蘭語', '乌克兰语'],
  hebrew: ['希伯來文', '希伯来文', '希伯來語', '希伯来语'],
  arabic: ['阿拉伯文', '阿拉伯語', '阿拉伯语'],
};
const languagesFor = word => {
  const lower = word.toLowerCase();
  return Object.entries(LANGUAGE_NAMES)
    .filter(([key, names]) => (lower.length >= LANGUAGE_MIN_PREFIX && key.startsWith(lower)) || names.some(name => name.startsWith(word)))
    .map(([key]) => key);
};

// 各比較符號對應的說明文字 key
const PAGES = { '>': 'hints.pagesMore', '<': 'hints.pagesLess', '>=': 'hints.pagesAtLeast', '<=': 'hints.pagesAtMost' };
const FAVORITES = { '>': 'hints.favoritesMore', '<': 'hints.favoritesLess', '>=': 'hints.favoritesAtLeast', '<=': 'hints.favoritesAtMost' };
const UPLOADED = { '<': 'hints.uploadedWithin', '<=': 'hints.uploadedWithin', '>': 'hints.uploadedBefore', '>=': 'hints.uploadedBefore' };

// 游標所在的那一段：用空白切開，但雙引號內的空白不算分隔。回傳 { start, end, token }
export function currentToken(text, caret = text.length) {
  let start = 0, quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (i === text.length || (!quoted && /\s/.test(char))) {
      if (caret >= start && caret <= i) return { start, end: i, token: text.slice(start, i) };
      start = i + 1;
    } else if (char === '"') quoted = !quoted;
  }
  return { start: caret, end: caret, token: '' };
}

const hint = (value, key, params) => ({ value, key, params });

// 不含否定的判斷；比對不到就回傳空陣列
function plainHints(token) {
  // 空的、還在打片語、已經是 key:value 語法 → 不提示
  if (!token || token.includes('"') || token.includes(':')) return [];
  const match = PATTERN.exec(token);
  if (!match) return wordHints(token);
  const [, op, digits, rawUnit] = match;
  const count = Number(digits);
  if (rawUnit) {
    const unit = rawUnit.toLowerCase(), amount = `${digits}${unit}`;
    if (op) return [hint(`uploaded:${op}${amount}`, UPLOADED[op], { count, unit })];
    return [
      hint(`uploaded:<${amount}`, UPLOADED['<'], { count, unit }),
      hint(`uploaded:>${amount}`, UPLOADED['>'], { count, unit }),
    ];
  }
  if (op) return [
    hint(`pages:${op}${digits}`, PAGES[op], { count }),
    hint(`favorites:${op}${digits}`, FAVORITES[op], { count }),
  ];
  return [
    hint(`pages:>${digits}`, PAGES['>'], { count }),
    hint(`pages:<${digits}`, PAGES['<'], { count }),
    hint(`favorites:>=${digits}`, FAVORITES['>='], { count }),
  ];
}

// 一般文字：符合的語言 → 精確片語 → artist（例如 eng → language:english、"eng"、artist:eng）
function wordHints(word) {
  if (/[<>=]/.test(word)) return []; // 打到一半的比較語法（例如 >、20x<）不當一般文字
  return [
    ...languagesFor(word).map(language => hint(`language:${language}`, 'hints.language', { language })),
    hint(`"${word}"`, 'hints.exact', { word }),
    hint(`artist:${word}`, 'hints.artist', { word }),
  ];
}

// 依輸入的這一段產生提示：[{ value, key, params }]；value 是要換上去的文字，key／params 給 t() 產生說明
// 開頭是 - 時先拿掉再判斷，產生的提示補回 -，params.negated 為 true
export function hintsFor(token) {
  if (typeof token !== 'string') return [];
  if (!token.startsWith('-')) return plainHints(token);
  const rest = token.slice(1);
  if (rest.startsWith('-')) return [];
  return plainHints(rest).map(({ value, key, params }) => hint(`-${value}`, key, { ...params, negated: true }));
}

// 整個輸入框只有一個 id（純數字，可加 #）時，提示直接開那部漫畫的資料頁；不是改寫文字，所以另外處理。
// 回傳 { value: '#123', key, params: { id }, open: true }，不符合時回傳 null
export function idHint(text) {
  const match = /^#?(\d+)$/.exec(String(text ?? '').trim());
  if (!match) return null;
  const id = match[1].replace(/^0+(?=\d)/, ''); // 去掉開頭多打的 0
  return { value: `#${id}`, key: 'hints.openId', params: { id }, open: true };
}

// 用 value 取代 range 那一段，後面補一個空白；游標放在補上的空白之後。回傳 { text, caret }
export function applyHint(text, range, value) {
  const before = text.slice(0, range.start), after = text.slice(range.end);
  const spaced = /^\s/.test(after) ? after : ` ${after}`;
  return { text: `${before}${value}${spaced}`, caret: before.length + value.length + 1 };
}
