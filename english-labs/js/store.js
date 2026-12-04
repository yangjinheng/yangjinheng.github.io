import { CONTENT } from './content.js';

export const CATEGORIES = CONTENT.categories;
export const PASSAGES = CONTENT.passages;
export const TOTAL_WORDS = CATEGORIES.reduce((sum, c) => sum + c.words.length, 0);

export const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
export const PASSAGE_BY_ID = new Map(PASSAGES.map((p) => [p.id, p]));

const KEYS = {
  words: 'lf_words_v1',
  passages: 'lf_passages_v1',
  activity: 'lf_activity_v1',
  settings: 'lf_settings_v1',
  streak: 'lf_streak_v1',
};

export const DEFAULT_SETTINGS = Object.freeze({
  dailyWordGoal: 10,
  autoPlayWord: true,
  speechRate: 0.45,
  themeMode: 'system',
  showTranslation: true,
});

const pad = (n) => String(n).padStart(2, '0');

export function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateOnly(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function lastSevenDays(now = new Date()) {
  const today = dateOnly(now);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today);
    day.setDate(today.getDate() - (6 - index));
    return day;
  });
}

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAY_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function weekdayShort(date) {
  return WEEKDAY_SHORT[date.getDay()];
}

export function weekdayZh(date) {
  return WEEKDAY_ZH[date.getDay()];
}

