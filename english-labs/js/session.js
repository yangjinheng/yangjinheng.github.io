/**
 * Category-first queue. Words stay in their authored order so a semantic
 * group (months, weekdays, numbers) is always studied together.
 */
export function buildWordQueue(category, progress, { reviewAll = false } = {}) {
  const unmastered = category.words.filter(
    (word) => (progress[word.id]?.status ?? 'fresh') !== 'known',
  );
  if (reviewAll || unmastered.length === 0) return [...category.words];
  return unmastered;
}

function shuffle(list, random = Math.random) {
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [list[index], list[swapIndex]] = [list[swapIndex], list[index]];
  }
  return list;
}

/**
 * Distractors come from the same category whenever possible. This is the
 * core of the "same-category consecutive drill": distinguish March from May,
 * Tuesday from Thursday, three from thirteen.
 */
export function buildMeaningOptions(word, category, { count = 4, random = Math.random } = {}) {
  const candidates = [...new Set(
    category.words
      .filter((candidate) => candidate.id !== word.id && candidate.meaningZh !== word.meaningZh)
      .map((candidate) => candidate.meaningZh),
  )];
  shuffle(candidates, random);
  const options = [word.meaningZh];
  for (const candidate of candidates) {
    if (options.length >= count) break;
    options.push(candidate);
  }
  shuffle(options, random);
  return options;
}

export function categoryKnownCount(category, progress) {
  return category.words.filter((word) => progress[word.id]?.status === 'known').length;
}

export function categoryMastery(category, progress) {
  if (!category.words.length) return 0;
  return categoryKnownCount(category, progress) / category.words.length;
}
