import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { packAiSList } from '../aislist-build.mjs';
import { isListedHandle as withoutHandles } from '../src/aislist-handles.mjs';
import { isListedId as withoutIds } from '../src/aislist-ids.mjs';

const source = (name) =>
  readFileSync(new URL('../data/' + name, import.meta.url), 'utf8');
const idText = source('aislist_blocklist_channelids.txt');
const handleText = source('aislist_blocklist.txt');
const packed = packAiSList();

// Supply the same constants as DefinePlugin to a fresh copy of each module.
globalThis.__YTAF_AISLIST_IDS__ = packed.ids;
globalThis.__YTAF_AISLIST_HANDLES__ = packed.handles;
const { isListedId } = await import('../src/aislist-ids.mjs?packed');
const { isListedHandle } = await import('../src/aislist-handles.mjs?packed');
delete globalThis.__YTAF_AISLIST_IDS__;
delete globalThis.__YTAF_AISLIST_HANDLES__;

test('every source channel ID is found with its exact case and UC prefix', () => {
  const ids = idText.split(/\r?\n/).filter((line) => line.startsWith('UC'));
  for (const id of ids) assert.ok(isListedId(id), id);
  const id = ids[0];
  assert.equal(withoutIds(id), false);
  for (const invalid of [
    null,
    {},
    id.slice(2),
    id + 'x',
    id.slice(0, -1),
    'UU' + id.slice(2),
    'UC' + id.slice(2).toLowerCase(),
    'UC' + '-'.repeat(22),
    'UC' + 'z'.repeat(22)
  ]) {
    assert.equal(isListedId(invalid), false);
  }
});

test('handles match whole decoded entries including non-ASCII and case variants', () => {
  const handles = handleText
    .split(/\r?\n/)
    .filter((line) => line.startsWith('@'));
  for (const handle of handles) {
    assert.ok(isListedHandle(decodeURIComponent(handle)), handle);
  }
  const handle = handles.find((entry) => /^@[a-zA-Z0-9._-]+$/.test(entry));
  assert.equal(withoutHandles(handle), false);
  assert.ok(isListedHandle(handle.toUpperCase()));
  for (const invalid of [
    undefined,
    {},
    '@',
    '@!',
    '@\uffff',
    handle.slice(1),
    handle + '@',
    handle + '/videos',
    'https://youtube.com/' + handle
  ]) {
    assert.equal(isListedHandle(invalid), false);
  }
});

test('invalid headers, truncated snapshots and malformed entries fail the build', () => {
  assert.throws(() =>
    packAiSList(idText.replace('CC BY-NC 4.0', 'unknown'), handleText)
  );
  assert.throws(() => packAiSList(idText, handleText.replace(/^@.+$/m, '')));
  assert.throws(() =>
    packAiSList(idText.replace(/^UC.+$/m, 'UCshort'), handleText)
  );
  assert.throws(() =>
    packAiSList(idText, handleText.replace(/^@.+$/m, '@a%40b'))
  );
});
