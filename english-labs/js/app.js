import {
  CATEGORIES,
  PASSAGES,
  TOTAL_WORDS,
  CATEGORY_BY_ID,
  PASSAGE_BY_ID,
  Store,
  applyTheme,
  dateKey,
  dateLabel,
  greeting,
  weekdayShort,
} from './store.js';
import { buildMeaningOptions, buildWordQueue } from './session.js';
import { score } from './scorer.js';
import { Tts, Asr, asrErrorLabel } from './speech.js';
import { icon } from './icons.js';

const app = document.getElementById('app');
const store = new Store();
const tts = new Tts();
const asr = new Asr();

let route = parseRoute();
let wordSession = null;
let passageDetail = null;
let shadowSession = null;
let passageFilter = '全部';
let timer = null;
let toastTimer = null;
let toastEl = null;
let modal = null;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const percent = (value) => `${Math.round(clamp(Number(value) || 0, 0, 1) * 100)}%`;

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'words') {
    return parts[1] ? { name: 'word-session', id: parts[1] } : { name: 'words' };
  }
  if (parts[0] === 'passages') {
    if (parts[1] && parts[2] === 'shadow') return { name: 'shadow', id: parts[1] };
    return parts[1] ? { name: 'passage', id: parts[1] } : { name: 'passages' };
  }
  if (parts[0] === 'profile') return { name: 'profile' };
  return { name: 'today' };
}

function go(hash) {
  if (location.hash !== hash) location.hash = hash;
}

function replaceHash(hash) {
  history.replaceState(null, '', hash);
  route = parseRoute();
  renderRoute();
}

function startTimer() {
  timer = { start: Date.now(), recorded: false };
}

function recordTimer() {
  if (!timer || timer.recorded) return;
  timer.recorded = true;
  const seconds = Math.round((Date.now() - timer.start) / 1000);
  if (seconds > 2) store.addStudySeconds(seconds);
}

function teardown() {
  recordTimer();
  timer = null;
  tts.stop();
  asr.cancel();
  wordSession = null;
  passageDetail = null;
  shadowSession = null;
  closeModal(false);
}

function setView(content, { nav = false, active = '' } = {}) {
  app.innerHTML = `<main class="view">${content}</main>${nav ? tabbar(active) : ''}`;
  document.body.classList.toggle('has-nav', nav);
  animateRings();
}

function tabbar(active) {
  const items = [
    ['today', '今日', 'today', '#/today'],
    ['words', '词库', 'book', '#/words'],
    ['passages', '跟读', 'waveform', '#/passages'],
    ['profile', '我的', 'person', '#/profile'],
  ];
  return `<nav class="tabbar" aria-label="主导航"><div class="tabbar-inner">${items
    .map(([id, label, iconName, href]) => `<a class="tab" href="${href}"${id === active ? ' aria-current="page"' : ''}><span class="tab-icon">${icon(iconName, 22)}</span><span>${label}</span></a>`)
    .join('')}</div></nav>`;
}

function screen(content) {
  return `<section class="screen">${content}</section>`;
}

function topbar({ title, back, leading = '', actions = '', meta = '' }) {
  const left = leading || `<a class="icon-btn" href="${back}" aria-label="返回">${icon('arrow-left')}</a>`;
  return `<header class="topbar"><div class="topbar-inner">${left}<h1 class="topbar-title">${esc(title)}</h1>${meta}${actions}</div></header>`;
}

function progress(value, { thin = false } = {}) {
  return `<div class="progress${thin ? ' thin' : ''}"><span style="width:${percent(value)}"></span></div>`;
}

function sectionLabel(text, trailing = '') {
  return `<div class="section-label"><span class="eyebrow">${esc(text)}</span>${trailing ? `<span class="trailing">${esc(trailing)}</span>` : ''}</div>`;
}

function tag(text) {
  return `<span class="tag">${esc(text)}</span>`;
}

function iconBadge(name) {
  return `<span class="icon-badge">${icon(name, 20)}</span>`;
}

function streakChip(streak) {
  return `<span class="streak-chip${streak > 0 ? ' active' : ''}">${icon('flame', 15)}<span>${streak > 0 ? `${streak} 天` : '今天开始'}</span></span>`;
}

function weekChart(days) {
  const today = dateKey(new Date());
  const maxWords = days.reduce((max, day) => Math.max(max, Number(day.activity.words) || 0), 0);
  const scale = maxWords || 1;
  return `<div class="week">${days
    .map((day) => {
      const words = Number(day.activity.words) || 0;
      const height = 4 + (words / scale) * 50;
      const isToday = dateKey(day.date) === today;
      return `<div class="week-day${isToday ? ' today' : ''}"><div class="week-bar-wrap"><span class="week-bar${isToday ? ' today' : words > 0 ? ' has' : ''}" style="height:${height.toFixed(1)}px"></span></div><span class="week-label">${weekdayShort(day.date)}</span></div>`;
    })
    .join('')}</div>`;
}

function scoreRing(value, size = 96) {
  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamp(value, 0, 100) / 100);
  const color = value >= 75 ? 'var(--accent)' : value >= 50 ? 'var(--warning)' : 'var(--danger)';
  return `<div class="score-ring" style="width:${size}px;height:${size}px" role="img" aria-label="得分 ${value} 分"><svg width="${size}" height="${size}" viewBox="0 0 100 100"><circle class="ring-track" cx="50" cy="50" r="${radius}" fill="none" stroke-width="5.5"/><circle class="ring-value" cx="50" cy="50" r="${radius}" fill="none" stroke="${color}" stroke-width="5.5" stroke-linecap="round" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${circumference.toFixed(2)}" data-offset="${offset.toFixed(2)}"/></svg><div class="score-ring-text"><span class="score-ring-num">${value}</span><span class="score-ring-unit">分</span></div></div>`;
}

function animateRings() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.querySelectorAll('.ring-value[data-offset]').forEach((ring) => {
        ring.style.strokeDashoffset = ring.dataset.offset;
      });
    });
  });
}

function emptyState(iconName, title, body) {
  return `<div class="empty-state">${icon(iconName, 28)}<div class="empty-title">${esc(title)}</div><div class="empty-body">${esc(body)}</div></div>`;
}

function toast(message) {
  if (toastEl) toastEl.remove();
  if (toastTimer) clearTimeout(toastTimer);
  toastEl = document.createElement('div');
  toastEl.className = 'toast';
  toastEl.setAttribute('role', 'status');
  toastEl.textContent = message;
  toastEl.addEventListener('click', () => {
    toastEl?.remove();
    toastEl = null;
  });
  document.body.appendChild(toastEl);
  toastTimer = setTimeout(() => {
    toastEl?.remove();
    toastEl = null;
  }, 2600);
}

