import { invalidResponse } from './errors.js';
import { t } from './i18n.js';
export function clampPage(value, total) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(total, Math.trunc(number))) : 1;
}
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
// 標籤統一成 { id, name }：後端 Tag 物件 { id, t_type, name, url, count } 取 id／name；
// 純字串（示範資料）以名稱兼作 id。查詢標籤送 id，畫面顯示 name。
const normalizeTag = tag => {
  if (typeof tag === 'string') return { id: tag, name: tag };
  if (typeof tag?.name !== 'string') return null;
  const id = typeof tag.id === 'string' && tag.id.trim() ? tag.id : Number.isInteger(tag.id) && tag.id >= 0 ? String(tag.id) : null;
  return id === null ? null : { id, name: tag.name };
};
// 後端 id 為數字（u32），統一轉成字串，網址與收藏 key 才一致
const comicId = id => typeof id === 'string' ? id : Number.isInteger(id) && id >= 0 ? String(id) : null;
export function validateComic(comic) {
  const id = comicId(comic?.id);
  if (!comic || id === null || typeof comic.title !== 'string' || !Array.isArray(comic.tags)) throw invalidResponse(t('invalid.comic'));
  if (!Number.isInteger(comic.page_count) || comic.page_count < 1) throw invalidResponse(t('invalid.pageCount'));
  const tags = comic.tags.map(normalizeTag);
  if (!isImage(comic.cover) || tags.includes(null)) throw invalidResponse(t('invalid.coverOrTags'));
  return { ...comic, id, tags: tags.filter(tag => tag.name.trim()), chapterTitle: comic.chapterTitle ?? comic.chapter_title };
}
export function validateImage(image) {
  if (!isImage(image)) throw invalidResponse(t('invalid.image'));
  return image;
}
