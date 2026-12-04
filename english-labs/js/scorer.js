const CONTRACTIONS = new Map(Object.entries({
  "i'm": 'i am',
  "i've": 'i have',
  "i'll": 'i will',
  "i'd": 'i would',
  "you're": 'you are',
  "you've": 'you have',
  "you'll": 'you will',
  "you'd": 'you would',
  "he's": 'he is',
  "he'll": 'he will',
  "he'd": 'he would',
  "she's": 'she is',
  "she'll": 'she will',
  "she'd": 'she would',
  "it's": 'it is',
  "it'll": 'it will',
  "it'd": 'it would',
  "we're": 'we are',
  "we've": 'we have',
  "we'll": 'we will',
  "we'd": 'we would',
  "they're": 'they are',
  "they've": 'they have',
  "they'll": 'they will',
  "they'd": 'they would',
  "that's": 'that is',
  "that'll": 'that will',
  "that'd": 'that would',
  "there's": 'there is',
  "there'll": 'there will',
  "there'd": 'there would',
  "what's": 'what is',
  "what'll": 'what will',
  "what'd": 'what would',
  "who's": 'who is',
  "who'll": 'who will',
  "who'd": 'who would',
  "where's": 'where is',
  "where'd": 'where did',
  "when's": 'when is',
  "when'd": 'when did',
  "why's": 'why is',
  "how's": 'how is',
  "here's": 'here is',
  "let's": 'let us',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "can't": 'can not',
  cannot: 'can not',
  "couldn't": 'could not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "mustn't": 'must not',
  "needn't": 'need not',
  gonna: 'going to',
  wanna: 'want to',
  gotta: 'got to',
  kinda: 'kind of',
}));

export function normalize(text) {
  const value = String(text ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ');
  const rawTokens = value.split(/\s+/).filter(Boolean);
  const expanded = [];
  for (const raw of rawTokens) {
    const token = raw.replace(/^'+|'+$/g, '');
    if (!token) continue;
    const contraction = CONTRACTIONS.get(token);
    if (contraction) {
      expanded.push(...contraction.split(' '));
    } else {
      expanded.push(token.replace(/'/g, ''));
    }
  }
  return expanded.join(' ');
}

export function tokenize(text) {
  const normalized = normalize(text);
  return normalized ? normalized.split(' ') : [];
}

/**
 * Full Levenshtein alignment used for the final score.
 * Returns per-token feedback plus extra spoken tokens.
 */
export function score(target, spoken) {
  const targetTokens = tokenize(target);
  const spokenTokens = tokenize(spoken);

  if (!targetTokens.length) {
    return {
      target,
      spoken,
      score: 0,
      tokens: [],
      extraTokens: spokenTokens,
      matchedCount: 0,
      targetCount: 0,
    };
  }

  const n = targetTokens.length;
  const m = spokenTokens.length;
  const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 1; i <= n; i += 1) dp[i][0] = i;
  for (let j = 1; j <= m; j += 1) dp[0][j] = j;

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const cost = targetTokens[i - 1] === spokenTokens[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }

  let i = n;
  let j = m;
  const reversedTokens = [];
  const reversedExtra = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = targetTokens[i - 1] === spokenTokens[j - 1];
      const diagonal = dp[i - 1][j - 1] + (same ? 0 : 1);
      if (dp[i][j] === diagonal) {
        reversedTokens.push({
          target: targetTokens[i - 1],
          spoken: spokenTokens[j - 1],
          status: same ? 'correct' : 'wrong',
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      reversedTokens.push({
        target: targetTokens[i - 1],
        status: 'missing',
      });
      i -= 1;
      continue;
    }
    reversedExtra.push(spokenTokens[j - 1]);
    j -= 1;
  }

  const tokens = reversedTokens.reverse();
  const extraTokens = reversedExtra.reverse();
  const matchedCount = tokens.filter((token) => token.status === 'correct').length;
  const scoreValue = Math.round((matchedCount / n) * 100);

  return {
    target,
    spoken,
    score: scoreValue,
    tokens,
    extraTokens,
    matchedCount,
    targetCount: n,
  };
}

/** Greedy prefix match used only for live highlighting while speaking. */
export function liveMatchedIndices(targetTokens, spoken) {
  const spokenTokens = tokenize(spoken);
  const matched = new Set();
  let targetIndex = 0;
  for (const token of spokenTokens) {
    for (let index = targetIndex; index < targetTokens.length; index += 1) {
      if (targetTokens[index] === token) {
        matched.add(index);
        targetIndex = index + 1;
        break;
      }
    }
  }
  return matched;
}

export function aggregateScore(results) {
  const targetCount = results.reduce((sum, result) => sum + result.targetCount, 0);
  if (!targetCount) return 0;
  const matched = results.reduce((sum, result) => sum + result.matchedCount, 0);
  return Math.round((matched / targetCount) * 100);
}
