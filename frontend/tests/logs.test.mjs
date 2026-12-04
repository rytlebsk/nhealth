import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../dist/i18n.js';
setLocale('zh-Hant');
import { LEVELS, isLog, matchesFilter, skippedBetween, formatTime, formatLine, downloadName, isLoopbackHost } from '../dist/logs-model.js';

const log = (fields = {}) => ({ id: 2, time: Date.UTC(2026, 11, 4, 9, 37, 5, 31), level: 'warn', message: 'Upstream error: NotFound', ...fields });

test('accepts only the backend Log shape', () => {
  assert.ok(isLog(log()));
  for (const level of LEVELS) assert.ok(isLog(log({ level })));
  for (const bad of [null, {}, log({ id: -1 }), log({ id: 1.5 }), log({ id: '2' }), log({ time: '1796376233231' }), log({ level: 'trace' }), log({ level: 'WARN' }), log({ message: null })])
    assert.equal(isLog(bad), false);
});

test('filters by level set and case-insensitive message search', () => {
  const all = new Set(LEVELS);
  assert.ok(matchesFilter(log(), { levels: all }));
  assert.equal(matchesFilter(log(), { levels: new Set(['error']) }), false);
  assert.ok(matchesFilter(log(), { levels: all, query: '  notfound ' }));
  assert.equal(matchesFilter(log(), { levels: all, query: 'cdn' }), false);
});

test('detects skipped ids only within one connection', () => {
  assert.equal(skippedBetween(null, 37), 0); // 快照第一筆不一定是 0
  assert.equal(skippedBetween(4, 5), 0);
  assert.equal(skippedBetween(4, 9), 4);
  assert.equal(skippedBetween(9, 3), 0);
});

test('exports lines in local time with the backend level tag', () => {
  const sample = log();
  const d = new Date(sample.time), p = n => String(n).padStart(2, '0');
  const expected = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.031`;
  assert.equal(formatTime(sample.time), expected);
  assert.equal(formatLine(sample), `${expected} [Warn] Upstream error: NotFound`);
  assert.match(downloadName(sample.time), /^nhealth-logs-\d{8}-\d{6}\.txt$/);
});

test('shows the log entry only on loopback hosts', () => {
  for (const host of ['127.0.0.1', '127.0.1.1', 'localhost', '[::1]']) assert.ok(isLoopbackHost(host), host);
  for (const host of ['192.168.0.83', '10.0.0.2', 'example.com', '127.0.0.1.example.com', '']) assert.equal(isLoopbackHost(host), false, host);
});