function showDialog({ title, body, confirmLabel = '确定', cancelLabel = '取消', danger = false }) {
  if (modal) closeModal(false);
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><h2 id="modal-title">${esc(title)}</h2><p>${esc(body)}</p><div class="modal-actions"><button class="text-btn" data-modal="cancel">${esc(cancelLabel)}</button><button class="primary-btn" data-modal="confirm"${danger ? ' style="background:var(--danger);color:var(--paper)"' : ''}>${esc(confirmLabel)}</button></div></div>`;
    document.body.appendChild(backdrop);

    const onKey = (event) => {
      if (event.key === 'Escape') closeModal(false);
    };
    const finish = (result) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      modal = null;
      resolve(result);
    };
    modal = { finish };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closeModal(false);
    });
    backdrop.querySelector('[data-modal="cancel"]').addEventListener('click', () => closeModal(false));
    backdrop.querySelector('[data-modal="confirm"]').addEventListener('click', () => closeModal(true));
    backdrop.querySelector('[data-modal="confirm"]').focus();
  });
}

function closeModal(result) {
  if (!modal) return;
  const { finish } = modal;
  modal = null;
  finish(result);
}

/* Today */

function renderToday() {
  const now = new Date();
  const category = store.nextCategory;
  const passage = store.nextPassage;
  const goal = store.settings.dailyWordGoal;
  const remaining = category ? category.words.length - store.categoryKnownFor(category) : 0;
  const planTrailing = store.isTodayComplete ? '已完成' : `${store.wordsToday} / ${goal} 词`;

  const categoryRow = category
    ? `<a class="plan-row" href="#/words/${category.id}">${iconBadge(category.icon)}<span class="plan-copy"><span class="plan-title">同类词 · ${esc(category.nameZh)}</span><span class="plan-sub">${esc(category.nameEn)} · ${remaining === 0 ? '整组复习' : `还剩 ${remaining} 词`}</span></span><span class="plan-trailing">${store.wordsToday}/${goal}</span>${icon('chevron-right', 18, 'plan-chevron')}</a>`
    : '';
  const passageRow = passage
    ? `<a class="plan-row" href="#/passages/${passage.id}">${iconBadge('waveform')}<span class="plan-copy"><span class="plan-title serif">${esc(passage.title)}</span><span class="plan-sub">${esc(passage.author)} · ${esc(passage.type)} · ${passage.estimatedMinutes} 分钟</span></span><span class="plan-trailing">${store.passagesToday}/1</span>${icon('chevron-right', 18, 'plan-chevron')}</a>`
    : '';
  const cta = category
    ? `<a class="primary-btn home-cta" href="#/words/${category.id}">开始今日学习 ${icon('arrow-right', 18)}</a>`
    : `<span class="primary-btn home-cta" aria-disabled="true">开始今日学习</span>`;

  setView(
    screen(`<div class="screen-scroll no-topbar">
      <div class="home-head"><span class="wordmark">LINGOFLOW</span>${streakChip(store.streak)}</div>
      <div class="greeting">${esc(greeting(now))}</div>
      <h1 class="home-title">今天，读一点英语。</h1>
      <div class="home-date">${esc(dateLabel(now))}</div>
      <div class="section">
        ${sectionLabel('今日计划', planTrailing)}
        ${categoryRow}
        ${categoryRow || passageRow ? '<div class="hairline indent"></div>' : ''}
        ${passageRow}
        ${cta}
      </div>
      <div class="section">
        ${sectionLabel('本周', `${store.weeklyWords} 词 · ${Math.floor(store.weeklyStudySeconds / 60)} 分钟`)}
        ${weekChart(store.recentDays)}
      </div>
      <div class="home-note">
        <h2 class="home-note-title">同类词，一起记</h2>
        <p class="home-note-text">数字、月份、季节……同一组词连续出现，干扰项也来自同组。大脑会建立语义网络，回忆更快。</p>
      </div>
    </div>`),
    { nav: true, active: 'today' },
  );
}

/* Word library */

function categoryRow(category) {
  const known = store.categoryKnownFor(category);
  const total = category.words.length;
  const mastery = total ? known / total : 0;
  return `<a class="category-row" href="#/words/${category.id}"><span class="category-top">${iconBadge(category.icon)}<span class="category-copy"><span class="category-name">${esc(category.nameZh)}</span><span class="category-sub">${esc(category.nameEn)} · ${total} 词</span></span><span class="category-count">${known}/${total}</span>${mastery >= 1 ? icon('check', 18, 'category-mark done') : icon('chevron-right', 18, 'category-mark')}</span><span class="category-progress" style="display:block">${progress(mastery, { thin: true })}</span></a>`;
}

function renderWords() {
  const known = store.totalKnownWords;
  const total = TOTAL_WORDS;
  const mastery = total ? known / total : 0;
  let sections = '';
  for (const section of ['基础枚举', '日常主题']) {
    const categories = CATEGORIES.filter((category) => category.section === section);
    if (!categories.length) continue;
    sections += `<div class="lib-section">${sectionLabel(section, `${categories.length} 组`)}${categories
      .map((category, index) => `${categoryRow(category)}${index < categories.length - 1 ? '<div class="hairline indent"></div>' : ''}`)
      .join('')}</div>`;
  }

  setView(
    screen(`<div class="screen-scroll no-topbar">
      <h1 class="page-title">词库</h1>
      <p class="page-sub">按语义组块刷词，一次记住一串。</p>
      <div class="lib-total"><span class="num">${known}</span><span class="den">/ ${total} 词</span><span class="pct">${percent(mastery)}</span></div>
      <div class="lib-progress">${progress(mastery)}</div>
      ${sections}
      <div class="lib-footer">每组刷完，错词会在本组队尾再出现一次。</div>
    </div>`),
    { nav: true, active: 'words' },
  );
}

/* Passage library */

function featuredPassage(passage, label) {
  return `<a class="featured" href="#/passages/${passage.id}">
    <div class="featured-label">${esc(label)}</div>
    <h2 class="featured-title">${esc(passage.title)}</h2>
    <div class="featured-meta">${esc(passage.author)} · ${esc(passage.titleZh)}</div>
    <p class="featured-intro">${esc(passage.introZh)}</p>
    <div class="tag-row">${tag(passage.type)}${tag(passage.level)}${tag(`${passage.estimatedMinutes} 分钟`)}${icon('arrow-right', 18, 'arrow')}</div>
  </a>`;
}

function passageRow(passage) {
  const progressValue = store.passageProgressFor(passage.id);
  return `<a class="passage-row" href="#/passages/${passage.id}"><span class="passage-copy"><span class="passage-title">${esc(passage.title)}</span><span class="passage-meta">${esc(passage.author)} · ${esc(passage.type)} · ${esc(passage.level)} · ${passage.estimatedMinutes} 分钟</span></span>${progressValue.completed && progressValue.bestScore > 0 ? `<span class="passage-score">${progressValue.bestScore}</span>` : ''}${icon('chevron-right', 18, 'passage-chevron')}</a>`;
}

function renderPassages(preserveScroll = false) {
  const scroller = document.querySelector('.screen-scroll');
  const scrollTop = preserveScroll && scroller ? scroller.scrollTop : 0;
  const featured = store.nextPassage;
  const allCompleted = store.completedPassages >= PASSAGES.length;
  const filters = ['全部', '诗歌', '散文', '演讲', '寓言'];
  const filtered = passageFilter === '全部'
    ? PASSAGES
    : PASSAGES.filter((passage) => passage.type === passageFilter);

  const list = filtered.length
    ? filtered
      .map((passage, index) => `${passageRow(passage)}${index < filtered.length - 1 ? '<div class="hairline"></div>' : ''}`)
      .join('')
    : emptyState('waveform', '这一类还没有短文', '换一个分类看看，或者从「全部」开始。');

  setView(
    screen(`<div class="screen-scroll no-topbar">
      <h1 class="page-title">跟读</h1>
      <p class="page-sub">先听，再开口。逐段模仿，直到句子顺下来。</p>
      ${featured ? featuredPassage(featured, allCompleted ? '复习一篇' : '下一篇') : ''}
      <div class="chips">${filters
        .map((filter) => `<button class="chip" data-action="filter-passage" data-filter="${esc(filter)}" aria-pressed="${passageFilter === filter}">${esc(filter)}</button>`)
        .join('')}</div>
      <div style="margin-top:18px">${list}</div>
      <div class="lib-footer">短文均选自公版作品，中文为意译。语音由系统 TTS 合成。</div>
    </div>`),
    { nav: true, active: 'passages' },
  );

  if (preserveScroll) {
    requestAnimationFrame(() => {
      const next = document.querySelector('.screen-scroll');
      if (next) next.scrollTop = scrollTop;
    });
  }
}

/* Passage detail */

function startPassageDetail(passage) {
  recordTimer();
  startTimer();
  passageDetail = {
    passage,
    playing: false,
    currentBlock: -1,
    speed: 1,
    token: 0,
    showTranslation: store.settings.showTranslation,
  };
  renderPassageDetail();
}

function renderPassageRoute(id) {
  const passage = PASSAGE_BY_ID.get(id);
  if (!passage) {
    replaceHash('#/passages');
    return;
  }
  if (!passageDetail || passageDetail.passage.id !== id) {
    startPassageDetail(passage);
  } else {
    renderPassageDetail();
  }
}

function renderPassageDetail() {
  const detail = passageDetail;
  if (!detail) return;
  const passage = detail.passage;
  const playingProgress = detail.playing && detail.currentBlock >= 0
    ? (detail.currentBlock + 1) / passage.blocks.length
    : 0;

  const blocks = passage.blocks
    .map((block, index) => `<div class="block${detail.playing && detail.currentBlock === index ? ' active' : ''}" id="block-${index}"><div class="block-text">${esc(block.text)}</div><div class="block-zh">${esc(block.translationZh)}</div></div>`)
    .join('');
  const vocab = passage.vocab
    .map((item, index) => `<div class="vocab-row"><div class="vocab-left"><div class="vocab-term">${esc(item.term)}</div><div class="vocab-phonetic">${esc(item.phonetic)}</div></div><div class="vocab-meaning">${esc(item.meaningZh)}</div></div>${index < passage.vocab.length - 1 ? '<div class="hairline"></div>' : ''}`)
    .join('');

  setView(
    screen(`${topbar({
      title: '跟读',
      back: '#/passages',
      actions: `<button class="icon-btn${detail.showTranslation ? ' active' : ''}" data-action="toggle-detail-translation" aria-label="${detail.showTranslation ? '隐藏译文' : '显示译文'}" aria-pressed="${detail.showTranslation}">${icon('translate')}</button>`,
    })}
    <div class="screen-scroll with-topbar${detail.showTranslation ? '' : ' hide-translations'}" id="detail-scroll">
      <div class="detail-tags">${tag(passage.type)}${tag(passage.level)}<span class="detail-minutes">${passage.estimatedMinutes} 分钟</span></div>
      <h1 class="detail-title">${esc(passage.title)}</h1>
      <div class="detail-title-zh">${esc(passage.titleZh)}</div>
      <div class="detail-author">${esc(passage.author)} · ${esc(passage.authorZh)}</div>
      <p class="detail-intro">${esc(passage.introZh)}</p>
      <div class="player">
        <div class="player-row">
          <button class="play-circle" data-action="toggle-play" aria-label="${detail.playing ? '暂停' : '播放'}">${icon(detail.playing ? 'pause' : 'play', 24)}</button>
          <div class="player-copy"><div class="player-title" id="player-title">${detail.playing ? `正在播放 · 第 ${detail.currentBlock + 1} 段` : '先听一遍'}</div><div class="player-sub" id="player-sub">${detail.playing ? '可以随时暂停，再开始跟读' : '听清停顿、重音和语气'}</div></div>
          <button class="speed-btn" data-action="toggle-speed">${detail.speed}x</button>
        </div>
        <div class="progress thin" id="player-progress"><span style="width:${percent(playingProgress)}"></span></div>
      </div>
      <div class="blocks">${blocks}</div>
      <div class="vocab-section">${sectionLabel('重点词')}${vocab}</div>
      <p class="source-note">${esc(passage.sourceNote)}</p>
    </div>
    <div class="bottom-bar"><div class="bottom-bar-inner"><a class="primary-btn" href="#/passages/${passage.id}/shadow">开始跟读</a></div></div>`),
  );
}

function updateDetailPlayer() {
  const detail = passageDetail;
  if (!detail) return;
  const title = document.getElementById('player-title');
  if (title) title.textContent = detail.playing ? `正在播放 · 第 ${detail.currentBlock + 1} 段` : '先听一遍';
  const sub = document.getElementById('player-sub');
  if (sub) sub.textContent = detail.playing ? '可以随时暂停，再开始跟读' : '听清停顿、重音和语气';
  const playButton = document.querySelector('[data-action="toggle-play"]');
  if (playButton) {
    playButton.innerHTML = icon(detail.playing ? 'pause' : 'play', 24);
    playButton.setAttribute('aria-label', detail.playing ? '暂停' : '播放');
  }
  const bar = document.querySelector('#player-progress > span');
  if (bar) {
    const value = detail.playing && detail.currentBlock >= 0
      ? (detail.currentBlock + 1) / detail.passage.blocks.length
      : 0;
    bar.style.width = percent(value);
  }
  document.querySelectorAll('.block').forEach((element, index) => {
    element.classList.toggle('active', detail.playing && detail.currentBlock === index);
  });
}

function toggleDetailPlay() {
  const detail = passageDetail;
  if (!detail) return;
  if (detail.playing) {
    detail.token += 1;
    tts.stop();
    detail.playing = false;
    detail.currentBlock = -1;
    updateDetailPlayer();
    return;
  }
  const token = ++detail.token;
  detail.playing = true;
  detail.currentBlock = 0;
  updateDetailPlayer();
  tts.setRate(clamp(store.settings.speechRate * 2 * detail.speed, 0.5, 1.5));
  const blocks = detail.passage.blocks.map((block) => block.text);
  tts.playSequence(blocks, {
    onStart: (index) => {
      if (passageDetail !== detail || token !== detail.token) return;
      detail.currentBlock = index;
      updateDetailPlayer();
      document.getElementById(`block-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    onComplete: () => {
      if (passageDetail !== detail || token !== detail.token) return;
      detail.playing = false;
      detail.currentBlock = -1;
      updateDetailPlayer();
    },
    isCancelled: () => passageDetail !== detail || token !== detail.token,
  }).then((completed) => {
    if (!completed && passageDetail === detail && token === detail.token) {
      detail.playing = false;
      detail.currentBlock = -1;
      updateDetailPlayer();
      toast('语音播放失败，请检查系统语音设置。');
    }
  });
}

