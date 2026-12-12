import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentToken, hintsFor, applyHint, idHint } from '../dist/search-hints.js';

const values = token => hintsFor(token).map(hint => hint.value);

test('currentToken finds the segment under the caret at the start, middle and end', () => {
  const text = 'aoi 20 7d';
  assert.deepEqual(currentToken(text, 0), { start: 0, end: 3, token: 'aoi' });
  assert.deepEqual(currentToken(text, 5), { start: 4, end: 6, token: '20' });
  assert.deepEqual(currentToken(text, 6), { start: 4, end: 6, token: '20' });
  assert.deepEqual(currentToken(text, text.length), { start: 7, end: 9, token: '7d' });
  assert.deepEqual(currentToken('aoi ', 4), { start: 4, end: 4, token: '' });
});

test('currentToken does not split on spaces inside double quotes', () => {
  const text = 'tag:"big boy" 20';
  assert.deepEqual(currentToken(text, 8), { start: 0, end: 13, token: 'tag:"big boy"' });
  assert.deepEqual(currentToken('"rainy da', 9), { start: 0, end: 9, token: '"rainy da' });
});

test('hintsFor suggests pages, favorites and upload dates', () => {
  assert.deepEqual(values('20'), ['pages:>20', 'pages:<20', 'favorites:>=20']);
  assert.deepEqual(values('>=100'), ['pages:>=100', 'favorites:>=100']);
  assert.deepEqual(values('<5'), ['pages:<5', 'favorites:<5']);
  assert.deepEqual(values('7d'), ['uploaded:<7d', 'uploaded:>7d']);
  assert.deepEqual(values('2W'), ['uploaded:<2w', 'uploaded:>2w']);
  assert.deepEqual(values('<1m'), ['uploaded:<1m']);
  assert.deepEqual(values('-20'), ['-pages:>20', '-pages:<20', '-favorites:>=20']);
  assert.deepEqual(values('-2w'), ['-uploaded:<2w', '-uploaded:>2w']);
});

test('hintsFor gives keys and params for the description text', () => {
  assert.deepEqual(hintsFor('7d')[0], { value: 'uploaded:<7d', key: 'hints.uploadedWithin', params: { count: 7, unit: 'd' } });
  assert.deepEqual(hintsFor('-20')[2], { value: '-favorites:>=20', key: 'hints.favoritesAtLeast', params: { count: 20, negated: true } });
});

test('plain words suggest matching languages first, then an exact phrase and an artist', () => {
  assert.deepEqual(values('aoi'), ['"aoi"', 'artist:aoi']);
  assert.deepEqual(values('eng'), ['language:english', '"eng"', 'artist:eng']);
  assert.deepEqual(values('Chi'), ['language:chinese', '"Chi"', 'artist:Chi']);
  assert.deepEqual(values('英'), ['language:english', '"英"', 'artist:英']);
  assert.deepEqual(values('日本'), ['language:japanese', '"日本"', 'artist:日本']);
  assert.deepEqual(values('-eng'), ['-language:english', '-"eng"', '-artist:eng']);
  assert.deepEqual(values('e'), ['"e"', 'artist:e']); // 英文名至少要打 2 個字母才比對語言
  assert.deepEqual(values('7y'), ['"7y"', 'artist:7y']);
  assert.deepEqual(hintsFor('eng')[0], { value: 'language:english', key: 'hints.language', params: { language: 'english' } });
  assert.deepEqual(hintsFor('aoi')[1], { value: 'artist:aoi', key: 'hints.artist', params: { word: 'aoi' } });
});

test('hintsFor stays quiet for existing syntax, unfinished phrases and half-typed comparisons', () => {
  for (const token of ['artist:aoi', 'pages:>10', '"big', '-', '--20', '', '>', '20x<', 'a=b'])
    assert.deepEqual(hintsFor(token), [], token);
});

test('applyHint replaces only that segment and puts the caret after a trailing space', () => {
  const text = 'aoi 20 rain';
  const range = currentToken(text, 5);
  assert.deepEqual(applyHint(text, range, 'pages:>20'), { text: 'aoi pages:>20 rain', caret: 14 });
  const end = currentToken('aoi 7d', 6);
  assert.deepEqual(applyHint('aoi 7d', end, 'uploaded:<7d'), { text: 'aoi uploaded:<7d ', caret: 17 });
  assert.deepEqual(applyHint('20', currentToken('20', 2), 'pages:<20'), { text: 'pages:<20 ', caret: 10 });
});

test('idHint offers to open a comic only when the whole input is one id', () => {
  assert.deepEqual(idHint('123456'), { value: '#123456', key: 'hints.openId', params: { id: '123456' }, open: true });
  assert.equal(idHint('  #42 ').params.id, '42');
  assert.equal(idHint('007').params.id, '7');
  assert.equal(idHint('0').params.id, '0');
  for (const text of ['', 'aoi', '123 456', 'aoi 123', '-123', '>20', '12a', '#', null, undefined]) assert.equal(idHint(text), null, String(text));
});