export function dateLabel(date = new Date()) {
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekdayZh(date)}`;
}

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

const EMPTY_WORD = Object.freeze({
  status: 'fresh',
  seen: 0,
  correct: 0,
  wrong: 0,
  lastSeen: null,
});

const EMPTY_PASSAGE = Object.freeze({
  attempts: 0,
  bestScore: 0,
  lastScore: 0,
  completed: false,
  lastAt: null,
});

const EMPTY_ACTIVITY = Object.freeze({ words: 0, passages: 0, seconds: 0 });

export class Store {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.words = {};
    this.passages = {};
    this.activity = {};
    this.settings = { ...DEFAULT_SETTINGS };
    this.streak = 0;
    this.longestStreak = 0;
    this.lastStudyDate = null;
    this.listeners = new Set();
    this.load();
  }

  read(key) {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  write(key, value) {
    try {
      this.storage?.setItem(key, value);
    } catch {
      // Storage can be unavailable in private mode; the app still works in memory.
    }
  }

  remove(key) {
    try {
      this.storage?.removeItem(key);
    } catch {
      // Ignore.
    }
  }

  load() {
    this.words = this.parseObject(KEYS.words);
    this.passages = this.parseObject(KEYS.passages);
    this.activity = this.parseObject(KEYS.activity);

    const rawSettings = this.read(KEYS.settings);
    if (rawSettings) {
      try {
        this.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) };
      } catch {
        this.settings = { ...DEFAULT_SETTINGS };
      }
    }

    const rawStreak = this.read(KEYS.streak);
    if (rawStreak) {
      try {
        const streak = JSON.parse(rawStreak);
        this.streak = Number(streak.current) || 0;
        this.longestStreak = Number(streak.longest) || 0;
        this.lastStudyDate = streak.lastStudyDate || null;
      } catch {
        this.streak = 0;
        this.longestStreak = 0;
        this.lastStudyDate = null;
      }
    }
  }

  parseObject(key) {
    const raw = this.read(key);
    if (!raw) return {};
    try {
      const value = JSON.parse(raw);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener();
  }

  progressFor(wordId) {
    return this.words[wordId] ?? EMPTY_WORD;
  }

  passageProgressFor(passageId) {
    return this.passages[passageId] ?? EMPTY_PASSAGE;
  }

  activityFor(date = new Date()) {
    return this.activity[dateKey(date)] ?? EMPTY_ACTIVITY;
  }

  get todayActivity() {
    return this.activityFor(new Date());
  }

  get wordsToday() {
    return this.todayActivity.words;
  }

  get passagesToday() {
    return this.todayActivity.passages;
  }

  get totalKnownWords() {
    return Object.values(this.words).filter((item) => item.status === 'known').length;
  }

  get completedPassages() {
    return Object.values(this.passages).filter((item) => item.completed).length;
  }

  get totalStudySeconds() {
    return Object.values(this.activity).reduce((sum, item) => sum + (Number(item.seconds) || 0), 0);
  }

  get todayGoalProgress() {
    if (this.settings.dailyWordGoal <= 0) return 0;
    return Math.min(1, this.wordsToday / this.settings.dailyWordGoal);
  }

  get isTodayComplete() {
    return this.wordsToday >= this.settings.dailyWordGoal && this.passagesToday >= 1;
  }

  get recentDays() {
    return lastSevenDays(new Date()).map((date) => ({
      date,
      activity: this.activityFor(date),
    }));
  }

  get weeklyStudySeconds() {
    return this.recentDays.reduce((sum, day) => sum + (Number(day.activity.seconds) || 0), 0);
  }

  get weeklyWords() {
    return this.recentDays.reduce((sum, day) => sum + (Number(day.activity.words) || 0), 0);
  }

  get nextCategory() {
    if (!CATEGORIES.length) return null;
    for (const category of CATEGORIES) {
      if (this.categoryKnownFor(category) < category.words.length) return category;
    }
    return CATEGORIES[0];
  }

  get nextPassage() {
    if (!PASSAGES.length) return null;
    for (const passage of PASSAGES) {
      if (!this.passageProgressFor(passage.id).completed) return passage;
    }
    return PASSAGES[0];
  }

  categoryKnownFor(category) {
    return category.words.filter((word) => this.progressFor(word.id).status === 'known').length;
  }

  categoryMasteryFor(category) {
    if (!category.words.length) return 0;
    return this.categoryKnownFor(category) / category.words.length;
  }

  recordWordAnswer(word, correct) {
    const previous = this.progressFor(word.id);
    this.words[word.id] = {
      status: correct ? 'known' : 'learning',
      seen: (Number(previous.seen) || 0) + 1,
      correct: (Number(previous.correct) || 0) + (correct ? 1 : 0),
      wrong: (Number(previous.wrong) || 0) + (correct ? 0 : 1),
      lastSeen: new Date().toISOString(),
    };
    this.addActivity({ words: 1 });
    this.touchStudy(new Date());
    this.write(KEYS.words, JSON.stringify(this.words));
    this.write(KEYS.activity, JSON.stringify(this.activity));
    this.emit();
  }

  recordPassageResult(passage, score) {
    const previous = this.passageProgressFor(passage.id);
    this.passages[passage.id] = {
      attempts: (Number(previous.attempts) || 0) + 1,
      bestScore: Math.max(Number(previous.bestScore) || 0, score),
      lastScore: score,
      completed: true,
      lastAt: new Date().toISOString(),
    };
    this.addActivity({ passages: 1 });
    this.touchStudy(new Date());
    this.write(KEYS.passages, JSON.stringify(this.passages));
    this.write(KEYS.activity, JSON.stringify(this.activity));
    this.emit();
  }

  addStudySeconds(seconds) {
    if (!seconds || seconds <= 0) return;
    const key = dateKey(new Date());
    const current = this.activity[key] ?? { ...EMPTY_ACTIVITY };
    this.activity[key] = {
      words: Number(current.words) || 0,
      passages: Number(current.passages) || 0,
      seconds: (Number(current.seconds) || 0) + Math.round(seconds),
    };
    this.touchStudy(new Date());
    this.write(KEYS.activity, JSON.stringify(this.activity));
    this.emit();
  }

  addActivity({ words = 0, passages = 0 }) {
    const key = dateKey(new Date());
    const current = this.activity[key] ?? { ...EMPTY_ACTIVITY };
    this.activity[key] = {
      words: (Number(current.words) || 0) + words,
      passages: (Number(current.passages) || 0) + passages,
      seconds: Number(current.seconds) || 0,
    };
  }

  touchStudy(now) {
    const today = dateKey(now);
    if (this.lastStudyDate === today) return;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (this.lastStudyDate === dateKey(yesterday)) {
      this.streak += 1;
    } else {
      this.streak = 1;
    }
    if (this.streak > this.longestStreak) this.longestStreak = this.streak;
    this.lastStudyDate = today;
    this.write(
      KEYS.streak,
      JSON.stringify({
        current: this.streak,
        longest: this.longestStreak,
        lastStudyDate: this.lastStudyDate,
      }),
    );
  }

  updateSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    this.write(KEYS.settings, JSON.stringify(this.settings));
    this.emit();
  }

  setDailyWordGoal(goal) {
    this.updateSettings({ dailyWordGoal: goal });
  }

  setAutoPlayWord(value) {
    this.updateSettings({ autoPlayWord: Boolean(value) });
  }

  setSpeechRate(value) {
    this.updateSettings({ speechRate: Number(value) });
  }

  setThemeMode(mode) {
    this.updateSettings({ themeMode: mode });
  }

  setShowTranslation(value) {
    this.updateSettings({ showTranslation: Boolean(value) });
  }

  resetProgress() {
    this.words = {};
    this.passages = {};
    this.activity = {};
    this.streak = 0;
    this.longestStreak = 0;
    this.lastStudyDate = null;
    this.remove(KEYS.words);
    this.remove(KEYS.passages);
    this.remove(KEYS.activity);
    this.remove(KEYS.streak);
    this.emit();
  }
}

export function applyTheme(settings) {
  const root = document.documentElement;
  const mode = settings?.themeMode ?? 'system';
  root.dataset.theme = mode;
  const dark = mode === 'dark'
    || (mode === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#111311' : '#F4F1EA');
}