function toggleDetailSpeed() {
  const detail = passageDetail;
  if (!detail) return;
  detail.speed = detail.speed === 1 ? 0.8 : 1;
  const button = document.querySelector('[data-action="toggle-speed"]');
  if (button) button.textContent = `${detail.speed}x`;
  tts.setRate(clamp(store.settings.speechRate * 2 * detail.speed, 0.5, 1.5));
}

function toggleDetailTranslation() {
  const detail = passageDetail;
  if (!detail) return;
  detail.showTranslation = !detail.showTranslation;
  document.getElementById('detail-scroll')?.classList.toggle('hide-translations', !detail.showTranslation);
  const button = document.querySelector('[data-action="toggle-detail-translation"]');
  if (button) {
    button.classList.toggle('active', detail.showTranslation);
    button.setAttribute('aria-pressed', String(detail.showTranslation));
    button.setAttribute('aria-label', detail.showTranslation ? '隐藏译文' : '显示译文');
  }
}

/* Word session */

function startWordSession(category) {
  recordTimer();
  startTimer();
  const queue = buildWordQueue(category, store.words);
  wordSession = {
    category,
    queue,
    retry: [],
    index: 0,
    retryPass: false,
    answered: false,
    correct: false,
    selected: null,
    options: buildMeaningOptions(queue[0], category),
    firstPassCorrect: 0,
    firstPassWrong: 0,
    retryCorrect: 0,
    retryWrong: 0,
    advanceToken: 0,
    finished: false,
  };
  renderWordSession();
  if (store.settings.autoPlayWord) speakCurrentWord(false);
}

