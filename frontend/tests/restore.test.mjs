import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSettings } from '../dist/ui.js';
import { resumePage } from '../dist/model.js';

const DEFAULTS = { hand: 'right', theme: 'auto', width: 'normal', accent: 'purple', protect: 'off', chineseFlag: 'cn', perPage: null, locale: 'auto' };

test('parseSettings keeps every valid stored value', () => {
  const raw = { hand: 'left', theme: 'dark', width: 'wide', accent: 'amber', protect: 'on', chineseFlag: 'tw', perPage: 45, locale: 'en' };
  assert.deepEqual(parseSettings(raw), raw);
  assert.equal(parseSettings({ theme: 'light' }).theme, 'light');
  assert.equal('user' in parseSettings({ user: 'old name' }), false); // 使用者名稱設定已移除
});

test('parseSettings falls back to the defaults for invalid values', () => {
  const raw = { hand: 'middle', theme: 'sepia', width: 'huge', accent: 'black', protect: true, chineseFlag: 'xx', perPage: 48, locale: 'fr' };
  assert.deepEqual(parseSettings(raw), DEFAULTS);
  for (const perPage of [0, 3, 105, '25', 25.5]) assert.equal(parseSettings({ perPage }).perPage, null, String(perPage));
  assert.equal(parseSettings({ perPage: 5 }).perPage, 5);
  assert.equal(parseSettings({ perPage: 100 }).perPage, 100);
  assert.equal(parseSettings({ chineseFlag: 'toString' }).chineseFlag, 'cn'); // 只接受自己的 key，不吃原型上的名稱
});

test('parseSettings treats missing or broken storage as all defaults', () => {
  for (const raw of [{}, null, undefined, 'text', 7, []]) assert.deepEqual(parseSettings(raw), DEFAULTS, String(raw));
});

test('resumePage keeps the stored page within 1 to the page count', () => {
  assert.equal(resumePage(5, 24), 5);
  assert.equal(resumePage(1, 24), 1);
  assert.equal(resumePage(99, 24), 24);
  assert.equal(resumePage(0, 24), 1);
  assert.equal(resumePage(-3, 24), 1);
  assert.equal(resumePage(3.7, 24), 3);
  assert.equal(resumePage('7', 24), 7);
  assert.equal(resumePage('abc', 24), 1);
  assert.equal(resumePage(null, 24), 1);
});
