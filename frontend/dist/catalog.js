import { api, defaultPerPage, MAX_PER_PAGE } from "./api.js";
import { invalidResponse } from "./errors.js";
import { escape, safeImage, comicUrl, showError } from "./ui.js";
import { languageFlag } from "./language.js";
import { t, pageTitle } from "./i18n.js";
// 網址上的 page／per_page 不合法時改用預設值，不送出錯誤參數
const positiveInt = (value, fallback, max = Infinity) => {
  const number = Number(value);
  return value && Number.isInteger(number) && number >= 1 && number <= max
    ? number
    : fallback;
};
// 保留 tag、per_page 等其他參數，只換 page；第 1 頁不寫入網址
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
    tag = params.get("tag"), // 標籤 id，原樣送給 /api/comics?tag=
    tagName = params.get("tag_name") || tag,
    favorites = params.get("favorites") === "1",
    paged = !favorites,
    page = paged ? positiveInt(params.get("page"), 1) : 1,
    perPage = positiveInt(params.get("per_page"), defaultPerPage(), MAX_PER_PAGE);
  const title = tag
    ? t("catalog.tagTitle", { name: tagName })
    : t(favorites ? "catalog.favorites" : "catalog.all");
  document.querySelector("#catalog-title").textContent = title;
  document.title = pageTitle(`${tag ? `# ${tagName}` : title}${page > 1 ? ` · ${t("catalog.pageN", { page })}` : ""}`);
  document
    .querySelector(favorites ? "#favorites-filter" : "#all-filter")
    .setAttribute("aria-current", "page");
  if (tag) {
    const filter = document.querySelector("#tag-filter");
    filter.hidden = false;
    filter.innerHTML = `# ${escape(tagName)} <a href="./" aria-label="${t("catalog.clearTag")}">×</a>`;
  }
  const container = document.querySelector("#catalog-content");
  try {
    const options = { page, perPage };
    const result = tag
      ? await api.searchTag(tag, options)
      : favorites
        ? await api.listFavorites()
        : await api.listComics(options);
    if (!Array.isArray(result?.items)) throw invalidResponse(t("catalog.invalid"));
    const { items } = result;
    // 後端可選擇回傳 has_more；沒有時以「這頁剛好滿」推斷還有下一頁
    const hasMore =
      paged &&
      (typeof result.has_more === "boolean"
        ? result.has_more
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
