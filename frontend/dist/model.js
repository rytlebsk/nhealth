import { invalidResponse } from './errors.js';
import { t } from './i18n.js';
export function clampPage(value, total) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(total, Math.trunc(number))) : 1;
}
// 資料頁「開始／繼續閱讀」的頁數：本機進度限制在 1～總頁數，沒有進度或不合法時從第 1 頁開始
export const resumePage = (stored, total) => Math.max(1, clampPage(stored, total));
export function loadStored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function saveStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const isImage = image => {
  if (!image || typeof image.src !== 'string' || !image.src.trim()) return false;
  try { return ['https:', 'http:'].includes(new URL(image.src, 'https://moye.invalid').protocol); } catch { return false; }
};
// 標籤統一成 { id, type, name, label }：後端 Tag 物件 { id, t_type, name, url, count } 取 id／t_type／name；
// 純字串（示範資料）以名稱兼作 id。查詢標籤送 id，畫面顯示 label。
// type 只保留有意義的類型（artist、group…）；一般標籤（t_type 為 tag）或沒有類型時為空字串，只顯示 name。
// label 為「type:name」（例如 artist:xxx），用於網址的 tag_name 與搜尋頁標題
const tagType = value => (typeof value === 'string' && value.trim() !== 'tag' ? value.trim() : '');
export const tagLabel = (type, name) => (type ? `${type}:${name}` : name);
const normalizeTag = tag => {
  if (typeof tag === 'string') return { id: tag, type: '', name: tag, label: tag };
  if (typeof tag?.name !== 'string') return null;
  const id = typeof tag.id === 'string' && tag.id.trim() ? tag.id : Number.isInteger(tag.id) && tag.id >= 0 ? String(tag.id) : null;
  const type = tagType(tag.t_type);
  return id === null ? null : { id, type, name: tag.name, label: tagLabel(type, tag.name) };
};
// 有類型的標籤排在前面，依這個順序；不在清單裡的新類型排在這些之後、一般標籤之前。同一類保留後端原本的順序
export const TAG_TYPE_ORDER = ['artist', 'group', 'parody', 'character', 'language', 'category'];
const tagRank = ({ type }) => (!type ? TAG_TYPE_ORDER.length + 1 : TAG_TYPE_ORDER.includes(type) ? TAG_TYPE_ORDER.indexOf(type) : TAG_TYPE_ORDER.length);
export const sortTags = tags => tags.map((tag, index) => ({ tag, index })).sort((a, b) => tagRank(a.tag) - tagRank(b.tag) || a.index - b.index).map(({ tag }) => tag);
// 後端 id 為數字（u32），統一轉成字串，網址與收藏 key 才一致
const comicId = id => typeof id === 'string' ? id : Number.isInteger(id) && id >= 0 ? String(id) : null;
export function validateComic(comic) {
  const id = comicId(comic?.id);
  if (!comic || id === null || typeof comic.title !== 'string' || !Array.isArray(comic.tags)) throw invalidResponse(t('invalid.comic'));
  if (!Number.isInteger(comic.page_count) || comic.page_count < 1) throw invalidResponse(t('invalid.pageCount'));
  const tags = comic.tags.map(normalizeTag);
  if (!isImage(comic.cover) || tags.includes(null)) throw invalidResponse(t('invalid.coverOrTags'));
  return { ...comic, id, tags: sortTags(tags.filter(tag => tag.name.trim())), chapterTitle: comic.chapterTitle ?? comic.chapter_title };
}
export function validateImage(image) {
  if (!isImage(image)) throw invalidResponse(t('invalid.image'));
  return image;
}
