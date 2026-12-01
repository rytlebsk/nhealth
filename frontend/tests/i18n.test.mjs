import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALES, matchLocale, setLocale, t, locale } from '../dist/i18n.js';

// 攤平字典成 'a.b.c' 鍵的清單，用來比對三種語言是否一致
const keys = (dict, prefix = '') => Object.entries(dict).flatMap(([key, value]) =>
  value && typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);

test('every locale has exactly the same keys as zh-Hant (nothing missing, nothing extra)', () => {
  const base = keys(LOCALES['zh-Hant'].dict).sort();
  for (const [name, { dict }] of Object.entries(LOCALES)) assert.deepEqual(keys(dict).sort(), base, name);
});

test('browser language tags map to the supported locales', () => {
  assert.equal(matchLocale(['zh-TW']), 'zh-Hant');
  assert.equal(matchLocale(['zh-HK']), 'zh-Hant');
  assert.equal(matchLocale(['zh']), 'zh-Hant');
  assert.equal(matchLocale(['zh-CN']), 'zh-Hans');
  assert.equal(matchLocale(['zh-Hans-SG']), 'zh-Hans');
  assert.equal(matchLocale(['en-GB']), 'en');
  assert.equal(matchLocale(['ja', 'fr', 'en-US', 'zh-TW']), 'en'); // first supported one wins
  assert.equal(matchLocale(['ja']), null);
});

test('t() interpolates params, handles English plurals and falls back to zh-Hant then the key', () => {
  setLocale('en');
  assert.equal(t('catalog.count', { count: 1 }), '1 comic');
  assert.equal(t('catalog.count', { count: 3 }), '3 comics');
  assert.equal(t('reader.pageMissing', { page: 9, last: 5 }), "Page 9 doesn't exist. Jumped to page 5.");
  assert.equal(t('no.such.key'), 'no.such.key');
  setLocale('zh-Hans');
  assert.equal(t('catalog.tagTitle', { name: '奇幻' }), '标签：奇幻');
  setLocale('zh-Hant');
  assert.equal(t('detail.pageCount', { count: 8 }), '共 8 頁');
  setLocale('xx'); // unsupported → resolved from settings / browser again
  assert.ok(Object.hasOwn(LOCALES, locale()));
  setLocale('zh-Hant');
});
