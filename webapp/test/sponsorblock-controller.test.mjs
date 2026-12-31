import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as policy from '../src/sponsorblock-policy.mjs';
import * as request from '../src/sponsorblock-request.mjs';
import { getSponsorBlockSkipTarget } from '../src/sponsorblock-skip-target.mjs';

const source = readFileSync(new URL('../src/sponsorblock.js', import.meta.url), 'utf8');
const channelId = 'UC' + 'x'.repeat(22);
function setup(action = 'ask') {
  const hints = [];
  const video = {currentTime: 11, duration: 100, paused: false, seeking: false, playbackRate: 1};
  const config = {enableSponsorBlock: true, sponsorBlockActions: {sponsor: action}, sponsorBlockExcludedChannels: []};
  const window = { location: {hash: '#/watch?v=abcdefghijk'}, clearTimeout() {}, setTimeout: () => 1,
    ytInitialPlayerResponse: {videoDetails: {videoId: 'abcdefghijk',channelId}} };
  const document = { body: {classList: {contains: key => key === 'WEB_PAGE_TYPE_WATCH'},
    appendChild(node) { hints.push(node); node.parentNode = this; },
    removeChild(node) { hints.splice(hints.indexOf(node),1); node.parentNode = null; }},
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement() { return {style: {}, addEventListener(type, cb) {this[type] = cb;}}; } };
  const ctx = vm.createContext({...policy, window, document, Date, getSponsorBlockSkipTarget,
    configRead: name => config[name], showNotification() {},
    text: (_, key) => ({askSkip: 'OK · {category}', undoSkip: '{category} skipped · OK to undo'})[key] || key,
    categoryConfig: {sponsor: 'legacySponsor'}, categoryColors: {}, isNativeBackgroundOverlayActive: () => false});
  vm.runInContext(source.slice(source.indexOf('function categoryLabel'), source.indexOf('function getVideoDuration')) +
    source.slice(source.indexOf('class SponsorBlockController')) +
    '\nthis.controller = new SponsorBlockController();', ctx);
  const controller = ctx.controller;
  Object.assign(controller, {video, videoID:'abcdefghijk', segments:[{category:'sponsor',segment:[10,20]}]});
  return {controller, video, config, hints, window, ctx};
}

test('ask hint leaves playback untouched until OK, then offers to undo that skip', () => {
  const {controller, video, hints} = setup();
  controller.scheduleSkip();
  assert.equal(video.currentTime,11);
  assert.equal(hints.length,1);
  controller.scheduleSkip();
  assert.equal(hints.length,1);
  assert.equal(controller.confirmPrompt(),true);
  assert.equal(video.currentTime,20);
  assert.equal(hints.length,1);
  assert.equal(hints[0].textContent, 'sponsor skipped · OK to undo');
  assert.equal(controller.confirmPrompt(),true);
  assert.equal(video.currentTime,11);
  assert.equal(hints.length,0);
  assert.equal(controller.confirmPrompt(),false);
});

test('OK after an automatic skip replays from the precise skip position without another skip', () => {
  const {controller, video, hints} = setup('auto');
  video.currentTime = 11.375;
  controller.scheduleSkip();
  assert.equal(video.currentTime, 20);
  assert.equal(hints.length, 1);
  assert.equal(hints[0].textContent, 'sponsor skipped · OK to undo');
  video.currentTime = 21;
  assert.equal(controller.confirmPrompt(), true);
  controller.scheduleSkip();
  assert.equal(video.currentTime, 11.375);
  assert.equal(hints.length, 0);
  assert.equal(controller.confirmPrompt(), false);
});

test('undo replays overlapping segments, leaving later segments and the manual shortcut active', () => {
  const {controller, video, hints} = setup('auto');
  controller.segments.push({category: 'sponsor', segment: [13, 16]}, {category: 'sponsor', segment: [32, 38]});
  controller.scheduleSkip();
  assert.equal(controller.manualSkipOrHighlight(), 'none');
  assert.equal(video.currentTime, 20);
  assert.equal(controller.confirmPrompt(), true);
  video.currentTime = 14;
  controller.scheduleSkip();
  assert.equal(video.currentTime, 14);
  assert.equal(hints.length, 0);
  assert.equal(controller.manualSkipOrHighlight(), 'skipped');
  assert.equal(video.currentTime, 20);
  video.currentTime = 32;
  controller.scheduleSkip();
  assert.equal(video.currentTime, 38);
  assert.equal(controller.confirmPrompt(), true);
  assert.equal(video.currentTime, 32);
});

test('only the latest undo stays visible for five seconds and ignores stale pointer clicks', t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout']});
  const {controller, video, hints, window} = setup('auto');
  Object.assign(window, {setTimeout, clearTimeout});
  controller.segments.push({category: 'sponsor', segment: [22, 30]});
  controller.scheduleSkip();
  const previous = hints[0];
  t.mock.timers.tick(2000);
  video.currentTime = 22;
  controller.scheduleSkip();
  assert.equal(video.currentTime, 30);
  previous.click({preventDefault() {}, stopPropagation() {}});
  assert.equal(video.currentTime, 30);
  t.mock.timers.tick(4999);
  assert.equal(hints.length, 1);
  t.mock.timers.tick(1);
  assert.equal(hints.length, 0);
  assert.equal(controller.confirmPrompt(), false);
  assert.equal(video.currentTime, 30);
});

