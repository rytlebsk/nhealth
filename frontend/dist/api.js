import {
  loadStored,
  saveStored,
  validateComic,
  validateImage,
} from "./model.js";
import {
  ApiError,
  errorFromResponse,
  invalidResponse,
  networkError,
} from "./errors.js";
import { t } from "./i18n.js";
export { ApiError } from "./errors.js";
const TIMEOUT_MS = 10000;
const config = globalThis.MOYE_CONFIG ?? {
  mock: true,
  apiBase: "/api",
};
const sceneDescriptions = [
  "雨中的城市，一班電車緩緩駛進車站。",
  "少年獨自在月台等待，雨水沿著屋簷落下。",
  "電車門打開了，車內傳來陌生的聲音。",
  "穿過雨幕的電車，行駛在城市上空。",
  "窗外的城市逐漸消失，只剩寧靜的天空。",
  "少年發現口袋裡，一張沒有目的地的車票。",
  "電車抵達終點，天空透出第一道光。",
  "雨終於停了，另一段故事正要開始。",
];
export const demoComic = {
  id: "before-the-rain-stops",
  title: "雨停之前",
  chapter: "第 01 話",
  chapterTitle: "那班沒有終點的電車",
  author: "青井工作室",
  description:
    "在雨季最後一天，一名錯過末班車的少年，遇見了一班不存在於時刻表上的電車。這一次，目的地或許沒有那麼重要。",
  tags: ["奇幻", "日常", "治癒", "電車", "雨天", "短篇"],
  language: "chinese",
  cover: {
    src: "assets/cover.svg",
    alt: "雨停之前漫畫封面：行駛在雨中的電車。",
  },
  pages: sceneDescriptions.map((alt, i) => ({
    src: `assets/page-${i + 1}.svg`,
    alt: `第 ${i + 1} 頁：${alt}`,
  })),
};
export const demoComics = [
  demoComic,
  ...[
    {
      id: "station-cat",
      language: "japanese",
      title: "月台盡頭的貓",
      author: "小川繪室",
      chapterTitle: "每一班車，都有一個歸處",
      tags: ["日常", "治癒", "貓咪", "短篇"],
      description:
        "每天傍晚，月台盡頭都會出現一隻貓。沒有人知道牠從哪裡來，直到一名站務員開始記下牠等候的列車。",
    },
    {
      id: "sea-letter",
      language: "english",
      title: "海風寄來的信",
      author: "藍嶼",
      chapterTitle: "寫給明年夏天的你",
      tags: ["青春", "海邊", "日常", "短篇"],
      description:
        "離開小鎮前的最後一個夏天，少女在海邊拾到一封沒有署名的信。沿著字裡行間的線索，她重新認識了這片熟悉的海。",
    },
    {
      id: "mountain-store",
      title: "山間便利店",
      author: "森田日和",
      chapterTitle: "今天也為你亮著燈",
      tags: ["治癒", "奇幻", "日常", "短篇"],
      description:
        "在山路的轉角，有一間只在起霧時營業的便利店。來往的客人帶著各自的心事，離開時總會多一點勇氣。",
    },
    {
      id: "midnight-books",
      title: "凌晨兩點的書店",
      author: "夜行編輯部",
      chapterTitle: "翻開那一頁以後",
      tags: ["奇幻", "書店", "夜晚", "短篇"],
      description:
        "城市睡著以後，一間沒有招牌的書店才開始營業。架上的每本書，都記錄著一位尚未到來的客人的人生。",
    },
    {
      id: "falling-stars",
      title: "星星落下的日子",
      author: "星野紙屋",
      chapterTitle: "把願望放進口袋",
      tags: ["青春", "奇幻", "星空", "短篇"],
      description:
        "那天晚上，星星像雨一樣落進小鎮。兩個不曾說過話的同學，決定在天亮前，把迷路的星星送回天空。",
    },
  ].map((comic) => ({
    ...demoComic,
    ...comic,
    cover: {
      src: `assets/cover-${comic.id}.svg`,
      alt: `${comic.title} 原創示範封面`,
    },
    pages: demoComic.pages.map((page, index) => ({
      ...page,
      alt: `${comic.title}：第 ${index + 1} 頁示範分鏡`,
    })),
  })),
];
// 登入狀態失效（401）時要做的事，由 app.js 設定為「導向登入頁」
let unauthorizedHandler = null;
export const onUnauthorized = (handler) => {
  unauthorizedHandler = handler;
};
// 所有失敗都轉成 ApiError（docs/api-errors.md 第 5 節）
async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${config.apiBase.replace(/\/$/, "")}${path}`, {
      credentials: "include",
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (cause) {
    throw networkError(cause);
  }
  if (!response.ok) {
    const error = await errorFromResponse(response);
    // 帳密錯誤也是 401，但那是登入表單自己要處理的，不算登入失效
    if (error.status === 401 && error.code !== "INVALID_CREDENTIALS")
      unauthorizedHandler?.(error);
    throw error;
  }
  // 204，或 201 這類沒有 body 的成功回應（例如註冊）
  if (response.status === 204 || response.headers?.get?.("Content-Length") === "0")
    return null;
  try {
    return await response.json();
  } catch (cause) {
    throw cause?.name === "TimeoutError"
      ? networkError(cause)
      : invalidResponse();
  }
}
const comicPath = (id) => `/comics/${encodeURIComponent(id)}`;
const findDemo = (id) => demoComics.find((comic) => comic.id === id);
// 示範模式也回傳與後端相同的錯誤代碼，畫面行為才會一致
const comicNotFound = (id) =>
  new ApiError({
    status: 404,
    code: "COMIC_NOT_FOUND",
    message: t("errors.COMIC_NOT_FOUND"),
    details: { id },
  });
// 示範模式的登入狀態：只記帳號名稱，不驗證也不儲存密碼
const MOCK_SESSION = "moye:mock-session";
// 示範模式的收藏依登入帳號分開存（後端則由 session 決定是誰的收藏）
const favoriteKey = (id) => `moye:favorite:${loadStored(MOCK_SESSION, "")}:${id}`;
// /api/comics 分頁：page 由 1 起算，per_page 為每頁筆數（後端據此向來源取得資料）
export const MAX_PER_PAGE = 100;
const DEFAULT_PER_PAGE = 25;
const isPerPage = (value) =>
  Number.isInteger(value) && value >= 1 && value <= MAX_PER_PAGE;
// 優先順序：閱讀設定（moye:settings 的 perPage）→ config.js 的 perPage → 25
export const defaultPerPage = () => {
  const stored = loadStored("moye:settings", {})?.perPage;
  if (isPerPage(stored) && stored % 5 === 0) return stored; // 設定以 5 為單位
  return isPerPage(config.perPage) ? config.perPage : DEFAULT_PER_PAGE;
};
const INVALID_MESSAGES = {
  page: "invalid.page",
  per_page: "invalid.perPage",
  query: "invalid.query",
  sort: "invalid.sort",
};
const invalidParameter = (field, reason) =>
  new ApiError({
    status: 400,
    code: "INVALID_PARAMETER",
    message: t(INVALID_MESSAGES[field]),
    details: { field, reason },
  });
const checkPage = (page) => {
  if (!Number.isInteger(page) || page < 1)
    throw invalidParameter("page", "must be an integer >= 1");
};
// 搜尋與標籤清單可選的排序；不排序時不帶 sort 參數
export const SORTS = ["date", "popular", "popular-today", "popular-week", "popular-month"];
const sortQuery = (sort) => {
  if (sort === undefined || sort === null) return "";
  if (!SORTS.includes(sort))
    throw invalidParameter("sort", `must be one of ${SORTS.join(", ")}`);
  return `&sort=${sort}`;
};
function paging({ page = 1, perPage = defaultPerPage() } = {}) {
  checkPage(page);
  if (!isPerPage(perPage))
    throw invalidParameter("per_page", `must be an integer from 1 to ${MAX_PER_PAGE}`);
  return { page, perPage, query: `page=${page}&per_page=${perPage}` };
}
const demoPage = (items, { page, perPage }) => ({
  items: items.slice((page - 1) * perPage, page * perPage),
});
const unauthorized = () =>
  new ApiError({ status: 401, code: "UNAUTHORIZED", message: t("errors.UNAUTHORIZED") });
const post = (path, body) =>
  request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const api = {
  // 帳號：登入後後端以 HttpOnly cookie（session）記住身分，前端拿不到也不需要 token
  async me() {
    if (config.mock) {
      const username = loadStored(MOCK_SESSION, null);
      if (typeof username !== "string") throw unauthorized();
      return { id: 1, username };
    }
    const user = await request("/me");
    if (!Number.isInteger(user?.id) || typeof user?.username !== "string")
      throw invalidResponse(t("invalid.account"));
    return user;
  },
  async login(username, password) {
    if (config.mock) {
      saveStored(MOCK_SESSION, username);
      return null;
    }
    return post("/auth/login", { username, password });
  },
  async register(username, password) {
    return config.mock ? null : post("/auth/register", { username, password });
  },
  async logout() {
    if (config.mock) {
      saveStored(MOCK_SESSION, null);
      return null;
    }
    return post("/auth/logout");
  },
  // 漫畫資料：含封面，不含頁面，只回傳 page_count。
  async getComic(id) {
    if (!id) throw comicNotFound(id);
    if (!config.mock) return validateComic(await request(comicPath(id)));
    const found = findDemo(id);
    if (!found) throw comicNotFound(id);
    const { pages, ...meta } = found;
    return validateComic({ ...meta, page_count: pages.length });
  },
  // 單頁：{ src, alt }，頁碼由 1 起算
  async getPage(id, page) {
    if (!Number.isInteger(page) || page < 1)
      throw new ApiError({
        status: 400,
        code: "INVALID_PARAMETER",
        message: t("invalid.page"),
        details: { field: "page", reason: "must be an integer >= 1" },
      });
    if (!config.mock)
      return validateImage(await request(`${comicPath(id)}/pages/${page}`));
    const pages = findDemo(id)?.pages;
    if (!pages) throw comicNotFound(id);
    if (page > pages.length)
      throw new ApiError({
        status: 404,
        code: "PAGE_OUT_OF_RANGE",
        message: t("errors.PAGE_OUT_OF_RANGE"),
        details: { page, page_count: pages.length },
      });
    return validateImage(pages[page - 1]);
  },
  // options: { page, perPage }，省略時為第 1 頁、defaultPerPage() 筆
  async listComics(options) {
    const paged = paging(options);
    return config.mock
      ? demoPage(demoComics, paged)
      : request(`/comics?${paged.query}`);
  },
  async listFavorites() {
    return config.mock
      ? {
          items: demoComics.filter((comic) =>
            loadStored(favoriteKey(comic.id), false),
          ),
        }
      : request("/me/favorites");
  },
  async getFavorite(id) {
    if (config.mock) return Boolean(loadStored(favoriteKey(id), false));
    const body = await request(`${comicPath(id)}/favorite`);
    if (typeof body?.favorite !== "boolean")
      throw invalidResponse(t("invalid.favorite"));
    return body.favorite;
  },
  async setFavorite(id, favorite) {
    if (config.mock) {
      if (!saveStored(favoriteKey(id), favorite))
        throw new ApiError({
          code: "STORAGE_UNAVAILABLE",
          message: t("errors.STORAGE_UNAVAILABLE"),
        });
      return { favorite };
    }
    return request(`${comicPath(id)}/favorite`, {
      method: favorite ? "PUT" : "DELETE",
    });
  },
  // tag 為標籤 id（示範資料以名稱當 id）；options: { page, perPage, sort }
  async searchTag(tag, options) {
    const paged = paging(options);
    const sort = sortQuery(options?.sort);
    if (config.mock)
      return demoPage(
        demoComics.filter((comic) => comic.tags.includes(tag)),
        paged,
      );
    return request(`/comics?tag=${encodeURIComponent(tag)}&${paged.query}${sort}`);
  },
  // 關鍵字搜尋：query 原文照送（後端解析 artist:name、"片語"、-word 等語法）。
  // 每頁筆數由上游決定，所以不送 per_page；options: { page, sort }
  async search(query, { page = 1, sort } = {}) {
    const text = typeof query === "string" ? query.trim() : "";
    if (!text) throw invalidParameter("query", "must not be empty");
    checkPage(page);
    const sortPart = sortQuery(sort);
    if (config.mock) {
      // 示範模式：標題或標籤包含關鍵字（不分大小寫），忽略排序
      const needle = text.toLowerCase();
      const found = demoComics.filter((comic) =>
        [comic.title, ...comic.tags].some((value) => String(value).toLowerCase().includes(needle)),
      );
      return demoPage(found, { page, perPage: defaultPerPage() });
    }
    return request(`/search?query=${encodeURIComponent(text)}&page=${page}${sortPart}`);
  },
  // 伺服器日誌快照（只接受本機連線）。日誌頁平常用 SSE，
  // 這裡主要用來在 SSE 被拒絕時讀出錯誤代碼（EventSource 拿不到狀態碼）
  async logs() {
    const body = await request("/logs");
    if (!Array.isArray(body?.items)) throw invalidResponse(t("invalid.logs"));
    return body.items;
  },
};
// SSE 端點：先送目前全部日誌，之後即時推送新日誌
export const logStreamUrl = () => `${config.apiBase.replace(/\/$/, "")}/logs/stream`;
