// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import * as adFilters from '../src/ad-response-filter.mjs';
import { filterChannelActions } from '../src/channel-actions.mjs';
import { createAiSList } from '../src/aislist.mjs';
import { isMembersOnlyVideo, isRecommendationFeed, isWatchedVideo } from '../src/feed-card.mjs';
import * as shortsFilters from '../src/shorts-response-filter.mjs';
import { rememberChannel } from '../src/sponsorblock-policy.mjs';
import { HIDE_ENDSCREEN_CARDS_CONFIG_KEY } from '../src/endscreen-cards-block.mjs';
import { updateWatchRows } from '../src/video-queue.mjs';

const listed = 'UC' + 'A'.repeat(22);
const other = 'UC' + 'a'.repeat(22);
const browse = (browseId) => ({ browseEndpoint: { browseId } });
const byline = (id) => ({ runs: [{ text: 'Same name', navigationEndpoint: browse(id) }] });
const tile = (videoId, fields = {}) => ({
  tileRenderer: {
    contentType: 'TILE_CONTENT_TYPE_VIDEO',
    onSelectCommand: { watchEndpoint: { videoId } },
    ...fields
  }
});
const blocked = tile('aaaaaaaaaaa', { channelId: listed });
const kept = tile('bbbbbbbbbbb', { channelId: other });
const progress = percentDurationWatched => ({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched } });
const finished = tile('ccccccccccc', {
  header: { tileHeaderRenderer: { thumbnailOverlays: [progress(90)] } }
});
const shelf = (items) => ({
  shelfRenderer: { content: { horizontalListRenderer: { items } } }
});
// The TV sends each row of the player grid as a separate, untitled shelf.
const playerRow = (items, list = {}, extra = {}) => ({ shelfRenderer: {
  tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_GRID',
  tvhtml5Metadata: { retainShelfIndex: true },
  headerRenderer: { shelfHeaderRenderer: { title: { simpleText: ' ' } } },
  content: { horizontalListRenderer: { items, visibleItemCount: 3, ...list } },
  ...extra
} });
const memberBadge = { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY' } };
const membersTile = { tileRenderer: {
  contentType: 'TILE_CONTENT_TYPE_VIDEO',
  metadata: { tileMetadataRenderer: { lines: [{ lineRenderer: { items: [
    { lineItemRenderer: { text: { simpleText: 'Channel' } } },
    { lineItemRenderer: { badge: memberBadge } }
  ] } }] } }
} };
const source = readFileSync(new URL('../src/adblock-preload.js', import.meta.url), 'utf8');

// Use the real property and JSON hooks in an isolated realm, with synthetic IDs.
function preload(window = {}) {
  const config = {
    enableAiSList: true, hideMembersOnlyVideos: true, enableShorts: true, enableAdBlock: false
  };
  const context = vm.createContext({
    ...adFilters,
    filterChannelActions,
    ...shortsFilters,
    createAiSList,
    isMembersOnlyVideo,
    isRecommendationFeed,
    isWatchedVideo,
    updateWatchRows,
    isListedId: (id) => id === listed,
    rememberChannel,
    HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
    configRead: (key) => config[key],
    installMediaDiagnostics: () => null,
    document: window.document || { querySelector: () => null },
    window,
    console: { info() {}, log() {}, warn: (...args) => assert.fail(args.join(' ')) }
  });
  vm.runInContext(source.slice(source.indexOf('if (!window.__ytafAiSList)')), context);
  const parse = (value) => {
    context.input = JSON.stringify(value);
    return JSON.parse(vm.runInContext('JSON.stringify(JSON.parse(input))', context));
  };
  return { window, config, parse };
}

test('initial TV shelves and early browse use metadata lines and long-press channel actions', async () => {
  const line = { lineItemRenderer: { text: byline(listed) } };
  const withLine = tile('ccccccccccc', {
    metadata: { tileMetadataRenderer: { lines: [{ lineRenderer: { items: [line] } }] } }
  });
  const menuItem = { menuNavigationItemRenderer: { navigationEndpoint: browse(listed) } };
  const command = { showMenuCommand: { menu: { menuRenderer: { items: [menuItem] } } } };
  const withMenu = tile('ddddddddddd', { onLongPressCommand: command });
  const lockup = { lockupViewModel: {
    contentId: 'eeeeeeeeeee', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    rendererContext: { commandContext: { onLongPress: { innertubeCommand: command } } }
  } };
  const initial = { contents: { sectionListRenderer: {
    selectedIndex: 1, contents: [shelf([withLine]), shelf([withMenu, kept])]
  } } };
  const { window } = preload({ ytInitialData: initial });
  assert.deepEqual(window.ytInitialData.contents.sectionListRenderer,
    { selectedIndex: 0, contents: [shelf([kept])] });
  window.pendingEarlyBrowse = Promise.resolve({ response: { contents: [lockup, kept] } });
  assert.deepEqual((await window.pendingEarlyBrowse).response.contents, [kept]);
  // Later pages sometimes contain only the video ID.
  window.ytInitialData = { contents: [tile('ddddddddddd'), tile('fffffffffff')] };
  assert.deepEqual(window.ytInitialData.contents, [tile('fffffffffff')]);
});

test('search filters channel and video results without matching names or linked titles', () => {
  const { parse } = preload();
  const ordinary = { videoRenderer: { shortBylineText: byline(other), title: byline(listed) } };
  const unknown = { videoRenderer: { title: byline(listed), description: byline(listed) } };
  const part = { text: { commandRuns: [{ onTap: { innertubeCommand: browse(listed) } }] } };
  const lockup = { lockupViewModel: {
    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    metadata: { lockupMetadataViewModel: { metadata: { contentMetadataViewModel: {
      metadataRows: [{ metadataParts: [part] }]
    } } } }
  } };
  const contents = [
    { channelRenderer: { channelId: listed } },
    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_CHANNEL', onSelectCommand: browse(listed) } },
    { videoRenderer: { shortBylineText: byline(listed) } },
    { richItemRenderer: { content: lockup } },
    ordinary, unknown
  ];
  const result = parse({ contents: { itemSectionRenderer: { contents } } });
  assert.deepEqual(result.contents.itemSectionRenderer.contents, [ordinary, unknown]);
});

test('pagination keeps continuation tokens, skips empty shelves and repairs both focus indices', () => {
  const { parse } = preload();
  const paged = shelf([blocked]);
  const continuations = [{ nextContinuationData: { continuation: 'more' } }];
  paged.shelfRenderer.content.horizontalListRenderer.continuations = continuations;
  const result = parse({ onResponseReceivedActions: [{ appendContinuationItemsAction: {
    selectedIndex: 2, initialSelectedIndex: 3,
    continuationItems: [shelf([blocked]), paged, kept, blocked]
  } }] });
  const action = result.onResponseReceivedActions[0].appendContinuationItemsAction;
  assert.equal(action.selectedIndex, 1);
  assert.equal(action.initialSelectedIndex, 1);
  assert.equal(action.continuationItems.length, 2);
  assert.deepEqual(action.continuationItems[0].shelfRenderer.content.horizontalListRenderer,
    { items: [], continuations });
  assert.deepEqual(action.continuationItems[1], kept);
});

test('members-only tiles without watch endpoints are removed before TV focus is assigned', async () => {
  const initial = { contents: { sectionListRenderer: {
    selectedIndex: 1, contents: [shelf([membersTile]), shelf([membersTile, kept])]
  } } };
  const { window } = preload({ ytInitialData: initial });
  assert.deepEqual(window.ytInitialData.contents.sectionListRenderer,
    { selectedIndex: 0, contents: [shelf([kept])] });
  const video = { videoRenderer: { badges: [memberBadge] } };
  window.pendingEarlyBrowse = Promise.resolve({ response: { contents: [video, kept] } });
  assert.deepEqual((await window.pendingEarlyBrowse).response.contents, [kept]);
});

test('membership, channel and ad filters can change independently between pages', () => {
  const { config, parse } = preload();
  const ad = { adSlotRenderer: {} };
  const page = { continuationContents: { gridContinuation: {
    items: [membersTile, blocked, ad, kept], selectedIndex: 3, initialSelectedIndex: 3
  } } };
  const grid = () => parse(page).continuationContents.gridContinuation;
  assert.deepEqual(grid(), { items: [ad, kept], selectedIndex: 1, initialSelectedIndex: 1 });
  config.enableAiSList = false;
  assert.deepEqual(grid().items, [blocked, ad, kept]);
  config.hideMembersOnlyVideos = false;
  assert.deepEqual(parse(page), page);
  config.enableAdBlock = true;
  config.enableAiSList = true;
  assert.deepEqual(grid().items, [membersTile, kept]);
  config.hideMembersOnlyVideos = true;
  assert.deepEqual(grid(), { items: [kept], selectedIndex: 0, initialSelectedIndex: 0 });
});

test('watched video setting hides completed Home tiles and keeps the selected unfinished video', () => {
  const { config, parse } = preload({ location: { hash: '#/' } });
  const started = tile('ddddddddddd', {
    header: { tileHeaderRenderer: { thumbnailOverlays: [progress(89)] } }
  });
  const page = { contents: { gridRenderer: { items: [finished, started, kept], selectedIndex: 1 } } };
  config.enableAiSList = config.hideMembersOnlyVideos = false;
  assert.deepEqual(parse(page), page);
  config.hideWatchedVideos = true;
  assert.deepEqual(parse(page).contents.gridRenderer, { items: [started, kept], selectedIndex: 0 });
  config.hideWatchedVideos = false;
  assert.deepEqual(parse(page), page);
});

test('watched filtering follows recommendation pages and keeps personal lists and history intact', () => {
  const { config, parse, window } = preload({ location: { hash: '#/' },
    __ytafVideoQueue: { isDiscoveryResponse: data => data.prefetch, filterResponse() {} }
  });
  config.hideWatchedVideos = true;
  const page = { continuationContents: { gridContinuation: { items: [finished, kept] } } };
  for (const hash of ['', '#/', '#/browse?c=FEsubscriptions', '#/browse/FEtopics', '#/browse?c=FEtopics_music']) {
    window.location.hash = hash;
    assert.deepEqual(parse(page).continuationContents.gridContinuation.items, [kept], hash);
  }
  for (const hash of ['#/search?q=test', '#/browse?c=FEhistory', '#/browse/FElibrary', '#/browse?c=FEmy_youtube',
    '#/?list=PL123', '#/?topic=library', '#/browse?list=WL',
    '#/browse?c=VLWL', '#/browse?c=VLPLabc', '#/browse?c=UCabc', '#/watch?v=aaaaaaaaaaa&list=PLabc']) {
    window.location.hash = hash;
    assert.deepEqual(parse(page), page, hash);
  }
  window.location.hash = '#/';
  // Discover prefetch happens on Home, before a route change.
  for (const response of [
    { ...page, prefetch: true }, { ...page, currentBrowseEndpoint: browse('FEhistory') },
    { ...page, endpoint: browse('FElibrary') }, { ...page, currentBrowseEndpoint: { browseId: 'FEhistory' } },
    { contents: { tvBrowseRenderer: { browseId: 'FElibrary', contents: [finished] } } },
    { contents: { sectionListRenderer: { contents: [finished] } }, ...browse('VLWL') },
    { contents: { twoColumnSearchResultsRenderer: { contents: [finished] } } }
  ]) assert.deepEqual(parse(response), response);
});

test('only recommendations under the player are filtered, including bundled watch responses', () => {
  const { config, parse } = preload({ location: { hash: '#/watch?v=aaaaaaaaaaa&list=PLabc' } });
  config.hideWatchedVideos = true;
  const queue = shelf([finished]);
  queue.shelfRenderer.ytafVideoQueueShelf = true;
  const next = {
    autoplay: { contents: [finished] }, playlist: { contents: [finished] },
    pivot: { sectionListRenderer: { contents: [queue, shelf([finished, kept]), shelf([finished])] } }
  };
  for (const extra of [{}, { playerResponse: { videoDetails: { videoId: 'aaaaaaaaaaa' } } }]) {
    const response = { contents: { singleColumnWatchNextResults: next }, ...extra };
    const filtered = parse(response);
    assert.deepEqual(filtered.contents.singleColumnWatchNextResults, {
      ...next, pivot: { sectionListRenderer: { contents: [queue, shelf([kept])] } }
    });
    assert.deepEqual(filtered.playerResponse, response.playerResponse);
    config.hideWatchedVideos = false;
    assert.deepEqual(parse(response), response);
    config.hideWatchedVideos = true;
  }
});

test('player recommendations fill gaps left by hidden videos from the next row', () => {
  const { config, parse } = preload({ location: { hash: '#/watch?v=aaaaaaaaaaa' } });
  config.hideWatchedVideos = true;
  const more = ['ddddddddddd', 'eeeeeeeeeee', 'fffffffffff'].map(id => tile(id));
  const contents = [playerRow([kept, finished, tile('ggggggggggg', { isWatched: true })]), playerRow(more)];
  const continuations = [{ nextContinuationData: { continuation: 'more' } }];
  const pivot = { sectionListRenderer: { contents, continuations } };
  for (const extra of [{}, { playerResponse: { videoDetails: { videoId: 'aaaaaaaaaaa' } } }]) {
    const response = parse({ contents: { singleColumnWatchNextResults: { pivot } }, ...extra });
    const section = response.contents.singleColumnWatchNextResults.pivot.sectionListRenderer;
    assert.deepEqual(section.contents.map(row => row.shelfRenderer.content.horizontalListRenderer.items.length), [3, 1]);
    assert.deepEqual(section, {
      contents: [playerRow([kept, more[0], more[1]]), playerRow([more[2]])], continuations
    });
  }
});

test('watch pagination keeps both selections on their videos when a row disappears', () => {
  const { parse } = preload({ location: { hash: '#/watch?v=aaaaaaaaaaa' } });
  const second = tile('ddddddddddd');
  const third = tile('eeeeeeeeeee');
  const fourth = tile('fffffffffff');
  const sectionListContinuation = {
    selectedIndex: 1, initialSelectedIndex: 2,
    contents: [
      playerRow([blocked, kept, membersTile]),
      playerRow([second, membersTile, third], { selectedIndex: 2 }),
      playerRow([blocked, fourth], { initialSelectedIndex: 1 })
    ]
  };
  const result = parse({ continuationContents: { sectionListContinuation } });
  assert.deepEqual(result.continuationContents.sectionListContinuation, {
    selectedIndex: 0, initialSelectedIndex: 1,
    contents: [playerRow([kept, second, third], { selectedIndex: 2 }), playerRow([fourth], { initialSelectedIndex: 0 })]
  });
});

test('newly appended recommendations complete the last filtered row of the previous page', () => {
  const contents = [playerRow([kept, blocked, finished])];
  const data = { contents };
  class View {
    refresh() { return { nextState: this.state }; }
  }
  const view = Object.assign(new View(), { props: { data } });
  let frame;
  const { config, window } = preload({
    location: { hash: '#/watch?v=aaaaaaaaaaa' },
    document: { querySelector: () => ({ __instance: view }) },
    requestAnimationFrame(fn) { frame = fn; }
  });
  config.hideWatchedVideos = true;
  window.ytInitialData = { contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: data } } } };
  const more = ['ddddddddddd', 'eeeeeeeeeee', 'fffffffffff'].map(id => tile(id));
  const page = { contents: [playerRow([...more])] };
  window.ytInitialData = { continuationContents: { sectionListContinuation: page } };
  contents.push(...page.contents);
  frame?.();
  assert.deepEqual(contents, [playerRow([kept, ...more.slice(0, 2)]), playerRow([more[2]])]);
  assert.equal(data.version, 1);
});