test('the skip’s own seek keeps undo usable but navigation, a different seek and overlays cancel it', () => {
  const {controller, video, hints} = setup('auto');
  controller.scheduleSkip();
  video.seeking = true;
  controller.scheduleSkip();
  assert.equal(hints.length, 1);
  hints[0].click({preventDefault() {}, stopPropagation() {}});
  assert.equal(video.currentTime, 11);
  assert.equal(hints.length, 0);

  const slowSeek = setup('auto');
  slowSeek.controller.scheduleSkip();
  slowSeek.video.seeking = true;
  slowSeek.video.currentTime = 11;
  slowSeek.controller.scheduleSkip();
  slowSeek.video.currentTime = 20;
  slowSeek.video.seeking = false;
  assert.equal(slowSeek.controller.confirmPrompt(), true);
  assert.equal(slowSeek.video.currentTime, 11);

  for (const change of [
    ({window}) => { window.location.hash = '#/watch?v=lmnopqrstuv'; },
    ({video}) => { video.isConnected = false; },
    ({video}) => { video.ended = true; },
    ({video}) => { video.seeking = true; video.currentTime = 45; },
    ({config}) => { config.enableSponsorBlock = false; },
    ({controller}) => { controller.promptUiBlocked = true; },
    ({ctx}) => { ctx.isNativeBackgroundOverlayActive = () => true; },
    ({ctx}) => { ctx.document.hidden = true; },
    ({ctx}) => { ctx.document.querySelector = selector => selector.includes('.ytaf-queue-panel') ? {} : null; }
  ]) {
    const player = setup('auto');
    player.controller.scheduleSkip();
    change(player);
    const position = player.video.currentTime;
    player.controller.scheduleSkip();
    assert.equal(player.hints.length, 0, String(change));
    assert.equal(player.controller.confirmPrompt(), false);
    assert.equal(player.video.currentTime, position);
  }
});

test('visible player controls own OK even if they appear after the skip', () => {
  const {controller, video, hints, ctx, window} = setup('auto');
  controller.scheduleSkip();
  const control = {getClientRects: () => [{}], getAttribute: () => null};
  ctx.document.querySelectorAll = selector => selector.includes('ytlr-player-controls') ? [control] : [];
  window.getComputedStyle = () => ({display: 'block', visibility: 'visible', opacity: '1'});
  assert.equal(controller.confirmPrompt(), false);
  assert.equal(video.currentTime, 20);
  assert.equal(hints.length, 0);
});

test('ignoring a hint never seeks; stale OK on a new video is rejected', () => {
  const a = setup();
  a.controller.scheduleSkip();
  a.video.currentTime=21;
  a.controller.scheduleSkip();
  assert.equal(a.hints.length,0);
  assert.equal(a.controller.confirmPrompt(),false);
  assert.equal(a.video.currentTime,21);
  const b = setup();
  b.controller.scheduleSkip();
  b.window.location.hash = '#/watch?v=lmnopqrstuv';
  assert.equal(b.controller.confirmPrompt(),false);
  assert.equal(b.video.currentTime,11);
});

test('auto mode skips, marker and off modes do not, and exceptions override both skip modes', () => {
  for (const action of ['auto','markers','off']) {
    const {controller, video, hints} = setup(action);
    controller.scheduleSkip();
    assert.equal(video.currentTime, action === 'auto' ? 20 : 11);
    assert.equal(hints.length,action === 'auto' ? 1 : 0);
  }
  for (const action of ['auto','ask']) {
    const {controller, video, config, hints} = setup(action);
    config.sponsorBlockExcludedChannels = [{id:channelId,name:'Excluded'}];
    controller.scheduleSkip();
    assert.equal(video.currentTime,11);
    assert.equal(hints.length,0);
  }
});

test('no prompt intercepts OK while the settings menu is open or during seeking', () => {
  const {controller, video, hints} = setup();
  controller.promptUiBlocked = true;
  controller.scheduleSkip();
  assert.equal(hints.length,0);
  controller.promptUiBlocked = false;
  controller.scheduleSkip();
  assert.equal(hints.length,1);
  video.seeking = true;
  assert.equal(controller.confirmPrompt(),false);
  assert.equal(video.currentTime,11);
});

