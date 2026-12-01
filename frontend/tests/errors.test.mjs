import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, toApiError, parseRetryAfter, fallbackMessage } from '../dist/errors.js';
import { api as mock, demoComic } from '../dist/api.js';
import { setLocale } from '../dist/i18n.js';
setLocale('zh-Hant'); // 測試斷言用繁中字串，不受執行環境的語言影響

globalThis.MOYE_CONFIG = { mock: false, apiBase: '/api' };
const { api: remote } = await import('../dist/api.js?error-tests');
const reply = (status, body, headers = {}) => async () => ({
  ok: status >= 200 && status < 300, status, headers: new Headers(headers),
  json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
});
const failure = async promise => { try { await promise; } catch (error) { return error; } assert.fail('expected rejection'); };

test('uses code, message, details and request_id from a spec-compliant error body', async () => {
  globalThis.fetch = reply(404, { error: { code: 'COMIC_NOT_FOUND', message: '找不到這部漫畫', details: { id: 'a' }, request_id: 'req-1' } }, { 'X-Request-Id': 'header-id' });
  const error = await failure(remote.getComic('a'));
  assert.ok(error instanceof ApiError);
  assert.equal(error.status, 404); assert.equal(error.code, 'COMIC_NOT_FOUND'); assert.equal(error.message, '找不到這部漫畫，請回主頁選擇其他作品'); // 依 code 翻譯
  assert.deepEqual(error.details, { id: 'a' }); assert.equal(error.requestId, 'req-1'); assert.equal(error.retryable, false);
});

test('falls back to HTTP_<status> and default messages for non-compliant bodies', async () => {
  for (const [status, body] of [[500, 'Error getting CDN: secret upstream'], [502, { error: 'oops' }], [400, { error: { code: 1, message: 'x' } }], [403, { error: { code: 'X', message: '  ' } }]]) {
    globalThis.fetch = async () => ({ ok: false, status, headers: new Headers({ 'X-Request-Id': 'rid' }), json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
    const error = await failure(remote.listComics());
    assert.equal(error.code, `HTTP_${status}`); assert.equal(error.message, fallbackMessage(status)); assert.equal(error.requestId, 'rid');
    assert.ok(!error.message.includes('secret'));
  }
  globalThis.fetch = async () => ({ ok: false, status: 401 });
  const error = await failure(remote.listComics());
  assert.equal(error.code, 'HTTP_401'); assert.match(error.message, /請登入/); assert.equal(error.requestId, null);
});

test('reads Retry-After and marks 429 / 5xx as retryable', async () => {
  globalThis.fetch = reply(503, { error: { code: 'CDN_UNAVAILABLE', message: '圖片伺服器暫時無法使用' } }, { 'Retry-After': '30' });
  const error = await failure(remote.getPage('a', 1));
  assert.equal(error.retryAfter, 30); assert.equal(error.retryable, true);
  globalThis.fetch = reply(429, { error: { code: 'RATE_LIMITED', message: '操作太頻繁' } });
  assert.equal((await failure(remote.setFavorite('a', true))).retryable, true);
  assert.equal(parseRetryAfter(null), null); assert.equal(parseRetryAfter('abc'), null); assert.equal(parseRetryAfter('0'), null);
  assert.equal(parseRetryAfter('2.2'), 3);
  assert.ok(parseRetryAfter(new Date(Date.now() + 60000).toUTCString()) > 50);
});

test('network failures and timeouts become NETWORK_ERROR / TIMEOUT with status 0', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  let error = await failure(remote.listComics());
  assert.equal(error.code, 'NETWORK_ERROR'); assert.equal(error.status, 0); assert.equal(error.retryable, true);
  globalThis.fetch = async () => { throw new DOMException('timed out', 'TimeoutError'); };
  error = await failure(remote.listComics());
  assert.equal(error.code, 'TIMEOUT'); assert.match(error.message, /逾時/);
});

test('2xx with unreadable or malformed data becomes INVALID_RESPONSE', async () => {
  globalThis.fetch = reply(200, '<html>');
  assert.equal((await failure(remote.listComics())).code, 'INVALID_RESPONSE');
  globalThis.fetch = reply(200, { id: 'a' });
  assert.equal((await failure(remote.getComic('a'))).code, 'INVALID_RESPONSE');
  globalThis.fetch = reply(200, { src: 'javascript:alert(1)' });
  assert.equal((await failure(remote.getPage('a', 1))).code, 'INVALID_RESPONSE');
  globalThis.fetch = reply(200, { favorite: 'yes' });
  assert.equal((await failure(remote.getFavorite('a'))).code, 'INVALID_RESPONSE');
  globalThis.fetch = async () => ({ ok: true, status: 204 });
  assert.equal(await remote.setFavorite('a', true), null);
});

test('invalid page numbers are rejected before any request', async () => {
  let called = false; globalThis.fetch = async () => { called = true; };
  const error = await failure(remote.getPage('a', 0));
  assert.equal(error.code, 'INVALID_PARAMETER'); assert.equal(error.status, 400); assert.equal(called, false);
});

test('mock mode reports the same error codes as the backend', async () => {
  let error = await failure(mock.getComic('missing'));
  assert.equal(error.code, 'COMIC_NOT_FOUND'); assert.equal(error.status, 404);
  error = await failure(mock.getPage(demoComic.id, demoComic.pages.length + 1));
  assert.equal(error.code, 'PAGE_OUT_OF_RANGE'); assert.deepEqual(error.details, { page: demoComic.pages.length + 1, page_count: demoComic.pages.length });
  assert.equal((await failure(mock.getPage('missing', 1))).code, 'COMIC_NOT_FOUND');
  globalThis.localStorage = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Blocked'); } };
  assert.equal((await failure(mock.setFavorite(demoComic.id, true))).code, 'STORAGE_UNAVAILABLE');
});

test('unexpected errors are hidden behind CLIENT_ERROR', () => {
  const original = console.error; console.error = () => {};
  try {
    const error = toApiError(new TypeError("Cannot read properties of undefined (reading 'x')"));
    assert.equal(error.code, 'CLIENT_ERROR'); assert.ok(!error.message.includes('undefined'));
    const known = new ApiError({ status: 404, code: 'COMIC_NOT_FOUND', message: 'x' });
    assert.equal(toApiError(known), known);
  } finally { console.error = original; }
});

test('known backend codes are shown in the current language; unknown codes keep the backend message', async () => {
  globalThis.fetch = reply(404, { error: { code: 'COMIC_NOT_FOUND', message: '找不到這部漫畫' } });
  setLocale('en');
  try {
    assert.equal((await failure(remote.getComic('a'))).message, "This comic doesn't exist. Go back home and pick another one.");
    globalThis.fetch = reply(418, { error: { code: 'BRAND_NEW_CODE', message: '後端的新訊息' } });
    assert.equal((await failure(remote.getComic('a'))).message, '後端的新訊息');
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.match((await failure(remote.listComics())).message, /Couldn't connect/);
  } finally { setLocale('zh-Hant'); }
});
