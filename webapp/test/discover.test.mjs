// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscoverSource } from '../src/discover.mjs';
import { installVideoQueue } from '../src/video-queue.mjs';
import { sidebarKey, filterSidebar } from '../src/sidebar.mjs';

const tile = id => ({ tileRenderer: {
  onSelectCommand: { watchEndpoint: { videoId: id } },
  metadata: { tileMetadataRenderer: { title: { simpleText: id } } }
} });
const page = (ids, continuation) => ({ contents: { gridRenderer: {
  items: ids.map(tile), continuations: [{ nextContinuationData: { continuation } }]
} } });
const suggestions = ids => ({ contents: { singleColumnWatchNextResults: {
  pivot: { sectionListRenderer: { contents: [{ shelfRenderer: { content: {
    horizontalListRenderer: { items: ids.map(tile) }
  } } }] } }
} } });
const browse = '/youtubei/v1/browse';
const next = '/youtubei/v1/next';
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(answer) {
  const calls = [], timers = new Set(), done = [];
  let identity = {}, unsubscribed = 0, changed = false;
  const mappings = new Map([
    ['CurrentIdentityService', { get: async () => identity }],
    ['KabukiInnerTubeClient', { fetch(request) {
      calls.push(request);
      return { subscribe(receive, reject) {
        answer(request, receive, reject);
        return { unsubscribe() { unsubscribed++; } };
      } };
    } }]
  ]);
  const win = {
    _yttv: { get broken() { throw Error('unavailable module'); },
      services: { mappings, get: name => mappings.get(name) } },
    AbortController, setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
    __ytafAiSList: { removeCard: value => value.tileRenderer.onSelectCommand.watchEndpoint.videoId === 'blocked0000' }
  };
  const source = createDiscoverSource({ win, t: key => key, readConfig: () => true,
    onProfileChange: () => { changed = true; } });
  const result = {
    win, calls, done, timers, source, rows: [],
    identity: value => { identity = value; }, changed: () => changed,
    start(shuffle = false) { return source.load({ shuffle, onRows: rows => { result.rows = rows; }, onDone: error => done.push(error),
      onMore: callback => { result.more = callback; } }); },
    unsubscribed: () => unsubscribed
  };
  return result;
}

test('reads only history and related cards on demand, extends without moving the first selection', async () => {
  const s = setup(({ payload }, send) => {
    if (payload.browseId) send(page(['history0001', 'history0002'], 'two'));
    else if (payload.continuation === 'two') send(page(['history0003'], 'three'));
    else if (payload.continuation === 'three') send(page(['history0004'], 'three'));
    else {
      assert.ok(s.source.isPrefetch({ currentVideoEndpoint: { watchEndpoint: payload } }));
      send(suggestions(['history0001', 'blocked0000', 'unknown0000', payload.videoId.replace('history', 'related')]));
    }
  });
  assert.equal(s.calls.length, 0);
  const close = s.start();
  await tick();
  assert.deepEqual(s.calls.map(c => c.path), [browse, browse, next, next, next]);
  assert.deepEqual(s.calls[0].payload, { browseId: 'FEhistory' });
  assert.deepEqual(s.calls[1].payload, { continuation: 'two' });
  assert.deepEqual(s.done, [undefined]);
  const first = s.rows[0];
  assert.equal(first.title, 'mix');
  assert.equal(first.items.length, 4);
  const more = s.more;
  s.more = null;
  more();
  await tick();
  assert.deepEqual(s.calls.map(c => c.path), [browse, browse, next, next, next, browse, next]);
  assert.ok(s.calls.every(call => call.isPrefetch));
  assert.equal(s.rows[0], first);
  const ids = s.rows.flatMap(row => row.items.map(v => v.id));
  assert.deepEqual(ids.sort(), ['related0001', 'related0002', 'related0003', 'related0004', 'unknown0000']);
  assert.equal(s.more, null);
  assert.equal(s.timers.size, 0);
  assert.equal(s.unsubscribed(), s.calls.length);
  assert.equal(s.source.isPrefetch(page(['history0001'])), false);
  close();
});

test('shuffle reaches older pages, a partial failure leaves other sources usable and the batch count stays bounded', async () => {
  let depth = 0, requests = 0;
  const s = setup(({ payload }, send, reject) => {
    if (payload.videoId) {
      if (++requests % 3 === 1) reject();
      else send(suggestions([payload.videoId.replace('history', 'related')]));
    } else {
      const start = ++depth * 10;
      send(page([start, start + 1, start + 2].map(n => 'history' + String(n).padStart(4, '0')), String(start)));
    }
  });
  s.start(true);
  await tick();
  assert.equal(depth, 4);
  assert.equal(s.rows[0].items.length, 2);
  for (let i = 1; i < 4; i++) {
    const loadMore = s.more;
    s.more = null;
    loadMore();
    await tick();
  }
  assert.equal(s.more, null);
  assert.equal(depth, 10);
  assert.equal(requests, 12);
});