test('player rows stay separate from the queue, titled shelves, carousels and unrelated feeds', () => {
  const { config, parse, window } = preload({ location: { hash: '#/watch?v=aaaaaaaaaaa' } });
  const first = playerRow([kept, blocked]);
  const last = playerRow([tile('ddddddddddd')]);
  const rows = [first, last];
  const page = { continuationContents: { sectionListContinuation: { contents: rows } } };
  config.enableAiSList = false;
  assert.deepEqual(parse(page), page);
  config.enableAiSList = true;
  for (const boundary of [
    playerRow([kept], {}, { ytafVideoQueueShelf: true }),
    playerRow([kept], {}, { headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'More' } } } }),
    playerRow([kept], { continuations: [{ nextContinuationData: { continuation: 'row' } }] }),
    playerRow([{ continuationItemRenderer: {} }]),
    playerRow([kept], { visibleItemCount: 2 }),
    playerRow([kept, kept, kept, kept]),
    shelf([kept])
  ]) {
    const pivot = { sectionListRenderer: { contents: [first, boundary, last] } };
    const result = parse({ contents: { singleColumnWatchNextResults: { pivot } } });
    assert.deepEqual(result.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents,
      [playerRow([kept]), boundary, last]);
  }
  window.location.hash = '#/';
  assert.deepEqual(parse(page).continuationContents.sectionListContinuation.contents, [playerRow([kept]), last]);
});

