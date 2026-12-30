// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { queueText } from '../src/languages/queue.mjs';
import { createVideoMenu, menuCommandOf } from '../src/video-menu.mjs';
import { extendQueueMenus, installVideoQueue, queueShelf } from '../src/video-queue.mjs';

const t = key => queueText(key, ['de']);
const id = 'aaaaaaaaaaa';
const watch = { watchEndpoint: { videoId: id } };
const channel = { browseEndpoint: { browseId: 'UC' + 'a'.repeat(22) } };
const close = { signalServiceEndpoint: { signal: 'CLIENT_SIGNAL',
  actions: [{ signalAction: { signal: 'CLOSE_POPUP' } }] } };

function option(title, endpoint) {
  const innertubeCommand = { commandExecutorCommand: { commands: [close, endpoint] } };
  return { listItemViewModel: { title: { content: title },
    rendererContext: { commandContext: { onTap: { innertubeCommand } } } } };
}

function panel(listItems, style = 'OVERLAY_PANEL_HEADER_STYLE_VIDEO_THUMBNAIL') {
  return { content: { engagementPanelSectionListRenderer: {
    header: { overlayPanelHeaderRenderer: { style, title: { simpleText: 'Video' } } },
    content: { listViewModel: { listItems } }
  } } };
}

function install(read) {
  const native = [], events = {};
  const registry = { resolveCommand(cmd) { native.push(cmd); } };
  const win = {
    _yttv: { registry: Object.assign(function () {}, { instance: registry }) },
    addEventListener(name, fn) { events[name] = fn; },
    document: { addEventListener() {}, querySelector() { return null; } },
    location: { hash: '#/' }, setTimeout() { return 1; }
  };
  const api = installVideoQueue(win, t, read);
  return { api, registry, native, events };
}

test('the original TV context panel contains all native actions and the working queue command', () => {
  const { api, registry, native, events } = install();
  const original = { showEngagementPanelEndpoint: {
    identifier: { tag: 'PAcontext_menu' }, globalConfiguration: { params: 'opaque' }
  } };
  const card = { onSelectCommand: watch, onLongPressCommand: original, metadata: { tileMetadataRenderer: {
    title: { simpleText: 'Video' },
    lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: 'Creator' } } }] } }]
  } } };
  api.filterResponse({ contents: [{ tileRenderer: card }] });
  const tile = { tagName: 'YTLR-TILE-RENDERER', __instance: { props: { data: card } } };
  events.keydown({ key: 'Enter', target: { closest: () => tile } });
  assert.equal(card.onLongPressCommand, original);
  assert.deepEqual(native, []);

  const play = option('Wiedergeben', watch);
  const browse = option('Zum Kanal', channel);
  const feedback = option('Kein Interesse', { feedbackEndpoint: { feedbackToken: 'untouched' } });
  const items = [play, browse, feedback];
  const response = panel(items);
  api.filterResponse(response);
  api.filterResponse(response);
  assert.deepEqual(items.map(i => i.listItemViewModel.title.content),
    ['Wiedergeben', 'Zur Warteschlange hinzufügen', 'Zum Kanal', 'Kein Interesse']);
  assert.equal(items[0], play);
  assert.equal(items[2], browse);
  assert.equal(items[3], feedback);
  assert.deepEqual(native, []);
  registry.resolveCommand(menuCommandOf(items[1]));
  assert.deepEqual(native, [close]);
  assert.deepEqual(api.entries(), [{ id, title: 'Video', channel: 'Creator' }]);
  registry.resolveCommand(menuCommandOf(items[3]));
  assert.equal(native[1], menuCommandOf(feedback));
});

test('preloaded context panels respect settings without replacing the panel command', () => {
  const play = option('Wiedergeben', watch);
  const items = [play, option('Zum Kanal', channel)];
  const initialState = panel(items).content;
  const command = { showEngagementPanelEndpoint: { identifier: { tag: 'PAcontext_menu' },
    globalConfiguration: { initialState } } };
  const tileRenderer = { onSelectCommand: watch, onLongPressCommand: command };
  const menu = createVideoMenu(t, () => [{ key: 'add' }, { key: 'channel', enabled: false }]);
  extendQueueMenus({ tileRenderer }, t, menu);
  assert.equal(tileRenderer.onLongPressCommand, command);
  assert.equal(items.length, 2);
  assert.equal(items[0].listItemViewModel.title.content, t('add'));
  assert.equal(items[1], play);
  const other = panel([play]);
  other.content.engagementPanelSectionListRenderer.identifier = { tag: 'other' };
  extendQueueMenus(other, t, menu);
  assert.deepEqual(other.content.engagementPanelSectionListRenderer.content.listViewModel.listItems, [play]);
});

