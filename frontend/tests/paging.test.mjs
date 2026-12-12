import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../dist/i18n.js';
setLocale('zh-Hant');
import { api as mock, demoComics } from '../dist/api.js';

globalThis.MOYE_CONFIG = { mock: false, apiBase: '/api', perPage: 12 };
const { api: remote, defaultPerPage } = await import('../dist/api.js?paging-tests');
const calls = [];
globalThis.fetch = async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ items: [] }) }; };
const failure = async promise => { try { await promise; } catch (error) { return error; } assert.fail('expected rejection'); };

test('/api/comics always sends page and per_page, defaulting to config.perPage', async () => {
  assert.equal(defaultPerPage(), 12);
  await remote.listComics(); assert.equal(calls.at(-1), '/api/comics?page=1&per_page=12');
  await remote.listComics({ page: 3, perPage: 50 }); assert.equal(calls.at(-1), '/api/comics?page=3&per_page=50');
  await remote.searchTag('奇幻', { page: 2 }); assert.equal(calls.at(-1), '/api/comics?tag=%E5%A5%87%E5%B9%BB&page=2&per_page=12');
  await remote.listFavorites(); assert.equal(calls.at(-1), '/api/me/favorites');
});

test('invalid page or per_page is rejected before any request', async () => {
  const before = calls.length;
  for (const options of [{ page: 0 }, { page: 1.5 }, { page: '2' }, { perPage: 0 }, { perPage: 101 }, { perPage: NaN }]) {
    const error = await failure(remote.listComics(options));
    assert.equal(error.code, 'INVALID_PARAMETER'); assert.equal(error.status, 400);
    assert.equal(error.details.field, 'page' in options ? 'page' : 'per_page');
  }
  assert.equal(calls.length, before);
});

test('mock mode slices the demo list by page and per_page', async () => {
  assert.deepEqual((await mock.listComics({ page: 1, perPage: 4 })).items.map(c => c.id), demoComics.slice(0, 4).map(c => c.id));
  assert.deepEqual((await mock.listComics({ page: 2, perPage: 4 })).items.map(c => c.id), demoComics.slice(4).map(c => c.id));
  assert.equal((await mock.listComics({ page: 3, perPage: 4 })).items.length, 0);
  assert.equal((await mock.searchTag('奇幻', { page: 1, perPage: 1 })).items.length, 1);
});

test('per_page from reading settings overrides config.perPage; invalid stored values are ignored', async () => {
  const storage = new Map(); globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  try {
    storage.set('moye:settings', JSON.stringify({ perPage: 45 }));
    assert.equal(defaultPerPage(), 45);
    await remote.listComics(); assert.equal(calls.at(-1), '/api/comics?page=1&per_page=45');
    for (const perPage of [0, 48, 105, '25', null]) { storage.set('moye:settings', JSON.stringify({ perPage })); assert.equal(defaultPerPage(), 12); }
  } finally { delete globalThis.localStorage; }
});

test('/api/search sends the encoded query, page and optional sort, never per_page', async () => {
  await remote.search('artist:aoi "big"', { page: 2, sort: 'popular-week' });
  assert.equal(calls.at(-1), '/api/search?query=artist%3Aaoi%20%22big%22&page=2&sort=popular-week');
  await remote.search('  雨天 ');
  assert.equal(calls.at(-1), `/api/search?query=${encodeURIComponent('雨天')}&page=1`);
  assert.ok(!calls.at(-1).includes('sort=') && !calls.at(-1).includes('per_page'));
});

test('empty queries, bad pages and unknown sorts are rejected before any request', async () => {
  const before = calls.length;
  for (const [query, options, field] of [['', {}, 'query'], ['   ', {}, 'query'], [undefined, {}, 'query'], ['aoi', { page: 0 }, 'page'], ['aoi', { sort: 'oldest' }, 'sort'], ['aoi', { sort: '' }, 'sort']]) {
    const error = await failure(remote.search(query, options));
    assert.equal(error.code, 'INVALID_PARAMETER'); assert.equal(error.details.field, field);
  }
  const error = await failure(remote.searchTag('1', { sort: 'oldest' }));
  assert.equal(error.details.field, 'sort');
  assert.equal(calls.length, before);
});

test('searchTag adds sort only when given', async () => {
  await remote.searchTag('42', { page: 1, sort: 'date' });
  assert.equal(calls.at(-1), '/api/comics?tag=42&page=1&per_page=12&sort=date');
});

test('mock search matches titles and tags without caring about case', async () => {
  assert.deepEqual((await mock.search('月台')).items.map(c => c.id), ['station-cat']);
  assert.ok((await mock.search('貓咪', { sort: 'popular' })).items.some(c => c.id === 'station-cat'));
  assert.equal((await mock.search('no such comic')).items.length, 0);
});