test('pagination of watch recommendations excludes watched cards and preserves playlist updates', () => {
  const { config, parse } = preload({ location: { hash: '#/watch?v=aaaaaaaaaaa' } });
  config.hideWatchedVideos = true;
  for (const type of ['horizontalListContinuation', 'sectionListContinuation', 'playlistPanelContinuation']) {
    const page = { continuationContents: { [type]: { items: [finished, kept] } } };
    assert.deepEqual(parse(page).continuationContents[type].items,
      type === 'playlistPanelContinuation' ? [finished, kept] : [kept]);
  }
});

test('guides, playback, playlists and non-feed metadata are left intact', () => {
  const { parse } = preload();
  const contents = [blocked, membersTile];
  for (const response of [
    { contents, guideRenderer: { items: [blocked] } },
    { contents, videoDetails: { channelId: listed } },
    { contents, streamingData: {} },
    { contents, playerResponse: { videoDetails: { channelId: listed } } },
    { contents: [
      { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_PLAYLIST', channelId: listed } },
      { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', channelId: listed } },
      { playlistPanelVideoRenderer: { shortBylineText: byline(listed) } },
      { playlistVideoRenderer: { channelId: listed } }
    ] },
    { contents: { tabs: contents, responseContext: { items: contents } } },
    { settings: { items: contents } }
  ]) assert.deepEqual(parse(response), response);
});

test('live settings keep AiSList, Shorts and ad blocking independent on subsequent pages', () => {
  const { config, parse } = preload();
  const ad = { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD', channelId: listed } };
  const short = { reelItemRenderer: { channelId: other } };
  const page = { continuationContents: { gridContinuation: {
    items: [blocked, ad, short, kept], selectedIndex: 3
  } } };
  const grid = () => parse(page).continuationContents.gridContinuation;
  assert.deepEqual(grid(), { items: [ad, short, kept], selectedIndex: 2 });
  config.enableShorts = false;
  config.enableAdBlock = true;
  assert.deepEqual(grid(), { items: [kept], selectedIndex: 0 });
  config.enableAiSList = false;
  assert.deepEqual(grid(), { items: [blocked, kept], selectedIndex: 1 });
  config.enableShorts = true;
  config.enableAdBlock = false;
  assert.deepEqual(parse(page), page);
});