test('manualSkipOrHighlight skips segment in markers mode, confirms prompts, jumps to highlight, and returns none when nothing to skip', () => {
  const markers = setup('markers');
  markers.config.sponsorBlockExcludedChannels = [{id:channelId,name:'Excluded'}];
  assert.equal(markers.controller.manualSkipOrHighlight(), 'skipped');
  assert.equal(markers.video.currentTime, 20);

  const ask = setup('ask');
  ask.controller.scheduleSkip();
  assert.equal(ask.hints.length, 1);
  assert.equal(ask.controller.manualSkipOrHighlight(), 'skipped');
  assert.equal(ask.video.currentTime, 20);
  assert.equal(ask.hints[0].textContent, 'sponsor skipped · OK to undo');

  const hl = setup('auto');
  hl.video.currentTime = 5;
  hl.controller.highlightTime = 42.5;
  assert.equal(hl.controller.manualSkipOrHighlight(), 'highlight');
  assert.equal(hl.video.currentTime, 42.5);
  assert.equal(hl.controller.manualSkipOrHighlight(), 'none');

  const empty = setup('auto');
  empty.video.currentTime = 5;
  empty.controller.highlightTime = null;
  assert.equal(empty.controller.manualSkipOrHighlight(), 'none');
  assert.equal(empty.video.currentTime, 5);

  // Outside an active playback session, return false without showing a toast.
  empty.video.ended = true;
  assert.equal(empty.controller.manualSkipOrHighlight(), false);
});

test('start registers hashchange, yt-navigate-finish, config, and UI visibility listeners and destroy removes them cleanly', () => {
  const winListeners = [];
  const docListeners = [];
  const track = (list) => ({
    addEventListener(type, fn, capture = false) {
      list.push({ type, fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const idx = list.findIndex(
        (entry) => entry.type === type && entry.fn === fn && entry.capture === Boolean(capture)
      );
      if (idx >= 0) list.splice(idx, 1);
    }
  });

  const config = { enableSponsorBlock: false, sponsorBlockActions: {}, sponsorBlockExcludedChannels: [] };
  const windowMock = {
    ...track(winListeners),
    location: { hash: '#/browse' },
    clearTimeout() {},
    setTimeout: () => 1,
    clearInterval() {},
    setInterval: () => 1,
    cancelAnimationFrame() {},
    requestAnimationFrame: () => 1
  };
  const documentMock = {
    ...track(docListeners),
    body: { classList: { contains: () => false } },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };

  const ctx = vm.createContext({
    ...policy,
    window: windowMock,
    document: documentMock,
    getSponsorBlockSkipTarget,
    configRead: (name) => config[name],
    showNotification() {},
    text: (_, key) => key,
    categoryConfig: { sponsor: 'legacySponsor' },
    categoryColors: {},
    isNativeBackgroundOverlayActive: () => false
  });
  vm.runInContext(
    source.slice(source.indexOf('function categoryLabel'), source.indexOf('function getVideoDuration')) +
      source.slice(source.indexOf('class SponsorBlockController')) +
      '\nthis.controller = new SponsorBlockController();',
    ctx
  );

  const controller = ctx.controller;
  controller.start();

  assert.equal(winListeners.length, 1);
  assert.equal(winListeners[0].type, 'hashchange');
  assert.equal(winListeners[0].capture, true);

  assert.deepEqual(
    docListeners.map(({ type, capture }) => ({ type, capture })),
    [
      { type: 'yt-navigate-finish', capture: true },
      { type: 'ytaf-config-changed', capture: true },
      { type: 'ytaf-ui-visibility-changed', capture: false }
    ]
  );

  // Verify the UI visibility listener actually toggles promptUiBlocked before destroy().
  const uiVisEntry = docListeners.find((entry) => entry.type === 'ytaf-ui-visibility-changed');
  uiVisEntry.fn({ detail: { open: true } });
  assert.equal(controller.promptUiBlocked, true);
  uiVisEntry.fn({ detail: { open: false } });
  assert.equal(controller.promptUiBlocked, false);

  controller.destroy();

  assert.equal(winListeners.length, 0);
  assert.equal(docListeners.length, 0);
  assert.equal(controller.hashChangeHandler, null);
  assert.equal(controller.navigateFinishHandler, null);
  assert.equal(controller.configChangeHandler, null);
  assert.equal(controller.uiVisibilityChangeHandler, null);
});

test('loadVideo requests by hash prefix and keeps only its own segments', () => {
  const {controller, ctx} = setup('auto');
  let url = '';
  let respond;
  Object.assign(ctx, {
    categories: ['sponsor'],
    sponsorblockAPI: 'https://example.test/api',
    skipSegmentsUrl: request.skipSegmentsUrl,
    segmentsForVideo: request.segmentsForVideo,
    requestJSON(requestUrl, onSuccess) { url = requestUrl; respond = onSuccess; },
    normalizeSegments: results => results,
    extractHighlightTime: () => null
  });
  controller.attachVideo = () => {};
  controller.scheduleSkip = () => {};
  controller.observePlayerUI = () => {};
  controller.loadVideo('abcdefghijk');
  assert.match(url, /\/skipSegments\/[0-9a-f]{4}\?/);
  assert.equal(url.includes('abcdefghijk'), false);
  const own = [{category: 'sponsor', segment: [1, 2]}];
  respond([{videoID: 'zzzzzzzzzzz', segments: [{category: 'sponsor', segment: [5, 6]}]},
    {videoID: 'abcdefghijk', segments: own}], 200);
  assert.equal(controller.segments, own);
  assert.equal(controller.fetchStatus, 'segments-loaded');
  assert.equal(controller.lastBody.includes('zzzzzzzzzzz'), false);
});
