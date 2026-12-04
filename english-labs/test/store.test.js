import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Store,
  CATEGORIES,
  PASSAGES,
  DEFAULT_SETTINGS,
  dateKey,
} from '../js/store.js';

class MemoryStorage {
  constructor(seed = {}) {
    this.map = new Map(Object.entries(seed));
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }
}

const word = { id: 'num_one', term: 'one' };
const passage = { id: 'road_not_taken' };

test('recordWordAnswer tracks status, counters and today activity', () => {
  const storage = new MemoryStorage();
  const store = new Store(storage);

  store.recordWordAnswer(word, true);
  assert.equal(store.progressFor(word.id).status, 'known');
  assert.equal(store.progressFor(word.id).seen, 1);
  assert.equal(store.progressFor(word.id).correct, 1);
  assert.equal(store.wordsToday, 1);
  assert.equal(store.totalKnownWords, 1);
  assert.ok(storage.getItem('lf_words_v1'));

  store.recordWordAnswer(word, false);
  assert.equal(store.progressFor(word.id).status, 'learning');
  assert.equal(store.progressFor(word.id).seen, 2);
  assert.equal(store.progressFor(word.id).correct, 1);
  assert.equal(store.progressFor(word.id).wrong, 1);
  assert.equal(store.wordsToday, 2);
});

test('recordPassageResult keeps the best score', () => {
  const store = new Store(new MemoryStorage());
  store.recordPassageResult(passage, 80);
  assert.equal(store.passageProgressFor(passage.id).attempts, 1);
  assert.equal(store.passageProgressFor(passage.id).bestScore, 80);
  assert.equal(store.passageProgressFor(passage.id).completed, true);
  assert.equal(store.passagesToday, 1);

  store.recordPassageResult(passage, 60);
  assert.equal(store.passageProgressFor(passage.id).attempts, 2);
  assert.equal(store.passageProgressFor(passage.id).bestScore, 80);
  assert.equal(store.passageProgressFor(passage.id).lastScore, 60);
});

test('addStudySeconds accumulates and ignores non-positive values', () => {
  const store = new Store(new MemoryStorage());
  store.addStudySeconds(90);
  store.addStudySeconds(30);
  store.addStudySeconds(0);
  store.addStudySeconds(-10);
  assert.equal(store.todayActivity.seconds, 120);
  assert.equal(store.weeklyStudySeconds, 120);
});

test('streak increments on consecutive days and resets after a gap', () => {
  const store = new Store(new MemoryStorage());
  store.touchStudy(new Date(2026, 11, 1, 9));
  assert.equal(store.streak, 1);
  store.touchStudy(new Date(2026, 11, 1, 20));
  assert.equal(store.streak, 1);
  store.touchStudy(new Date(2026, 11, 2, 9));
  assert.equal(store.streak, 2);
  store.touchStudy(new Date(2026, 11, 4, 9));
  assert.equal(store.streak, 1);
  assert.equal(store.longestStreak, 2);
});

test('resetProgress clears records but keeps settings', () => {
  const storage = new MemoryStorage();
  const store = new Store(storage);
  store.updateSettings({ dailyWordGoal: 20 });
  store.recordWordAnswer(word, true);
  store.recordPassageResult(passage, 70);
  store.addStudySeconds(60);

  store.resetProgress();
  assert.deepEqual(store.words, {});
  assert.deepEqual(store.passages, {});
  assert.deepEqual(store.activity, {});
  assert.equal(store.streak, 0);
  assert.equal(store.settings.dailyWordGoal, 20);
  assert.equal(storage.getItem('lf_words_v1'), null);
  assert.equal(storage.getItem('lf_passages_v1'), null);
  assert.equal(storage.getItem('lf_activity_v1'), null);
  assert.equal(storage.getItem('lf_streak_v1'), null);
});

test('settings and word progress survive a reload', () => {
  const storage = new MemoryStorage();
  const first = new Store(storage);
  first.updateSettings({ dailyWordGoal: 30, themeMode: 'dark' });
  first.recordWordAnswer(word, true);

  const second = new Store(storage);
  assert.equal(second.settings.dailyWordGoal, 30);
  assert.equal(second.settings.themeMode, 'dark');
  assert.equal(second.progressFor(word.id).status, 'known');
  assert.equal(second.totalKnownWords, 1);
});

test('corrupt storage falls back to defaults', () => {
  const storage = new MemoryStorage({
    lf_words_v1: 'not json',
    lf_settings_v1: '{bad',
    lf_streak_v1: 'nope',
  });
  const store = new Store(storage);
  assert.deepEqual(store.words, {});
  assert.deepEqual(store.settings, { ...DEFAULT_SETTINGS });
  assert.equal(store.streak, 0);
});

test('nextCategory and nextPassage advance after completion', () => {
  const store = new Store(new MemoryStorage());
  assert.equal(store.nextCategory.id, CATEGORIES[0].id);
  assert.equal(store.nextPassage.id, PASSAGES[0].id);

  for (const item of CATEGORIES[0].words) store.words[item.id] = { status: 'known' };
  store.passages[PASSAGES[0].id] = { completed: true };

  assert.equal(store.nextCategory.id, CATEGORIES[1].id);
  assert.equal(store.nextPassage.id, PASSAGES[1].id);
});

test('daily goal progress is clamped', () => {
  const store = new Store(new MemoryStorage());
  store.updateSettings({ dailyWordGoal: 2 });
  store.recordWordAnswer({ id: 'a' }, true);
  assert.equal(store.todayGoalProgress, 0.5);
  store.recordWordAnswer({ id: 'b' }, true);
  store.recordWordAnswer({ id: 'c' }, true);
  assert.equal(store.todayGoalProgress, 1);
});

test('dateKey is stable and local', () => {
  assert.equal(dateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
