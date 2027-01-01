// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiSList, channelFromUrl } from '../src/aislist.mjs';
import { installAiSListTiles } from '../src/aislist-tiles.mjs';
import { createOembedClient } from '../src/original-titles.mjs';

const listed = 'UC' + 'x'.repeat(22);
const blocked = 'BadVideo123';
const ordinary = 'GoodVideo12';
const isListedHandle = (handle) => handle === '@äTest';

test('extracts canonical channel identities and ignores malformed or unrelated URLs', () => {
  assert.equal(channelFromUrl('https://www.youtube.com/@%C3%A4Test'), '@äTest');
  assert.equal(channelFromUrl('/@a-b_1/?feature=share'), '@a-b_1');
  assert.equal(channelFromUrl('https://youtube.com/channel/' + listed), listed);
  for (const bad of [null, 7, 'https://other.invalid/@test', '/@test%2Fvideos',
    '/@test/playlists', '/channel/UC_short', '/watch?v=' + blocked, '/@%f', 'Some name']) {
    assert.equal(channelFromUrl(bad), null);
  }
});

test('confirmed ID wins over an oEmbed handle and decisions expire', () => {
  const list = createAiSList(id => id === listed);
  list.setHandleMatcher(isListedHandle);
  assert.equal(list.removeCard({ videoRenderer: {
    videoId: ordinary, channelId: 'UC' + 'y'.repeat(22)
  } }), false);
  assert.equal(list.resolve(ordinary, '/@äTest'), false);
  assert.equal(list.resolve(blocked, '/channel/' + listed), true);
  assert.equal(list.removeCard({ videoRenderer: { videoId: blocked } }), true);
  for (let i = 0; i < 1000; i++) list.resolve(String(i).padStart(11, '0'), '/@safe');
  assert.equal(list.decision(blocked), undefined);
});

function tile(videoId, visible = true) {
  const classes = new Set();
  return {
    data: { contentId: videoId, contentType: 'TILE_CONTENT_TYPE_VIDEO' },
    getBoundingClientRect: () => ({ top: 0, bottom: 1, left: 0, right: 1, height: 1, width: visible ? 1 : 0 }),
    classList: {
      contains: key => classes.has(key),
      remove: key => classes.delete(key),
      toggle: (key, on) => on ? classes.add(key) : classes.delete(key)
    },
    hidden: () => classes.has('ytaf-aislist-hidden')
  };
}

function fixture(tiles, enabled = true) {
  const list = createAiSList(id => id === listed);
  const events = {};
  const requests = [];
  let scan;
  const win = {
    __ytafAiSList: list,
    setTimeout(fn) { scan = fn; return 1; },
    clearTimeout() { scan = null; },
    addEventListener() {},
    removeEventListener() {},
    XMLHttpRequest: class {
      open(method, url) { this.url = url; }
      send() { requests.push(this); }
      abort() { this.aborted = true; this.onabort(); }
      async reply(author_url, status = 200) {
        this.status = status;
        this.responseText = JSON.stringify({ title: 'Title', author_url });
        this.onload();
        await new Promise(resolve => setImmediate(resolve));
      }
    }
  };
  const doc = {
    addEventListener(event, fn) { events[event] = fn; },
    removeEventListener(event) { delete events[event]; },
    querySelectorAll: () => tiles
  };
  const client = createOembedClient({ win, isEnabled: () => enabled });
  const readConfig = key => key === 'enableAiSList' && enabled;
  installAiSListTiles({ win, doc, readConfig, client, isListedHandle });
  return {
    requests, list, client, doc,
    scan(event = 'keydown') {
      events[event]?.();
      const run = scan;
      scan = null;
      run?.();
    },
    toggle(value) {
      enabled = value;
      events['ytaf-config-changed']({ detail: { key: 'enableAiSList' } });
    }
  };
}