function renderWordSessionRoute(id) {
  const category = CATEGORY_BY_ID.get(id);
  if (!category) {
    replaceHash('#/words');
    return;
  }
  if (!wordSession || wordSession.category.id !== id) {
    startWordSession(category);
  } else {
    renderWordSession();
  }
}

function wordCardHtml() {
  const session = wordSession;
  if (!session) return '';
  const word = session.queue[session.index];
  const options = session.options
    .map((meaning, index) => {
      const isCorrect = meaning === word.meaningZh;
      const isSelected = session.selected === meaning;
      const state = session.answered
        ? isCorrect
          ? 'correct'
          : isSelected
            ? 'wrong'
            : 'dim'
        : '';
      const mark = isCorrect
        ? `<span class="mark">${icon('check', 18)}</span>`
        : isSelected
          ? `<span class="mark">${icon('close', 18)}</span>`
          : '';
      return `<button class="option ${state}" data-action="select-option" data-meaning="${esc(meaning)}"${session.answered ? ' disabled' : ''}><span class="letter">${String.fromCharCode(65 + index)}</span><span class="text">${esc(meaning)}</span>${mark}</button>`;
    })
    .join('');

  return `<div class="word-card">
    <div class="prompt">选择正确的中文释义</div>
    <div class="word-term">${esc(word.term)}</div>
    <div class="word-meta"><span class="word-phonetic">${esc(word.partOfSpeech)}&nbsp;&nbsp;${esc(word.phonetic)}</span><button class="icon-btn" data-action="speak-word" aria-label="播放发音">${icon('volume', 22)}</button></div>
    <div class="hairline"></div>
    ${options}
    ${session.answered ? '' : `<button class="unknown-btn" data-action="unknown">${icon('eye', 18)}不认识，直接看答案</button>`}
    ${session.answered ? `<div class="feedback" id="word-feedback"><div class="feedback-head ${session.correct ? 'ok' : 'bad'}">${icon(session.correct ? 'check-circle' : 'info', 18)}<span>${session.correct ? '回答正确' : `正确答案：${esc(word.meaningZh)}`}</span></div><div class="feedback-example">${esc(word.example)}</div><div class="feedback-zh">${esc(word.exampleZh)}</div>${word.note ? `<div class="feedback-note">提示 · ${esc(word.note)}</div>` : ''}</div>` : ''}
  </div>`;
}

function renderWordSession() {
  const session = wordSession;
  if (!session) return;
  if (session.finished) {
    renderWordSummary();
    return;
  }
  const progressValue = (session.index + 1) / session.queue.length;
  const nextLabel = session.index < session.queue.length - 1
    ? '继续'
    : session.retry.length && !session.retryPass
      ? '进入巩固轮'
      : session.retryPass
        ? '完成巩固'
        : '查看本组小结';

  setView(
    screen(`${topbar({
      title: session.category.nameZh,
      leading: `<button class="icon-btn" data-action="exit-word" aria-label="退出">${icon('close')}</button>`,
      meta: `<span class="topbar-meta">${session.index + 1} / ${session.queue.length}</span>`,
    })}
    <div class="screen-scroll with-topbar" id="word-scroll">
      <div class="session-meta"><span>${session.retryPass ? '巩固轮' : '同类词连续刷'}</span><span class="en">${esc(session.category.nameEn)}</span></div>
      <div class="session-progress">${progress(progressValue, { thin: true })}</div>
      ${wordCardHtml()}
    </div>
    ${session.answered ? `<div class="bottom-bar"><div class="bottom-bar-inner"><button class="primary-btn" data-action="next-word">${nextLabel}</button></div></div>` : ''}`),
  );
}

function speakCurrentWord(notify) {
  const session = wordSession;
  if (!session || session.finished) return;
  const word = session.queue[session.index];
  tts.setRate(clamp(store.settings.speechRate * 2, 0.5, 1.5));
  tts.speak(word.term).then((ok) => {
    if (!ok && notify) toast('语音播放失败，请检查系统语音设置。');
  });
}