test('subscriptions are an independent fallback for empty history or unsupported watch responses', async () => {
  for (const history of [[], ['history0001']]) {
    const s = setup(({ payload }, send, reject) => {
      if (payload.browseId === 'FEhistory') send(page(history));
      else if (payload.browseId === 'FEsubscriptions') send(page(['upload00001']));
      else reject();
    });
    s.start();
    await tick();
    assert.equal(s.rows[0].title, 'subscriptions');
    assert.equal(s.rows[0].items[0].id, 'upload00001');
    assert.deepEqual(s.done, [undefined]);
  }
});

test('closing cancels active prefetch, ignores late data and starts no more reads', async () => {
  let late;
  const s = setup(({ payload }, send) => {
    if (payload.browseId) send(page(['history0001']));
    else late = send;
  });
  const cancel = s.start();
  await tick();
  assert.equal(s.source.isPrefetch(suggestions(['related0001'])), true);
  cancel();
  late(suggestions(['related0001']));
  await tick();
  assert.equal(s.calls[1].signal.aborted, true);
  assert.equal(s.source.isPrefetch(suggestions(['related0001'])), false);
  assert.equal(s.unsubscribed(), 2);
  assert.equal(s.timers.size, 0);
  assert.deepEqual([s.rows, s.done], [[], []]);
});

test('account changes discard pending history and guest mode never sends a request', async () => {
  const guest = setup(assert.fail);
  guest.identity({ identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' });
  guest.start();
  await tick();
  assert.deepEqual(guest.done, ['signin']);
  assert.equal(guest.calls.length, 0);
  const s = setup((_, send) => {
    s.identity({});
    send(page(['history0001']));
  });
  s.start();
  await tick();
  assert.equal(s.changed(), true);
  assert.deepEqual([s.rows, s.done, s.calls.length], [[], [], 1]);
});

test('skips two filtered batches, isolates enrichment and closes instead of reusing history in guest mode', async () => {
  const s = setup(({ payload }, send) => {
    if (payload.videoId) { send(suggestions(['related0001'])); return; }
    const data = payload.continuation === 'three' ? page(['history0001'], 'four') :
      page(['blocked0000'], payload.continuation ? 'three' : 'two');
    assert.ok(s.source.isPrefetch(data));
    assert.equal(s.source.isPrefetch({ ...data, videoDetails: {} }), false);
    send(data);
  });
  s.start();
  await tick();
  assert.equal(s.rows[0].items[0].id, 'related0001');
  s.identity({ identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' });
  s.more();
  await tick();
  assert.equal(s.changed(), true);
  assert.equal(s.calls.length, 4);
});

test('timeout stops stalled requests and missing TV modules fail closed', async () => {
  const s = setup(() => {});
  s.start();
  await tick();
  for (const timeout of s.timers) timeout();
  await tick();
  for (const timeout of s.timers) timeout();
  await tick();
  assert.deepEqual(s.done, ['unavailable']);
  assert.equal(s.timers.size, 0);
  s.win._yttv = {};
  assert.throws(() => s.start(), /unavailable/);
});

test('Discover is a removable local guide command distinct from Queue, and only explicit play navigates', () => {
  const native = [];
  const resolver = { resolveCommand(cmd) { native.push(cmd); } };
  let focus, previewed = 0;
  const win = {
    _yttv: { r: Object.assign(function () {}, { instance: resolver }) },
    addEventListener() {}, setTimeout() {}, location: { hash: '#/' }, document: {
      addEventListener() {}, querySelector: () => ({ __instance: { props: { data: focus } } })
    }
  };
  const queue = installVideoQueue(win, k => k, undefined, 'Entdecken');
  queue.bindDiscover({ preview() { previewed++; }, close() {}, isPrefetch: value =>
    value.currentVideoEndpoint?.watchEndpoint?.videoId === 'history0001' });
  const items = ['FEtopics', 'FEsubscriptions', 'FElibrary'].map(browseId =>
    ({ guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId } } } }));
  const guide = { items: [{ guideSectionRenderer: { items } }], selectedIndex: 2 };
  queue.filterResponse(guide);
  queue.filterResponse(guide);
  assert.deepEqual(items.map(sidebarKey), ['home', 'discover', 'subscriptions', 'queue', 'library']);
  assert.equal(guide.selectedIndex, 4);
  focus = items[1].guideEntryRenderer;
  assert.equal(queue.entryFocused(), false);
  resolver.resolveCommand(focus.navigationEndpoint);
  assert.equal(previewed, 1);
  assert.deepEqual(native, []);
  const prefetch = { ...suggestions(['related0001']), currentVideoEndpoint: { watchEndpoint: { videoId: 'history0001' } } };
  assert.equal(queue.isDiscoveryResponse(prefetch), true);
  const settings = filterSidebar(guide, ['discover']);
  assert.equal(settings[1].label, 'Entdecken');
  assert.deepEqual(items.map(sidebarKey), ['home', 'subscriptions', 'queue', 'library']);
  assert.equal(guide.selectedIndex, 3);
  queue.playDiscovered('related0001');
  queue.playDiscovered('bad');
  assert.deepEqual(native, [{ watchEndpoint: { videoId: 'related0001' } }]);
  assert.deepEqual(queue.entries(), []);
});