test('only looks up visible unknown videos and shares a request with original titles', async () => {
  const first = tile(blocked);
  const known = tile(ordinary);
  const mix = tile('MixVideo123');
  mix.data.contentType = 'TILE_CONTENT_TYPE_PLAYLIST';
  const f = fixture([first, known, mix, tile('Offscreen12', false)], false);
  f.scan();
  assert.equal(f.requests.length, 0);
  f.toggle(true);
  f.list.resolve(ordinary, '/@ordinary');
  f.scan();
  const promise = f.client.lookup(blocked);
  assert.equal(f.requests.length, 1);
  assert.match(f.requests[0].url, /^https:\/\/www\.youtube\.com\/oembed\?/);
  await f.requests[0].reply('https://www.youtube.com/@%C3%A4Test');
  assert.equal(await promise, 'Title');
  f.scan();
  assert.equal(first.hidden(), true);
  assert.equal(known.hidden(), false);
  assert.equal(f.list.removeCard({ tileRenderer: first.data }), true);
  f.toggle(false);
  assert.equal(first.hidden(), false);
});

test('a late channel match frees the player grid slot once focus leaves that video', async () => {
  const first = tile(blocked);
  first.closest = selector => selector === 'ytlr-pivot' ? {} : null;
  first.classList.toggle('zylon-focus', true);
  const f = fixture([first]);
  const row = (...ids) => ({ shelfRenderer: {
    tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_GRID',
    content: { horizontalListRenderer: { visibleItemCount: 3, items: ids.map(id => ({
      tileRenderer: { contentId: id }
    })) } }
  } });
  const data = { contents: [row(ordinary, blocked, 'SecondVideo'), row('ThirdVideo1')] };
  class View {
    refresh() { return { nextState: this.state }; }
  }
  const view = Object.assign(new View(), { props: { data } });
  f.doc.querySelector = selector => selector === 'ytlr-pivot ytlr-section-list-renderer' ? { __instance: view } : null;
  f.scan();
  await f.requests[0].reply('/@äTest');
  f.scan();
  assert.equal(data.version, undefined);
  assert.equal(data.contents.length, 2);
  first.classList.remove('zylon-focus');
  f.scan('focus');
  assert.deepEqual(data.contents, [row(ordinary, 'SecondVideo', 'ThirdVideo1')]);
  assert.equal(data.version, 1);
});

test('does not hide recycled TV tiles, retry missing videos or keep requests after disable', async () => {
  const first = tile(blocked);
  const f = fixture([first]);
  f.scan();
  first.data.contentId = ordinary;
  await f.requests[0].reply('/@äTest');
  f.scan();
  assert.equal(first.hidden(), false);
  await f.requests[1].reply(undefined, 404);
  f.scan();
  assert.equal(first.hidden(), false);
  assert.equal(f.requests.length, 2);
  first.data.contentId = blocked;
  f.scan();
  assert.equal(first.hidden(), true);
  first.data.contentId = 'NextVideo12';
  f.scan();
  assert.equal(first.hidden(), false);
  f.toggle(false);
  assert.equal(f.requests[2].aborted, true);
});

test('resolves a handle from early HTML locally when the main bundle loads', () => {
  const list = createAiSList(() => false);
  const card = { videoRenderer: {
    videoId: blocked,
    ownerText: { runs: [{ navigationEndpoint: { browseEndpoint: { canonicalBaseUrl: '/@%C3%A4Test' } } }] }
  } };
  assert.equal(list.removeCard(card), false);
  list.setHandleMatcher(isListedHandle);
  assert.equal(list.decision(blocked), true);
  assert.equal(list.removeCard(card), true);
});

test('exhausted rate-limit retries do not restart on the next scan', async () => {
  let count = 0;
  const client = createOembedClient({
    maxRateLimitRetries: 0,
    requestOembed() {
      count++;
      return Promise.resolve({ status: 429, rateLimited: true, retryAfterMs: 0 });
    }
  });
  assert.equal(await client.lookup(blocked), null);
  assert.equal(await client.lookup(blocked), null);
  assert.equal(count, 1);
  assert.equal(client.getCached(blocked).hit, true);
});
