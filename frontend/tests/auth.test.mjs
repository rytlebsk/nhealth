import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../dist/i18n.js';
setLocale('zh-Hant');
import { credentialProblem, safeNext, loginUrl } from '../dist/auth.js';

globalThis.MOYE_CONFIG = { mock: false, apiBase: '/api' };
const { api, onUnauthorized } = await import('../dist/api.js?auth-tests');
const calls = [];
const reply = (status, body, headers = {}) => async (url, options) => {
  calls.push({ url, method: options.method ?? 'GET', body: options.body, credentials: options.credentials });
  return { ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body };
};
const failure = async promise => { try { await promise; } catch (error) { return error; } assert.fail('expected rejection'); };

test('auth calls use the backend routes, POST JSON bodies and send cookies', async () => {
  globalThis.fetch = reply(201, null, { 'Content-Length': '0' });
  assert.equal(await api.register('amy', 'secret-123'), null); // 201 without a body is not INVALID_RESPONSE
  globalThis.fetch = reply(204, null);
  await api.login('amy', 'secret-123');
  await api.logout();
  globalThis.fetch = reply(200, { id: 7, username: 'amy' });
  assert.deepEqual(await api.me(), { id: 7, username: 'amy' });
  assert.deepEqual(calls.map(c => `${c.method} ${c.url}`), ['POST /api/auth/register', 'POST /api/auth/login', 'POST /api/auth/logout', 'GET /api/me']);
  assert.deepEqual(JSON.parse(calls[1].body), { username: 'amy', password: 'secret-123' });
  assert.equal(calls[2].body, undefined);
  assert.ok(calls.every(c => c.credentials === 'include'));
  globalThis.fetch = reply(200, { id: '7', username: 'amy' });
  assert.equal((await failure(api.me())).code, 'INVALID_RESPONSE');
});

test('401 triggers the unauthorized handler, except wrong credentials on the login form', async () => {
  const seen = []; onUnauthorized(error => seen.push(error.code));
  globalThis.fetch = reply(401, { error: { code: 'UNAUTHORIZED', message: '請登入後再試一次' } });
  assert.equal((await failure(api.me())).status, 401);
  globalThis.fetch = reply(401, { error: { code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' } });
  assert.equal((await failure(api.login('amy', 'wrong-pass'))).code, 'INVALID_CREDENTIALS');
  globalThis.fetch = reply(409, { error: { code: 'USERNAME_TAKEN', message: '這個使用者名稱已被使用' } });
  assert.equal((await failure(api.register('amy', 'secret-123'))).code, 'USERNAME_TAKEN');
  assert.deepEqual(seen, ['UNAUTHORIZED']);
  onUnauthorized(null);
});

test('credential rules match the backend (1–32 chars, password at least 8 bytes on register)', () => {
  assert.equal(credentialProblem({ username: '', password: 'x' }).field, 'username');
  assert.equal(credentialProblem({ username: 'a'.repeat(33), password: 'x' }).field, 'username');
  assert.equal(credentialProblem({ username: '😀'.repeat(32), password: 'x' }), null); // 32 chars even though 64 UTF-16 units
  assert.equal(credentialProblem({ username: 'amy', password: '' }).field, 'password');
  assert.equal(credentialProblem({ username: 'amy', password: 'short' }), null); // login does not enforce length
  assert.equal(credentialProblem({ username: 'amy', password: 'short', confirm: 'short' }, 'register').field, 'password');
  assert.equal(credentialProblem({ username: 'amy', password: '密碼三字', confirm: '密碼三字' }, 'register'), null); // 12 bytes
  assert.equal(credentialProblem({ username: 'amy', password: 'secret-123', confirm: 'secret-124' }, 'register').field, 'confirm');
});

test('next only returns to same-site pages that are not the login page', () => {
  const base = 'http://127.0.0.1:4173/login.html?next=x';
  assert.equal(safeNext('/reader.html?comic=1#page=3', base), '/reader.html?comic=1#page=3');
  assert.equal(safeNext('comic.html?comic=2', base), '/comic.html?comic=2');
  for (const bad of ['https://evil.example/', '//evil.example/x', 'javascript:alert(1)', '/login.html', null, ''])
    assert.equal(safeNext(bad, base), bad === null || bad === '' ? '/' : './');
  assert.equal(loginUrl({ pathname: '/reader.html', search: '?comic=1', hash: '#page=3' }), 'login.html?next=%2Freader.html%3Fcomic%3D1%23page%3D3');
});