function selectWordOption(meaning) {
  const session = wordSession;
  if (!session || session.answered || session.finished) return;
  const word = session.queue[session.index];
  const correct = meaning === word.meaningZh;
  session.answered = true;
  session.correct = correct;
  session.selected = meaning;
  store.recordWordAnswer(word, correct);

  if (correct) {
    if (session.retryPass) session.retryCorrect += 1;
    else session.firstPassCorrect += 1;
    const token = ++session.advanceToken;
    setTimeout(() => {
      if (wordSession !== session || session.advanceToken !== token || !session.answered || !session.correct) return;
      nextWord();
    }, 900);
  } else {
    if (session.retryPass) {
      session.retryWrong += 1;
    } else {
      session.firstPassWrong += 1;
      if (!session.retry.some((item) => item.id === word.id)) session.retry.push(word);
    }
  }

  renderWordSession();
  if (!correct) {
    requestAnimationFrame(() => {
      document.getElementById('word-feedback')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
}

function revealUnknown() {
  const session = wordSession;
  if (!session || session.answered || session.finished) return;
  const word = session.queue[session.index];
  session.answered = true;
  session.correct = false;
  session.selected = null;
  store.recordWordAnswer(word, false);
  if (session.retryPass) {
    session.retryWrong += 1;
  } else {
    session.firstPassWrong += 1;
    if (!session.retry.some((item) => item.id === word.id)) session.retry.push(word);
  }
  renderWordSession();
  requestAnimationFrame(() => {
    document.getElementById('word-feedback')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

function resetWordCard() {
  const session = wordSession;
  if (!session) return;
  session.answered = false;
  session.correct = false;
  session.selected = null;
  session.options = buildMeaningOptions(session.queue[session.index], session.category);
}

function nextWord() {
  const session = wordSession;
  if (!session || session.finished) return;
  session.advanceToken += 1;

  if (session.index < session.queue.length - 1) {
    session.index += 1;
    resetWordCard();
    renderWordSession();
    if (store.settings.autoPlayWord) speakCurrentWord(false);
    return;
  }

  if (session.retry.length && !session.retryPass) {
    session.retryPass = true;
    session.queue = [...session.retry];
    session.retry = [];
    session.index = 0;
    resetWordCard();
    toast('再巩固一遍，加深记忆。');
    renderWordSession();
    if (store.settings.autoPlayWord) speakCurrentWord(false);
    return;
  }

  finishWordSession();
}

function finishWordSession() {
  const session = wordSession;
  if (!session) return;
  recordTimer();
  tts.stop();
  session.finished = true;
  renderWordSummary();
}

function renderWordSummary() {
  const session = wordSession;
  if (!session) return;
  const category = session.category;
  const mastery = store.categoryMasteryFor(category);
  const next = store.nextCategory;
  const hasNext = Boolean(next && next.id !== category.id);
  const retryTotal = session.retryCorrect + session.retryWrong;
  const allMastered = CATEGORIES.every((item) => store.categoryKnownFor(item) >= item.words.length);

  setView(
    screen(`<div class="screen-scroll no-topbar summary">
      <div class="summary-check">${icon('check', 30)}</div>
      <h1 class="summary-title">本组完成</h1>
      <div class="summary-sub">${esc(category.nameZh)} · ${esc(category.nameEn)}</div>
      <div class="summary-stats">
        <div class="summary-stat"><div class="summary-value">${session.firstPassCorrect}</div><div class="summary-label">一次答对</div></div>
        <div class="summary-stat"><div class="summary-value">${session.firstPassWrong}</div><div class="summary-label">需巩固</div></div>
        <div class="summary-stat"><div class="summary-value">${Math.round(mastery * 100)}%</div><div class="summary-label">本组掌握</div></div>
      </div>
      ${retryTotal > 0 ? `<div class="summary-retry">巩固轮：答对 ${session.retryCorrect} / ${retryTotal}</div>` : ''}
      <div class="summary-actions">
        ${hasNext ? `<button class="primary-btn" data-action="next-category">下一组 · ${esc(next.nameZh)}</button>` : `<button class="primary-btn" data-action="again-word">再刷一遍本组</button>`}
        ${hasNext ? `<button class="outline-btn" data-action="again-word">再刷一遍本组</button>` : `<a class="outline-btn" href="#/words">返回词库</a>`}
        ${hasNext ? '<a class="text-btn" href="#/words" style="justify-content:center">返回词库</a>' : ''}
      </div>
      ${!hasNext ? `<div class="summary-note">${allMastered ? '全部词库已刷完。可以继续复习，或去跟读几段短文。' : '本组还有词需要巩固，可以再刷一遍。'}</div>` : ''}
    </div>`),
  );
}

function exitWordSession() {
  const session = wordSession;
  if (!session) return;
  if (session.finished) {
    go('#/words');
    return;
  }
  const answered = session.firstPassCorrect + session.firstPassWrong + session.retryCorrect + session.retryWrong;
  if (answered === 0) {
    recordTimer();
    go('#/words');
    return;
  }
  showDialog({
    title: '退出本次刷词？',
    body: '已经答过的词会保留进度，下次继续。',
    confirmLabel: '退出',
    cancelLabel: '继续刷',
  }).then((leave) => {
    if (leave) {
      recordTimer();
      go('#/words');
    }
  });
}

/* Shadowing */

function startShadow(passage) {
  recordTimer();
  startTimer();
  shadowSession = {
    passage,
    index: 0,
    showTranslation: store.settings.showTranslation,
    speechReady: Asr.supported,
    speechChecked: true,
    listening: false,
    finishing: false,
    transcript: '',
    error: null,
    result: null,
    doneWithoutScore: false,
    results: new Map(),
    unscored: new Set(),
    token: 0,
    finished: false,
    summary: null,
  };
  renderShadow();
}

function renderShadowRoute(id) {
  const passage = PASSAGE_BY_ID.get(id);
  if (!passage) {
    replaceHash('#/passages');
    return;
  }
  if (!shadowSession || shadowSession.passage.id !== id) {
    startShadow(passage);
  } else {
    renderShadow();
  }
}

function shadowStageHtml() {
  const session = shadowSession;
  if (!session) return '';
  if (session.result) {
    return resultViewHtml(session.result, session.index === session.passage.blocks.length - 1);
  }
  if (session.doneWithoutScore) {
    return unscoredViewHtml(session.index === session.passage.blocks.length - 1);
  }
  return listeningViewHtml();
}

function listeningViewHtml() {
  const session = shadowSession;
  if (!session) return '';
  const unavailable = session.speechChecked && !session.speechReady;
  const transcript = session.transcript.trim();
  return `<div>
    ${unavailable ? `<div class="speech-unavailable">${icon('info', 18)}<span>当前设备不支持实时识别。你仍可听原音跟读。</span></div><div style="height:22px"></div>` : ''}
    <div class="mic-area">
      <div class="mic-wrap${session.listening ? ' listening' : ''}">
        <span class="mic-pulse"></span><span class="mic-pulse delay"></span>
        <button class="mic-btn${session.listening ? ' listening' : ''}${unavailable ? ' fallback' : ''}" data-action="mic" aria-label="${session.listening ? '结束跟读' : unavailable ? '完成本段' : '开始跟读'}">${icon(unavailable ? 'check' : session.listening ? 'stop' : 'mic', 32)}</button>
      </div>
      <div class="mic-hint">${session.listening ? '正在聆听…' : unavailable ? '跟读完成后，点击上方按钮完成本段' : '点击开始跟读'}</div>
    </div>
    <div class="transcript" id="transcript-card"${transcript ? '' : ' hidden'}>
      <div class="transcript-label" id="transcript-label">${session.listening ? '识别中' : '识别结果'}</div>
      <div class="transcript-text" id="transcript-text">${esc(transcript)}</div>
    </div>
    ${session.error ? `<div class="shadow-error">${esc(session.error)}</div>` : ''}
    ${unavailable ? '' : '<div style="text-align:center"><button class="text-btn shadow-fallback" data-action="fallback-block">先跳过评分，完成本段</button></div>'}
  </div>`;
}

function tokenChip(token) {
  const title = token.status === 'wrong'
    ? `识别为：${token.spoken ?? ''}`
    : token.status === 'missing'
      ? '漏读'
      : '匹配';
  return `<span class="token ${token.status}" title="${esc(title)}">${esc(token.target)}</span>`;
}

function resultViewHtml(result, isLast) {
  const wrong = result.tokens.filter((token) => token.status === 'wrong');
  const missing = result.tokens.filter((token) => token.status === 'missing');
  const label = result.score >= 90
    ? '非常接近原声'
    : result.score >= 75
      ? '不错，再顺一遍'
      : result.score >= 50
        ? '继续练习'
        : '先听一遍，再试一次';
  return `<div>
    <div class="result-head">
      ${scoreRing(result.score, 96)}
      <div class="result-copy">
        <div class="result-label">${label}</div>
        <div class="result-match">${result.matchedCount} / ${result.targetCount} 个词匹配</div>
        <div class="result-actions"><button class="outline-btn" data-action="retry-block">重读</button><button class="primary-btn" data-action="next-block">${isLast ? '完成' : '下一段'}</button></div>
      </div>
    </div>
    <div class="tokens">${result.tokens.map(tokenChip).join('')}</div>
    ${wrong.length ? `<div class="result-detail">识别为：${wrong.map((token) => `${esc(token.target)} → ${esc(token.spoken ?? '')}`).join('，')}</div>` : ''}
    ${missing.length ? `<div class="result-detail muted">漏读：${missing.map((token) => esc(token.target)).join('，')}</div>` : ''}
    ${result.extraTokens.length ? `<div class="result-detail muted">多读：${result.extraTokens.map((token) => esc(token)).join('，')}</div>` : ''}
  </div>`;
}

function unscoredViewHtml(isLast) {
  return `<div class="unscored-card">${icon('check-circle', 28)}<div class="unscored-title">本段已完成</div><div class="unscored-body">这一段没有评分，可以继续下一段。</div><button class="primary-btn" data-action="next-block">${isLast ? '完成跟读' : '下一段'}</button></div>`;
}

function renderShadow() {
  const session = shadowSession;
  if (!session) return;
  if (session.finished) {
    renderShadowSummary();
    return;
  }
  const passage = session.passage;
  const block = passage.blocks[session.index];
  const progressValue = (session.index + 1) / passage.blocks.length;

  setView(
    screen(`${topbar({
      title: '跟读',
      back: `#/passages/${passage.id}`,
      actions: `<button class="icon-btn${session.showTranslation ? ' active' : ''}" data-action="toggle-shadow-translation" aria-label="${session.showTranslation ? '隐藏译文' : '显示译文'}" aria-pressed="${session.showTranslation}">${icon('translate')}</button>`,
    })}
    <div class="screen-scroll with-topbar${session.showTranslation ? '' : ' hide-translations'}" id="shadow-scroll">
      <div class="shadow-meta"><span>第 ${session.index + 1} / ${passage.blocks.length} 段</span><span class="title">${esc(passage.title)}</span></div>
      <div class="shadow-progress">${progress(progressValue, { thin: true })}</div>
      <div class="shadow-block">${esc(block.text)}</div>
      <div class="shadow-zh">${esc(block.translationZh)}</div>
      <button class="listen-btn" data-action="play-block">${icon('volume', 18)}听原音</button>
      <div id="shadow-stage">${shadowStageHtml()}</div>
      ${session.speechReady ? '<div class="shadow-note">评分只比较识别到的文字，不评价音色和口音。</div>' : ''}
    </div>
    ${session.listening ? '<div class="bottom-bar"><div class="bottom-bar-inner"><button class="primary-btn" data-action="stop-listening">结束并评分</button></div></div>' : ''}`),
  );
}

function renderShadowStage() {
  const session = shadowSession;
  if (!session) return;
  const stage = document.getElementById('shadow-stage');
  if (!stage) return;
  stage.innerHTML = shadowStageHtml();
  animateRings();
  if (session.result || session.doneWithoutScore) {
    requestAnimationFrame(() => {
      stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  } else if (session.error) {
    requestAnimationFrame(() => {
      document.querySelector('.shadow-error')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
}

function updateTranscript() {
  const session = shadowSession;
  if (!session) return;
  const card = document.getElementById('transcript-card');
  const text = document.getElementById('transcript-text');
  const label = document.getElementById('transcript-label');
  if (!card || !text || !label) return;
  const value = session.transcript.trim();
  card.hidden = !value;
  text.textContent = value;
  label.textContent = session.listening ? '识别中' : '识别结果';
}

function startListening() {
  const session = shadowSession;
  if (!session || session.finished) return;
  if (session.listening) {
    stopListening();
    return;
  }
  if (!session.speechReady) {
    fallbackBlock();
    return;
  }

  session.result = null;
  session.doneWithoutScore = false;
  session.results.delete(session.index);
  session.unscored.delete(session.index);
  session.transcript = '';
  session.error = null;
  session.listening = true;
  session.finishing = false;
  const token = ++session.token;
  renderShadowStage();

  const started = asr.start({
    onResult: (text, isFinal) => {
      if (shadowSession !== session || token !== session.token) return;
      session.transcript = text;
      updateTranscript();
      if (isFinal) finishRecognition();
    },
    onError: (code) => {
      if (shadowSession !== session || token !== session.token) return;
      session.listening = false;
      session.error = asrErrorLabel(code);
      renderShadowStage();
    },
    onEnd: () => {
      if (shadowSession !== session || token !== session.token) return;
      if (!session.listening || session.result) return;
      session.listening = false;
      if (session.transcript.trim()) {
        finishRecognition();
      } else {
        session.error = '没有听清，再试一次。';
        renderShadowStage();
      }
    },
  });

  if (!started && shadowSession === session && token === session.token) {
    session.listening = false;
    session.error = '无法开始语音识别，请检查麦克风权限。';
    renderShadowStage();
  }
}

function stopListening() {
  const session = shadowSession;
  if (!session || !session.listening) return;
  session.listening = false;
  asr.stop();
  renderShadowStage();
  const token = session.token;
  setTimeout(() => {
    if (shadowSession !== session || session.token !== token) return;
    if (session.result) return;
    if (session.transcript.trim()) {
      finishRecognition();
    } else {
      session.error = '没有听清，再试一次。';
      renderShadowStage();
    }
  }, 350);
}

function finishRecognition() {
  const session = shadowSession;
  if (!session || session.finishing) return;
  session.finishing = true;
  const transcript = session.transcript.trim();
  if (!transcript) {
    session.listening = false;
    session.error = '没有听清，再试一次。';
    session.finishing = false;
    renderShadowStage();
    return;
  }
  const result = score(session.passage.blocks[session.index].text, transcript);
  session.result = result;
  session.results.set(session.index, result);
  session.unscored.delete(session.index);
  session.listening = false;
  session.error = null;
  session.finishing = false;
  asr.stop();
  renderShadowStage();
}

function fallbackBlock() {
  const session = shadowSession;
  if (!session) return;
  session.token += 1;
  asr.cancel();
  tts.stop();
  session.result = null;
  session.doneWithoutScore = true;
  session.results.delete(session.index);
  session.unscored.add(session.index);
  session.transcript = '';
  session.error = null;
  session.listening = false;
  session.finishing = false;
  renderShadowStage();
}

function retryBlock() {
  const session = shadowSession;
  if (!session) return;
  session.token += 1;
  asr.cancel();
  tts.stop();
  session.result = null;
  session.doneWithoutScore = false;
  session.results.delete(session.index);
  session.unscored.delete(session.index);
  session.transcript = '';
  session.error = null;
  session.listening = false;
  session.finishing = false;
  renderShadowStage();
}

function playCurrentBlock() {
  const session = shadowSession;
  if (!session) return;
  const block = session.passage.blocks[session.index];
  tts.setRate(clamp(store.settings.speechRate * 2, 0.5, 1.5));
  tts.speak(block.text).then((ok) => {
    if (!ok) toast('语音播放失败，请检查系统语音设置。');
  });
}

function toggleShadowTranslation() {
  const session = shadowSession;
  if (!session) return;
  session.showTranslation = !session.showTranslation;
  document.getElementById('shadow-scroll')?.classList.toggle('hide-translations', !session.showTranslation);
  const button = document.querySelector('[data-action="toggle-shadow-translation"]');
  if (button) {
    button.classList.toggle('active', session.showTranslation);
    button.setAttribute('aria-pressed', String(session.showTranslation));
    button.setAttribute('aria-label', session.showTranslation ? '隐藏译文' : '显示译文');
  }
}

function nextBlock() {
  const session = shadowSession;
  if (!session) return;
  if (session.index >= session.passage.blocks.length - 1) {
    completeShadow();
    return;
  }
  session.token += 1;
  asr.cancel();
  tts.stop();
  session.index += 1;
  session.result = null;
  session.doneWithoutScore = false;
  session.transcript = '';
  session.error = null;
  session.listening = false;
  session.finishing = false;
  renderShadow();
}

function completeShadow() {
  const session = shadowSession;
  if (!session) return;
  recordTimer();
  session.token += 1;
  asr.cancel();
  tts.stop();
  const scores = [...session.results.values()].map((result) => result.score);
  const average = scores.length
    ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length)
    : 0;
  store.recordPassageResult(session.passage, average);
  session.finished = true;
  session.summary = {
    average,
    blockScores: new Map([...session.results.entries()].map(([index, result]) => [index, result.score])),
    totalBlocks: session.passage.blocks.length,
    unscored: session.unscored.size,
  };
  renderShadowSummary();
}

function renderShadowSummary() {
  const session = shadowSession;
  if (!session || !session.summary) return;
  const passage = session.passage;
  const summary = session.summary;
  const best = store.passageProgressFor(passage.id).bestScore;
  const scored = summary.blockScores.size;
  const rows = Array.from({ length: summary.totalBlocks }, (_, index) => `<div class="passage-row" style="padding:12px 0"><span class="passage-copy"><span class="body-sm muted">第 ${index + 1} 段</span></span><span class="passage-score">${summary.blockScores.has(index) ? `${summary.blockScores.get(index)} 分` : '未评分'}</span></div>${index < summary.totalBlocks - 1 ? '<div class="hairline"></div>' : ''}`).join('');

  setView(
    screen(`<div class="screen-scroll no-topbar summary">
      <div class="summary-check">${icon('check', 30)}</div>
      <h1 class="summary-title">跟读完成</h1>
      <div class="summary-sub serif" style="font-weight:600">${esc(passage.title)}</div>
      <div class="summary-sub">${esc(passage.author)} · ${esc(passage.titleZh)}</div>
      ${scored > 0
        ? `<div class="result-head" style="margin-top:32px">${scoreRing(summary.average, 112)}<div class="result-copy"><div class="result-label">本次平均分</div><div class="result-match">最佳 ${best} 分</div><div class="result-match">已评分 ${scored} / ${summary.totalBlocks} 段</div></div></div>`
        : `<div class="unscored-card" style="margin-top:32px">${icon('check-circle', 28)}<div class="unscored-title">已完成跟读，未评分</div><div class="unscored-body">当前设备没有完成实时识别，但你已经完成了听读练习。</div></div>`}
      <div style="margin-top:30px;padding-top:18px;border-top:1px solid var(--line)">${sectionLabel('分段得分')}${rows}</div>
      ${summary.unscored > 0 ? `<div class="summary-note">有 ${summary.unscored} 段未评分。可以再读一遍，补齐评分。</div>` : ''}
      <div class="summary-actions"><button class="primary-btn" data-action="again-shadow">再读一遍</button><a class="outline-btn" href="#/passages/${passage.id}">返回短文</a></div>
    </div>`),
  );
}

/* Profile */

function renderProfile(preserveScroll = false) {
  const scroller = document.querySelector('.screen-scroll');
  const scrollTop = preserveScroll && scroller ? scroller.scrollTop : 0;
  const settings = store.settings;
  const weeklyMinutes = Math.floor(store.weeklyStudySeconds / 60);

  setView(
    screen(`<div class="screen-scroll no-topbar">
      <h1 class="page-title">我的</h1>
      <p class="page-sub">学习记录只保存在这台设备上。</p>
      <div class="profile-stats">
        <div class="stat-row">
          <div class="stat-cell"><div class="stat-value">${store.streak}</div><div class="stat-label">连续学习 · 天</div></div>
          <div class="stat-cell"><div class="stat-value">${store.totalKnownWords}</div><div class="stat-label">已掌握 · 词</div></div>
        </div>
        <div class="stat-row">
          <div class="stat-cell"><div class="stat-value">${store.completedPassages}</div><div class="stat-label">完成跟读 · 篇</div></div>
          <div class="stat-cell"><div class="stat-value">${weeklyMinutes}</div><div class="stat-label">本周学习 · 分钟</div></div>
        </div>
      </div>
      <div class="section">
        ${sectionLabel('本周', `${store.weeklyWords} 词 · ${weeklyMinutes} 分钟`)}
        ${weekChart(store.recentDays)}
      </div>
      <div class="settings">
        ${sectionLabel('设置')}
        <div class="setting-title">每日词数目标</div>
        <div class="chips" style="margin-top:10px">${[10, 20, 30].map((goal) => `<button class="chip" data-action="set-goal" data-goal="${goal}" aria-pressed="${settings.dailyWordGoal === goal}">${goal} 词</button>`).join('')}</div>
        <div class="setting-row"><div class="setting-copy"><div class="setting-title">自动播放单词发音</div><div class="setting-sub">进入下一题时自动读一遍</div></div><button class="switch" role="switch" aria-checked="${settings.autoPlayWord}" aria-label="自动播放单词发音" data-action="toggle-autoplay"></button></div>
        <div class="hairline"></div>
        <div class="setting-row" style="display:block">
          <div style="display:flex;align-items:center;justify-content:space-between"><div class="setting-title">语速</div><div class="label muted" id="rate-value">${Math.round(settings.speechRate * 100)}%</div></div>
          <div class="slider-row"><span class="muted">慢</span><input id="rate-slider" type="range" min="0.3" max="0.6" step="0.05" value="${settings.speechRate}" aria-label="语速"><span class="muted">快</span></div>
        </div>
        <div class="hairline"></div>
        <div class="setting-row" style="display:block"><div class="setting-title">主题</div><div class="segmented" role="group" aria-label="主题">${[['system', '系统'], ['light', '浅色'], ['dark', '深色']].map(([mode, label]) => `<button data-action="set-theme" data-theme="${mode}" aria-pressed="${settings.themeMode === mode}">${label}</button>`).join('')}</div></div>
        <div class="setting-row"><div class="setting-copy"><div class="setting-title">显示短文译文</div><div class="setting-sub">跟读时默认显示中文意译</div></div><button class="switch" role="switch" aria-checked="${settings.showTranslation}" aria-label="显示短文译文" data-action="toggle-show-translation"></button></div>
        <div class="hairline"></div>
        <button class="danger-row" data-action="reset-progress"><span>重置学习进度</span>${icon('chevron-right', 18)}</button>
      </div>
      <div class="about">
        ${sectionLabel('关于')}
        <div class="about-title">LingoFlow 语流 · v1.0.0</div>
        <p class="about-text">短文均选自公版作品，中文为意译。语音由系统 TTS 合成，识别由系统语音服务完成。学习记录仅保存在本机，不上传。</p>
        <p class="about-text">语音识别可能将音频交给系统或设备厂商处理；本应用不保存录音。</p>
      </div>
    </div>`),
    { nav: true, active: 'profile' },
  );

  if (preserveScroll) {
    requestAnimationFrame(() => {
      const next = document.querySelector('.screen-scroll');
      if (next) next.scrollTop = scrollTop;
    });
  }
}

function updateGoalChips() {
  document.querySelectorAll('[data-action="set-goal"]').forEach((button) => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.goal) === store.settings.dailyWordGoal));
  });
}

function updateThemeButtons() {
  document.querySelectorAll('[data-action="set-theme"]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.theme === store.settings.themeMode));
  });
}

function confirmReset() {
  showDialog({
    title: '重置学习进度？',
    body: '所有单词掌握度、跟读记录和连续天数都会被清除，设置会保留。',
    confirmLabel: '重置',
    cancelLabel: '取消',
    danger: true,
  }).then((reset) => {
    if (!reset) return;
    store.resetProgress();
    toast('学习进度已重置。');
    renderProfile(true);
  });
}

/* Routing and events */

function renderRoute() {
  switch (route.name) {
    case 'today':
      renderToday();
      break;
    case 'words':
      renderWords();
      break;
    case 'word-session':
      renderWordSessionRoute(route.id);
      break;
    case 'passages':
      renderPassages();
      break;
    case 'passage':
      renderPassageRoute(route.id);
      break;
    case 'shadow':
      renderShadowRoute(route.id);
      break;
    case 'profile':
      renderProfile();
      break;
    default:
      renderToday();
  }
}

function onAction(action, element) {
  switch (action) {
    case 'speak-word':
      speakCurrentWord(true);
      break;
    case 'select-option':
      selectWordOption(element.dataset.meaning);
      break;
    case 'unknown':
      revealUnknown();
      break;
    case 'next-word':
      nextWord();
      break;
    case 'exit-word':
      exitWordSession();
      break;
    case 'again-word':
      if (wordSession) startWordSession(wordSession.category);
      break;
    case 'next-category': {
      const next = store.nextCategory;
      if (next) go(`#/words/${next.id}`);
      break;
    }
    case 'toggle-play':
      toggleDetailPlay();
      break;
    case 'toggle-speed':
      toggleDetailSpeed();
      break;
    case 'toggle-detail-translation':
      toggleDetailTranslation();
      break;
    case 'toggle-shadow-translation':
      toggleShadowTranslation();
      break;
    case 'play-block':
      playCurrentBlock();
      break;
    case 'mic':
      startListening();
      break;
    case 'stop-listening':
      stopListening();
      break;
    case 'fallback-block':
      fallbackBlock();
      break;
    case 'retry-block':
      retryBlock();
      break;
    case 'next-block':
      nextBlock();
      break;
    case 'again-shadow':
      if (shadowSession) startShadow(shadowSession.passage);
      break;
    case 'filter-passage':
      passageFilter = element.dataset.filter || '全部';
      renderPassages(true);
      break;
    case 'set-goal':
      store.setDailyWordGoal(Number(element.dataset.goal));
      updateGoalChips();
      break;
    case 'toggle-autoplay':
      store.setAutoPlayWord(!store.settings.autoPlayWord);
      element.setAttribute('aria-checked', String(store.settings.autoPlayWord));
      break;
    case 'toggle-show-translation':
      store.setShowTranslation(!store.settings.showTranslation);
      element.setAttribute('aria-checked', String(store.settings.showTranslation));
      break;
    case 'set-theme':
      store.setThemeMode(element.dataset.theme);
      applyTheme(store.settings);
      updateThemeButtons();
      break;
    case 'reset-progress':
      confirmReset();
      break;
    default:
      break;
  }
}

app.addEventListener('click', (event) => {
  const element = event.target.closest('[data-action]');
  if (!element || !app.contains(element)) return;
  event.preventDefault();
  onAction(element.dataset.action, element);
});

app.addEventListener('input', (event) => {
  if (event.target.id !== 'rate-slider') return;
  const value = Number(event.target.value);
  store.setSpeechRate(value);
  tts.setRate(value * 2);
  const label = document.getElementById('rate-value');
  if (label) label.textContent = `${Math.round(value * 100)}%`;
});

window.addEventListener('hashchange', () => {
  teardown();
  route = parseRoute();
  renderRoute();
});

window.addEventListener('pagehide', () => {
  recordTimer();
});

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
darkQuery?.addEventListener?.('change', () => {
  if (store.settings.themeMode === 'system') applyTheme(store.settings);
});

applyTheme(store.settings);
if (!location.hash) history.replaceState(null, '', '#/today');
route = parseRoute();
renderRoute();

const canRegisterWorker = 'serviceWorker' in navigator
  && (location.protocol === 'https:'
    || location.hostname === 'localhost'
    || location.hostname === '127.0.0.1');
if (canRegisterWorker) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
