import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWordQueue,
  buildMeaningOptions,
  categoryKnownCount,
  categoryMastery,
} from '../js/session.js';

const category = {
  id: 'demo',
  words: [
    { id: 'a', term: 'one', meaningZh: '一' },
    { id: 'b', term: 'two', meaningZh: '二' },
    { id: 'c', term: 'three', meaningZh: '三' },
    { id: 'd', term: 'four', meaningZh: '四' },
    { id: 'e', term: 'five', meaningZh: '五' },
  ],
};

test('buildWordQueue keeps authored order and skips known words', () => {
  const queue = buildWordQueue(category, { b: { status: 'known' } });
  assert.deepEqual(queue.map((word) => word.id), ['a', 'c', 'd', 'e']);
});

test('buildWordQueue returns the whole group when everything is known', () => {
  const progress = Object.fromEntries(category.words.map((word) => [word.id, { status: 'known' }]));
  assert.equal(buildWordQueue(category, progress).length, 5);
});

test('buildWordQueue reviewAll ignores mastery', () => {
  const progress = Object.fromEntries(category.words.map((word) => [word.id, { status: 'known' }]));
  assert.equal(buildWordQueue(category, progress, { reviewAll: true }).length, 5);
});

test('buildMeaningOptions returns four unique same-category meanings including the answer', () => {
  const options = buildMeaningOptions(category.words[0], category, { random: () => 0.42 });
  assert.equal(options.length, 4);
  assert.equal(new Set(options).size, 4);
  assert.ok(options.includes('一'));
  const allowed = new Set(category.words.map((word) => word.meaningZh));
  for (const option of options) assert.ok(allowed.has(option));
});

test('buildMeaningOptions degrades gracefully in a tiny group', () => {
  const tiny = { id: 'tiny', words: [{ id: 'x', term: 'x', meaningZh: '甲' }, { id: 'y', term: 'y', meaningZh: '乙' }] };
  const options = buildMeaningOptions(tiny.words[0], tiny);
  assert.deepEqual([...options].sort(), ['乙', '甲'].sort());
});

test('category mastery counts known words', () => {
  const progress = { a: { status: 'known' }, c: { status: 'known' }, d: { status: 'learning' } };
  assert.equal(categoryKnownCount(category, progress), 2);
  assert.equal(categoryMastery(category, progress), 0.4);
  assert.equal(categoryMastery({ words: [] }, {}), 0);
});
