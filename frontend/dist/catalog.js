import { api, defaultPerPage, MAX_PER_PAGE, SORTS } from "./api.js";
import { invalidResponse } from "./errors.js";
import { escape, safeImage, comicUrl, showError, onRestore } from "./ui.js";
import { languageFlag } from "./language.js";
import { t, pageTitle } from "./i18n.js";
// 網址上的 page／per_page 不合法時改用預設值，不送出錯誤參數
const positiveInt = (value, fallback, max = Infinity) => {
  const number = Number(value);
  return value && Number.isInteger(number) && number >= 1 && number <= max
    ? number
    : fallback;
};
// 排序選單的選項：value 為空字串代表「預設」（不帶 sort）
const SORT_OPTIONS = [
  ["", "catalog.sortDefault"],
  ["date", "catalog.sortDate"],
  ["popular", "catalog.sortPopular"],
  ["popular-today", "catalog.sortPopularToday"],
  ["popular-week", "catalog.sortPopularWeek"],
  ["popular-month", "catalog.sortPopularMonth"],
];
// 搜尋與標籤結果的排序選單；改選後回到第 1 頁重新載入
function mountSort(current) {
  const label = document.createElement("label");
  label.className = "catalog-sort";
  label.innerHTML = `<span>${t("catalog.sort")}</span><select>${SORT_OPTIONS.map(([value, key]) => `<option value="${value}"${value === current ? " selected" : ""}>${t(key)}</option>`).join("")}</select>`;
  label.querySelector("select").addEventListener("change", (event) => {
    const url = new URL(location.href);
    if (event.target.value) url.searchParams.set("sort", event.target.value);
    else url.searchParams.delete("sort");
    url.searchParams.delete("page");
    location.assign(url);
  });
  document.querySelector("#catalog-count").before(label);
}
// 保留 q、tag、sort、per_page 等其他參數，只換 page；第 1 頁不寫入網址
function pageUrl(page) {
  const params = new URLSearchParams(location.search);
  if (page > 1) params.set("page", page);
  else params.delete("page");
  const query = params.toString();
  return query ? `?${query}` : "./";
}
function pager(page, hasMore) {
  if (page === 1 && !hasMore) return "";
  const link = (target, label, rel, enabled) =>
    enabled
      ? `<a href="${escape(pageUrl(target))}" rel="${rel}">${label}</a>`
      : `<span aria-disabled="true">${label}</span>`;
  return `<nav class="pager" aria-label="${t("catalog.pager")}">${link(page - 1, t("catalog.previous"), "prev", page > 1)}<span aria-current="page">${t("catalog.pageN", { page })}</span>${link(page + 1, t("catalog.next"), "next", hasMore)}</nav>`;
}
export async function initCatalog() {
  const params = new URLSearchParams(location.search),
    query = (params.get("q") ?? "").trim(), // 搜尋關鍵字，原文送給 /api/search?query=
    tag = params.get("tag"), // 標籤 id，原樣送給 /api/comics?tag=
    tagName = params.get("tag_name") || tag,
    // 優先順序：搜尋 → 標籤 → 收藏 → 全部
    mode = query ? "search" : tag ? "tag" : params.get("favorites") === "1" ? "favorites" : "all",
    favorites = mode === "favorites",
    paged = !favorites,
    page = paged ? positiveInt(params.get("page"), 1) : 1,
    perPage = positiveInt(params.get("per_page"), defaultPerPage(), MAX_PER_PAGE),
    // 網址上不合法的 sort 當作預設，不送到後端
    sort = SORTS.includes(params.get("sort")) ? params.get("sort") : undefined;
  const title =
    mode === "search"
      ? t("catalog.searchTitle", { query })
      : mode === "tag"
        ? t("catalog.tagTitle", { name: tagName })
        : t(favorites ? "catalog.favorites" : "catalog.all");
  const tabTitle = mode === "search" ? query : mode === "tag" ? tagName : title;
  document.querySelector("#catalog-title").textContent = title;
  document.title = pageTitle(`${tabTitle}${page > 1 ? ` · ${t("catalog.pageN", { page })}` : ""}`);
  document
    .querySelector(favorites ? "#favorites-filter" : "#all-filter")
    .setAttribute("aria-current", "page");
  if (mode === "search" || mode === "tag") {
    const filter = document.querySelector("#tag-filter");
    filter.hidden = false;
    filter.innerHTML = `${escape(mode === "search" ? query : tagName)} <a href="./" aria-label="${t(mode === "search" ? "catalog.clearSearch" : "catalog.clearTag")}">×</a>`;
    mountSort(sort ?? ""); // 全部和收藏的端點不支援排序，不顯示選單
  }
  // 從 bfcache 解凍（按上一頁回來）：收藏清單可能在別頁改過，直接重載；
  // 其他清單維持原樣（瞬間返回、捲動位置還在），只有每頁筆數改了、網址又沒有 per_page 覆寫時才重載。
  // 搜尋不送 per_page，筆數改了也不受影響
  onRestore(({ perPageChanged }) => {
    if (favorites || (perPageChanged && (mode === "all" || mode === "tag") && !params.has("per_page")))
      location.reload();
  });
  const container = document.querySelector("#catalog-content");
  try {
    const options = { page, perPage };
    const result =
      mode === "search"
        ? await api.search(query, { page, sort })
        : mode === "tag"
          ? await api.searchTag(tag, { ...options, sort })
          : favorites
            ? await api.listFavorites()
            : await api.listComics(options);
    if (!Array.isArray(result?.items)) throw invalidResponse(t("catalog.invalid"));
    const { items } = result;
    // 後端可選擇回傳 has_more；沒有時以「這頁剛好滿」推斷還有下一頁。
    // 搜尋沒有 per_page，只能當成「這頁有結果就可能還有下一頁」，下一頁空的時由空狀態處理
    const hasMore =
      paged &&
      (typeof result.has_more === "boolean"
        ? result.has_more
        : mode === "search"
          ? items.length > 0
          : items.length >= perPage);
    document.querySelector("#catalog-count").textContent =
      page > 1 || hasMore
        ? t("catalog.pagedCount", { page, count: items.length })
        : t("catalog.count", { count: items.length });
    const empty =
      page > 1
        ? `<div class="empty-state"><h2>${t("catalog.emptyPage")}</h2><p>${t("catalog.lastPage")}</p><a href="${escape(pageUrl(1))}" class="primary-button">${t("catalog.firstPage")}</a></div>`
        : `<div class="empty-state"><h2>${t(favorites ? "catalog.noFavorites" : "catalog.noResults")}</h2>${favorites ? `<p>${t("catalog.noFavoritesHint")}</p>` : ""}<a href="./" class="primary-button">${t("catalog.backToAll")}</a></div>`;
    container.innerHTML =
      (items.length
        ? `<div class="comic-grid">${items.map((comic) => `<a class="comic-card" href="${comicUrl(comic.id)}"><div class="cover-frame"><img src="${safeImage(comic.cover?.src)}" alt="${escape(t("catalog.coverAlt", { title: comic.title }))}" width="720" height="880" loading="lazy"><span class="cover-open">${t("catalog.open")}</span></div><h2>${languageFlag(comic.language)}${escape(comic.title)}</h2></a>`).join("")}</div>`
        : empty) + pager(page, hasMore);
  } catch (error) {
    showError(container, error);
  }
}
