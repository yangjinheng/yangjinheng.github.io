import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../js/content.js';

test('content has the expected scope', () => {
  assert.equal(CONTENT.categories.length, 11);
  assert.equal(CONTENT.passages.length, 8);
  const total = CONTENT.categories.reduce((sum, category) => sum + category.words.length, 0);
  assert.equal(total, 119);
});

test('category and word ids are unique', () => {
  const categoryIds = new Set();
  const wordIds = new Set();
  for (const category of CONTENT.categories) {
    assert.ok(!categoryIds.has(category.id), `duplicate category ${category.id}`);
    categoryIds.add(category.id);
    for (const word of category.words) {
      assert.ok(!wordIds.has(word.id), `duplicate word ${word.id}`);
      wordIds.add(word.id);
    }
  }
});

test('every word has complete study fields', () => {
  for (const category of CONTENT.categories) {
    assert.ok(category.nameZh && category.nameEn && category.section, category.id);
    for (const word of category.words) {
      for (const field of ['term', 'phonetic', 'partOfSpeech', 'meaningZh', 'example', 'exampleZh']) {
        assert.ok(String(word[field] ?? '').trim(), `${word.id} missing ${field}`);
      }
      assert.match(word.phonetic, /^\/.+\/$/, `${word.id} phonetic should be wrapped in slashes`);
    }
  }
});

test('every passage has blocks, translations and vocabulary', () => {
  const ids = new Set();
  for (const passage of CONTENT.passages) {
    assert.ok(!ids.has(passage.id), `duplicate passage ${passage.id}`);
    ids.add(passage.id);
    for (const field of ['title', 'titleZh', 'author', 'type', 'level', 'introZh', 'sourceNote']) {
      assert.ok(String(passage[field] ?? '').trim(), `${passage.id} missing ${field}`);
    }
    assert.ok(passage.blocks.length > 0, `${passage.id} has no blocks`);
    for (const block of passage.blocks) {
      assert.ok(String(block.text ?? '').trim(), `${passage.id} empty block`);
      assert.ok(String(block.translationZh ?? '').trim(), `${passage.id} empty translation`);
    }
    assert.ok(passage.vocab.length > 0, `${passage.id} has no vocab`);
    for (const item of passage.vocab) {
      assert.ok(item.term && item.meaningZh, `${passage.id} incomplete vocab`);
    }
  }
});
