import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalize,
  tokenize,
  score,
  liveMatchedIndices,
  aggregateScore,
} from '../js/scorer.js';

test('normalize lowercases, strips punctuation and expands contractions', () => {
  assert.equal(normalize('Hello,   World!'), 'hello world');
  assert.equal(normalize('I\u2019m here.'), 'i am here');
  assert.equal(normalize("don't stop"), 'do not stop');
  assert.equal(normalize("can't"), 'can not');
  assert.equal(normalize('--'), '');
});

test('tokenize returns words after normalization', () => {
  assert.deepEqual(tokenize("It's a test."), ['it', 'is', 'a', 'test']);
  assert.deepEqual(tokenize(''), []);
});

test('exact match scores 100 with every token correct', () => {
  const result = score('The road not taken', 'the road not taken');
  assert.equal(result.score, 100);
  assert.equal(result.matchedCount, 4);
  assert.equal(result.targetCount, 4);
  assert.deepEqual(result.tokens.map((token) => token.status), ['correct', 'correct', 'correct', 'correct']);
  assert.deepEqual(result.extraTokens, []);
});

test('a wrong word is aligned as wrong and lowers the score', () => {
  const result = score('one two three', 'one too three');
  assert.equal(result.score, 67);
  assert.deepEqual(result.tokens.map((token) => token.status), ['correct', 'wrong', 'correct']);
  assert.equal(result.tokens[1].spoken, 'too');
});

test('a missing word is reported without shifting later tokens', () => {
  const result = score('one two three', 'one three');
  assert.equal(result.score, 67);
  assert.deepEqual(result.tokens.map((token) => token.status), ['correct', 'missing', 'correct']);
});

test('extra spoken words do not reduce the score but are listed', () => {
  const result = score('one two', 'one two three');
  assert.equal(result.score, 100);
  assert.deepEqual(result.extraTokens, ['three']);
});

test('empty target is unscored', () => {
  const result = score('', 'hello');
  assert.equal(result.score, 0);
  assert.equal(result.targetCount, 0);
  assert.deepEqual(result.extraTokens, ['hello']);
});

test('liveMatchedIndices greedily matches in order', () => {
  const matched = liveMatchedIndices(['the', 'road', 'not', 'taken'], 'the road');
  assert.deepEqual([...matched].sort((a, b) => a - b), [0, 1]);
  const skipped = liveMatchedIndices(['the', 'road', 'not', 'taken'], 'road taken');
  assert.deepEqual([...skipped].sort((a, b) => a - b), [1, 3]);
});

test('aggregateScore weights by target token count', () => {
  assert.equal(aggregateScore([
    { targetCount: 4, matchedCount: 3 },
    { targetCount: 2, matchedCount: 2 },
  ]), 83);
  assert.equal(aggregateScore([]), 0);
});
