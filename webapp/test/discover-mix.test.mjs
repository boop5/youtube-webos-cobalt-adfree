import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseSeeds, mixDiscoverRows } from '../src/discover-mix.mjs';

const first = () => 0;
const t = key => ({ mix: 'Abwechslung', because: 'Passend zu' })[key];
const video = (id, title = id, channel) => ({ id, title, channel });
const batch = (id, count) => ({
  seed: video(id),
  items: Array.from({ length: count }, (_, i) => video(id + i))
});

test('samples across the older history and varies the starting points', () => {
  const history = Array.from({ length: 20 }, (_, i) => video('v' + i));
  assert.deepEqual(chooseSeeds(history, 4, first), [history[16], history[12], history[8], history[4]]);
  assert.deepEqual(chooseSeeds(history, 4, () => 0.9), [history[19], history[15], history[11], history[7]]);
});

test('avoids the recent channel, near-identical projects and repeated seed channels', () => {
  const history = [
    video('a', 'Making a walnut box 1', 'Craft'),
    video('b', 'Making a walnut box 2', 'Workshop'),
    video('c', 'Linen binding', 'Craft'),
    video('d', 'Making a walnut box 3', 'Joiner'),
    video('e', 'Programmable clock', 'Circuit'),
    video('f', 'Programmable clock II', 'Another channel'),
    video('g', 'Garden flowers', 'Outside'),
    video('h', 'Multicolour woodblock print', 'Tokyo'),
    video('i', 'Coastal walk', 'Outside'),
    video('j', 'Forest hike', 'outside')
  ];
  const seeds = chooseSeeds(history, 3, first);
  assert.equal(seeds.length, 3);
  assert.ok(seeds.includes(history[7]));
  assert.equal(seeds.filter(item => ['e', 'f'].includes(item.id)).length, 1);
  assert.equal(seeds.filter(item => ['g', 'i', 'j'].includes(item.id)).length, 1);
});

test('short or repetitive histories still yield usable, unique seeds', () => {
  const item = video('A', 'Folded paper', 'Studio');
  const other = video('B', 'Folded paper', 'Studio');
  assert.deepEqual(chooseSeeds([], 3, first), []);
  assert.deepEqual(chooseSeeds([item], 0, first), []);
  assert.deepEqual(chooseSeeds([item, other, item], 6, first), [other, item]);
});

test('excludes history and seeds, de-duplicates across batches and keeps small mixes usable', () => {
  const watched = video('seen');
  const a = video('a');
  const b = video('b');
  const c = { ...video('c'), duration: '8:29', thumbnail: 'cover' };
  const groups = [
    { seed: a, items: [watched, b, c, c] },
    { seed: b, items: [a, c, watched] }
  ];
  assert.deepEqual(mixDiscoverRows(groups, [watched], t, first), [{ title: 'Abwechslung', items: [c] }]);
  assert.deepEqual(mixDiscoverRows(groups, [watched, c], t, first), []);
  assert.deepEqual(mixDiscoverRows([], [], t, first), []);
});

test('promotes unfamiliar channels and titles before familiar recommendations', () => {
  const history = [{ ...video('seen', 'A walnut box build'), channelId: 'owner' }];
  const items = [
    { ...video('a', 'Another subject'), channelId: 'owner' },
    video('b', 'Walnut box build!'),
    video('c', 'Motion sensor', 'Electronics'),
    video('d', 'Light meter', 'Electronics'),
    video('e', 'Travelogue', 'Outdoors')
  ];
  const rows = mixDiscoverRows([{ seed: video('seed'), items }], history, t, first);
  assert.deepEqual(rows[0].items.slice(0, 2), [items[2], items[4]]);
  assert.equal(rows[0].items.length, items.length);
});

test('draws from each source, caps rows, preserves the input and labels remaining suggestions', () => {
  const groups = [batch('a', 60), batch('b', 60), batch('c', 60)];
  groups[1].items.unshift(groups[0].items[5]);
  const original = JSON.stringify(groups);
  const rows = mixDiscoverRows(groups, [], t, first);
  assert.equal(JSON.stringify(groups), original);
  assert.deepEqual(rows.map(row => row.title), ['Abwechslung', 'Passend zu a', 'Passend zu b', 'Passend zu c']);
  assert.deepEqual(rows.map(row => row.items.length), [12, 8, 8, 8]);
  for (const [i, group] of groups.entries()) {
    assert.ok(rows[0].items.slice(0, 3).some(item => group.items.includes(item)));
    assert.ok(rows[i + 1].items.every(item => group.items.includes(item)));
  }
  const ids = rows.flatMap(row => row.items.map(item => item.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('handles more sources than distinct recommendations', () => {
  const groups = Array.from({ length: 9 }, (_, i) => ({ seed: video('s' + i), items: batch('a', 7).items }));
  const rows = mixDiscoverRows(groups, [], t, first);
  assert.equal(rows[0].items.length, 7);
  assert.equal(rows.length, 1);
});
