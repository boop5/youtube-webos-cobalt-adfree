import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chapterIndexAt,
  formatChapterTime,
  readVideoChapters
} from '../src/video-chapters.mjs';

function renderer(chapters) {
  return { __instance: { props: { data: { chapters } } } };
}

test('reads text and times in seconds even for chapters too narrow to draw', () => {
  const source = [
    { title: { simpleText: ' Intro ' }, start: 0, end: 42, width: 10 },
    {
      title: { runs: [{ text: 'Part ' }, { text: 'I' }] },
      start: 37.5,
      end: 42,
      width: 0
    },
    { title: { content: 'Part II' }, start: 42, end: 98 },
    { title: 'Credits', start: 100, end: 130 }
  ];
  const original = structuredClone(source);
  assert.deepEqual(readVideoChapters(renderer(source), 120), [
    { title: 'Intro', start: 0, end: 37.5 },
    { title: 'Part I', start: 37.5, end: 42 },
    { title: 'Part II', start: 42, end: 98 },
    { title: 'Credits', start: 100, end: 120 }
  ]);
  assert.deepEqual(source, original);
});

test('ignores placeholders, malformed or duplicate starts and fills missing ends', () => {
  const bar = renderer([
    { title: {}, start: 0 },
    null,
    { title: 'Invalid', start: -1 },
    { title: 'Opening', start: 10, end: 8 },
    { title: 'Duplicate', start: 10 },
    { title: 'Invalid', start: NaN },
    { title: { runs: [{}] }, start: 15 },
    { title: 'Finale', start: 20 },
    { title: 'At end', start: 30 }
  ]);
  assert.deepEqual(readVideoChapters(bar, 30), [
    { title: 'Opening', start: 10, end: 20 },
    { title: 'Finale', start: 20, end: 30 }
  ]);
});

test('does not interpret other marker lists or unavailable video data as chapters', () => {
  const items = [{ title: 'Sample', start: 0, end: 10 }];
  const timestamps = renderer([]);
  timestamps.__instance.props.data.Bn = { timestamps: items };
  for (const bar of [null, {}, renderer({}), timestamps]) {
    assert.deepEqual(readVideoChapters(bar, 10), []);
  }
  for (const duration of [0, -1, undefined, NaN, Infinity]) {
    assert.deepEqual(readVideoChapters(renderer(items), duration), []);
  }
});

test('an exact seek to a chapter boundary selects the new chapter', () => {
  const chapters = [
    { start: 2, end: 12.5 },
    { start: 12.5, end: 30 }
  ];
  assert.equal(chapterIndexAt(chapters, 0), -1);
  assert.equal(chapterIndexAt(chapters, 12.49), 0);
  assert.equal(chapterIndexAt(chapters, 12.5), 1);
  assert.equal(chapterIndexAt(chapters, 30), -1);
  assert.equal(chapterIndexAt(chapters, NaN), -1);
  assert.equal(chapterIndexAt([], 1), -1);
});

test('formats short and long chapter times without rounding forward', () => {
  assert.equal(formatChapterTime(0), '0:00');
  assert.equal(formatChapterTime(108), '1:48');
  assert.equal(formatChapterTime(3599.99), '59:59');
  assert.equal(formatChapterTime(3723), '1:02:03');
  assert.equal(formatChapterTime(36000), '10:00:00');
});