test('settings update the cached panel without another get_panel request, even after hiding Play', () => {
  let saved = [];
  const { api, events } = install(() => saved);
  const play = option('Wiedergeben', watch);
  const browse = option('Zum Kanal', channel);
  const items = [play, browse];
  api.filterResponse(panel(items));
  const add = items[1];
  // Unrelated responses do not replace the cached video panel.
  api.filterResponse(panel([option('Zum Kanal', channel)], 'OTHER'));
  api.filterResponse({ contents: [] });
  saved = [{ key: 'channel' }, { key: 'play', enabled: false }];
  const change = () => events['ytaf-config-changed']({ detail: { key: 'videoMenu' } });
  change();
  assert.deepEqual(items, [browse, add]);
  saved = [{ key: 'play', enabled: false }, { key: 'channel', enabled: false }, { key: 'add', enabled: false }];
  change();
  assert.deepEqual(items.map(i => i.listItemViewModel.title.content), ['Kontextmenü anpassen']);
  saved = [];
  change();
  assert.deepEqual(items, [play, add, browse]);
});

test('both TV menu formats use the same preferences, including extra actions from YouTube', () => {
  const share = { shareEntityServiceEndpoint: { serializedShareEntity: 'private' } };
  const feedback = { feedbackEndpoint: { feedbackToken: 'private' } };
  let saved = [];
  const menu = createVideoMenu(t, () => saved);
  const list = [option('Wiedergeben', watch), option('Zum Kanal', channel), option('Teilen', share),
    option('Kein Interesse', feedback), option('Kanal nicht empfehlen', feedback)];
  extendQueueMenus(panel(list), t, menu);
  const extra = menu.settings().find(row => row.label === 'Teilen');
  assert.ok(extra);
  assert.ok(!JSON.stringify(menu.settings()).includes('private'));
  saved = [{ key: extra.key }, { key: 'channel' }, { key: 'add' }, { key: 'play', enabled: false },
    { key: 'notInterested', enabled: false }];
  extendQueueMenus(panel(list), t, menu);
  assert.deepEqual(list.map(i => i.listItemViewModel.title.content),
    ['Teilen', 'Zum Kanal', 'Zur Warteschlange hinzufügen', 'Kanal nicht empfehlen']);

  const item = (text, navigationEndpoint) => ({
    menuNavigationItemRenderer: { text: { runs: [{ text }] }, navigationEndpoint }
  });
  const play = item('Wiedergeben', watch);
  const items = [play, item('Zum Kanal', channel), item('Teilen', share), item('Kein Interesse', feedback)];
  const lockup = { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    rendererContext: { commandContext: { onTap: { innertubeCommand: watch },
      onLongPress: { innertubeCommand: { showMenuCommand: { menu: { menuRenderer: { items } } } } } } } } };
  const reloaded = createVideoMenu(t, () => saved);
  extendQueueMenus(lockup, t, reloaded);
  assert.equal(items.length, 3);
  assert.equal(menuCommandOf(items[0]), share);
  assert.equal(menuCommandOf(items[1]), channel);
  assert.equal(menuCommandOf(items[2]).playlistEditEndpoint.ytafQueueAction.action, 'add');
  saved = [];
  extendQueueMenus(lockup, t, reloaded);
  assert.equal(items[0], play);
  assert.equal(items.length, 5);
});

test('empty menu offers settings, re-enabling a cached tile restores each command once', () => {
  let saved = [{ key: 'play', enabled: false }, { key: 'add', enabled: false }];
  const { api, registry, events } = install(() => saved);
  let opened = 0;
  api.editMenu = () => opened++;
  const data = { onSelectCommand: watch };
  api.filterResponse({ contents: [{ tileRenderer: data }] });
  const items = data.onLongPressCommand.showMenuCommand.menu.menuRenderer.items;
  assert.equal(items.length, 1);
  registry.resolveCommand(menuCommandOf(items[0]));
  assert.equal(opened, 1);
  saved = [{ key: 'add' }, { key: 'play' }];
  const card = { tagName: 'YTLR-TILE-RENDERER', __instance: { props: { data } } };
  events.mousedown({ target: { closest: () => card } });
  events.keydown({ keyCode: 13, target: { closest: () => card } });
  assert.equal(items.length, 2);
  assert.equal(menuCommandOf(items[1]), watch);
  assert.equal(menuCommandOf(items[0]).playlistEditEndpoint.ytafQueueAction.action, 'add');
  assert.deepEqual(api.entries(), []);
});

test('queue shelf respects a separate remove option, malformed preferences and other panels are safe', () => {
  const menu = createVideoMenu(t, () => [null, { key: 1 }, { key: 'remove', enabled: false }, { key: 'remove' }]);
  const shelf = queueShelf([{ id, title: 'Title' }], null, t, menu);
  const tile = shelf.shelfRenderer.content.horizontalListRenderer.items[2];
  extendQueueMenus(tile, t, menu);
  const items = tile.tileRenderer.onLongPressCommand.showMenuCommand.menu.menuRenderer.items;
  assert.deepEqual(items.map(menuCommandOf), [watch]);
  for (const other of [panel([option('Play', watch)], 'OTHER'), panel([option('Zum Kanal', channel)])]) {
    const before = JSON.stringify(other);
    extendQueueMenus(other, t, menu);
    assert.equal(JSON.stringify(other), before);
  }
});
