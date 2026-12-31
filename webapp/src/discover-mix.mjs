// SPDX-License-Identifier: GPL-3.0-only

const MAX_CANDIDATES = 40;
const MAX_SOURCES = 8;
const RECENT_COUNT = 12;

// Use the words on the cards themselves. Channel and title matches are soft
// preferences so even a short history from just one creator remains useful.
function describe(video) {
  const channel = video.channelId || video.channel?.trim().toLowerCase();
  const words = video.title.toLowerCase().split(/[\s.,!?|"'…“”():/#_–—-]+/);
  return { video, channel, words: new Set(words.filter(word => word.length >= 3)) };
}

function similar(a, b) {
  if (a.size < 2 || b.size < 2) return false;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared >= 2 && 3 * shared >= a.size + b.size;
}

function repetition(card, others) {
  let channel = false;
  let title = false;
  for (const other of others) {
    if (card.channel && card.channel === other.channel) channel = true;
    if (!title && similar(card.words, other.words)) title = true;
    if (channel && title) break;
  }
  return Number(channel) + Number(title);
}

function takeBest(cards, used, cost) {
  let best;
  let lowest = Infinity;
  for (const card of cards) {
    if (used.has(card.video.id)) continue;
    const score = cost(card);
    if (score < lowest) {
      lowest = score;
      best = card;
    }
  }
  if (best) used.add(best.video.id);
  return best;
}

export function chooseSeeds(history, limit, random = Math.random) {
  const unique = new Map();
  for (const video of history) {
    if (video?.id && video.title && !unique.has(video.id)) unique.set(video.id, describe(video));
  }
  const cards = Array.from(unique.values());
  const count = Math.min(cards.length, Math.floor(limit));
  if (!(count > 0)) return [];
  const recent = cards.splice(0, Math.min(RECENT_COUNT, Math.floor(cards.length / 5), cards.length - count));
  cards.forEach((card, index) => {
    card.position = index;
    card.recent = repetition(card, recent);
  });

  // Sample a point in each slice, oldest first. Reach beyond a slice if
  // staying inside it would repeat the same channel or almost the same title.
  const seeds = [];
  const used = new Set();
  for (let i = count - 1; i >= 0; i--) {
    const target = Math.floor((i + random()) * cards.length / count);
    seeds.push(takeBest(cards, used, card =>
      2 * repetition(card, seeds) + card.recent + Math.abs(card.position - target) / cards.length));
  }
  return seeds.map(card => card.video);
}

export function mixDiscoverRows(groups, history, t, random = Math.random) {
  const used = new Set(history.map(video => video.id));
  for (const group of groups) used.add(group.seed.id);
  const recent = history.slice(0, RECENT_COUNT).filter(video => video.title).map(describe);
  const sources = [];
  const all = [];
  const available = new Set();
  for (const { seed, items } of groups) {
    const source = { seed, cards: [], inMix: 0 };
    const seen = new Set();
    for (const video of items) {
      if (!video?.id || !video.title || used.has(video.id) || seen.has(video.id)) continue;
      seen.add(video.id);
      const card = describe(video);
      card.source = source;
      // Vary close neighbours while retaining YouTube's ordering as a tie-breaker.
      card.rank = repetition(card, recent) + (source.cards.length + 3 * random()) / (MAX_CANDIDATES + 3);
      source.cards.push(card);
      all.push(card);
      available.add(video.id);
      if (source.cards.length === MAX_CANDIDATES) break;
    }
    if (source.cards.length) sources.push(source);
    if (sources.length === MAX_SOURCES) break;
  }
  if (!all.length) return [];

  // Give small result sets a single usable row. With more results, leave
  // room to explore the recommendations for each individual history video.
  const size = available.size;
  const limit = Math.min(size, 12, size <= 6 ? size : Math.max(sources.length, Math.ceil(size / 3)));
  const mix = [];
  while (mix.length < limit) {
    const next = takeBest(all, used, card =>
      3 * card.source.inMix + 2 * repetition(card, mix) + card.rank);
    next.source.inMix++;
    mix.push(next);
  }
  const rows = [{ title: t('mix'), items: mix.map(card => card.video) }];
  for (const source of sources) {
    const row = [];
    while (row.length < 8) {
      const next = takeBest(source.cards, used, card => repetition(card, row) + card.rank);
      if (!next) break;
      row.push(next);
    }
    if (row.length) rows.push({ title: t('because') + ' ' + source.seed.title, items: row.map(card => card.video) });
  }
  return rows;
}
