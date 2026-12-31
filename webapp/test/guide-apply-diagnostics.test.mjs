import { rememberChannel } from '../src/sponsorblock-policy.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as filters from '../src/shorts-response-filter.mjs';
import { filterSidebar, sidebarKey } from '../src/sidebar.mjs';
import { extendGuide, findCommandResolver } from '../src/video-queue.mjs';
import * as adFilters from '../src/ad-response-filter.mjs';
import { filterChannelActions } from '../src/channel-actions.mjs';
import { installMediaDiagnostics } from '../src/media-diagnostics.mjs';
import { stripSponsoredQrCodePopups } from '../src/sponsored-qr-code-block.mjs';
import {
  HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
  stripEndscreenCards
} from '../src/endscreen-cards-block.mjs';

const source = readFileSync(new URL('../src/adblock-preload.js', import.meta.url), 'utf8');

test('Discover preloads do not enter the queue, SponsorBlock or external title and thumbnail lookups', () => {
  const calls = [];
  const window = {
    __ytafVideoQueue: {
      isDiscoveryResponse: data => data.pending === true,
      filterResponse() { calls.push('queue'); }
    },
    __ytafDeArrowResponse() { calls.push('dearrow'); },
    __ytafOriginalTitlesResponse() { calls.push('titles'); }
  };
  const context = vm.createContext({
    ...filters, ...adFilters, filterChannelActions, filterSidebar, installMediaDiagnostics, HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
    rememberChannel() { calls.push('channel'); },
    configRead: key => ['enableShorts', 'enableDeArrow', 'enableOriginalVideoTitles'].includes(key),
    window, console: { info() {}, log() {}, warn: assert.fail }
  });
  vm.runInContext(source.slice(source.indexOf('if (!window.__ytafPreloadExecuted)')), context);
  vm.runInContext('JSON.parse(\'{"pending":true,"contents":{"tvBrowseRenderer":{}}}\')', context);
  assert.deepEqual(calls, []);
  vm.runInContext('JSON.parse(\'{"contents":{"tvBrowseRenderer":{}}}\')', context);
  assert.deepEqual(calls, ['channel', 'queue', 'dearrow', 'titles']);
});

test('guide changes rebuild the original, keeping Queue, startup endpoints and Shorts independent', () => {
  const config = { hiddenSidebarItems: ['subscriptions', 'account', 'settings'], enableShorts: false };
  const commands = [];
  const registry = Object.assign(function () {}, { instance: { resolveCommand(cmd) { commands.push(cmd); } } });
  const window = { _yttv: { registry }, __ytafVideoQueue: { filterResponse: data => extendGuide(data, key => key) } };
  const context = vm.createContext({
    ...filters, ...adFilters, filterChannelActions, filterSidebar, sidebarKey, findCommandResolver, rememberChannel,
    installMediaDiagnostics, HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
    configRead: key => config[key], window, console: { info() {}, log() {}, warn: assert.fail }
  });
  vm.runInContext(`
    const app = {
      receive(response) { this.render({guideResponse: response}); },
      render(state) { this.state = state; }
    };
    const document = { querySelector() { return {__instance: app}; } };
  `, context);
  vm.runInContext(source.slice(source.indexOf('if (!window.__ytafPreloadExecuted)')), context);
  const section = (...items) => ({ guideSectionRenderer: { items } });
  const entry = navigationEndpoint => ({ guideEntryRenderer: { navigationEndpoint } });
  context.input = JSON.stringify({
    topbar: section({ guideAccountEntryRenderer: { title: { simpleText: 'Private' } } }),
    items: [section(entry({ browseEndpoint: { browseId: 'FEtopics' } }), entry({ reelWatchEndpoint: {} }),
      entry({ browseEndpoint: { browseId: 'FEsubscriptions' } }))],
    footer: section(entry({ applicationSettingsEndpoint: {} }))
  });
  vm.runInContext('app.receive(JSON.parse(input))', context);
  const visible = () => {
    const data = vm.runInContext('app.state.guideResponse', context);
    return [data.topbar, ...data.items, data.footer].flatMap(s => s.guideSectionRenderer.items.map(sidebarKey));
  };
  assert.deepEqual(visible(), ['home', 'queue']);
  assert.ok(!JSON.stringify(window.__ytafSidebarEntries).includes('Private'));
  assert.equal(window.__ytafOpenHiddenStartupPage('subscriptions'), true);
  assert.equal(commands[0].browseEndpoint.browseId, 'FEsubscriptions');
  // A nested renderer from another response must not overwrite the cache.
  vm.runInContext('JSON.parse(\'{"other":{"guideEntryRenderer":{}}}\')', context);
  config.enableShorts = true;
  config.hiddenSidebarItems = ['queue'];
  window.__ytafApplyGuideState();
  assert.deepEqual(visible(), ['account', 'home', 'shorts', 'subscriptions', 'settings']);
  config.hiddenSidebarItems = [];
  window.__ytafApplyGuideState();
  assert.deepEqual(visible(), ['account', 'home', 'shorts', 'subscriptions', 'queue', 'settings']);
});

test('class constructor call site discovers J without invoking the constructor', () => {
  let enabled = true;
  const context = vm.createContext({
    ...filters,
    filterSidebar,
    ...adFilters,
    filterChannelActions,
    rememberChannel,
    installMediaDiagnostics,
    stripSponsoredQrCodePopups,
    HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
    stripEndscreenCards,
    configRead: () => enabled,
    window: {},
    console: { info() {}, log() {}, warn() {}, error() {} }
  });
  vm.runInContext(`
    class VUb {
      constructor(response) { this.J({guideResponse: response}); }
    }
    const app = {
      Z: VUb,
      calls: 0,
      J(state) { this.calls++; this.state = state; }
    };
    const document = {querySelector() {return {__instance: app};}};
  `, context);
  vm.runInContext(source.slice(source.indexOf('if (!window.__ytafPreloadExecuted)')), context);
  context.responseJson = JSON.stringify({
    items: [{ guideSectionRenderer: { items: [
      { guideEntryRenderer: { icon: { iconType: 'WHAT_TO_WATCH' } } },
      { guideEntryRenderer: { icon: { iconType: 'YOUTUBE_SHORTS_FILL_24' } } }
    ] } }]
  });
  vm.runInContext('JSON.parse(responseJson)', context);
  for (const allowShorts of [false, true, false]) {
    enabled = allowShorts;
    assert.equal(vm.runInContext('window.__ytafApplyGuideState()', context), 'success:Z->J');
    assert.equal(vm.runInContext('app.state.guideResponse.items[0].guideSectionRenderer.items.length', context), allowShorts ? 2 : 1);
  }
  assert.equal(vm.runInContext('app.calls', context), 3);
});

for (const failInCaller of [true, false]) {
  test(`guide failure reports target exception even when caller would throw: ${failInCaller}`, () => {
    const logs = [];
    const context = vm.createContext({
      ...filters,
      filterSidebar,
      ...adFilters,
      filterChannelActions,
      rememberChannel,
      installMediaDiagnostics,
      stripSponsoredQrCodePopups,
      HIDE_ENDSCREEN_CARDS_CONFIG_KEY,
      stripEndscreenCards,
      configRead: () => false,
      window: {},
      console: { info() {}, log() {}, warn() {}, error: (...args) => logs.push(args) },
      failInCaller
    });
    vm.runInContext(`
      const app = {
        Z(response) {
          if (failInCaller) throw new Error('missing caller context');
          this.J({guideResponse: response});
        },
        J(state) { throw new Error('missing renderer context'); }
      };
      const document = {querySelector() {return {__instance: app};}};
    `, context);
    vm.runInContext(source.slice(source.indexOf('if (!window.__ytafPreloadExecuted)')), context);
    vm.runInContext('JSON.parse(\'{"items":[{"guideSectionRenderer":{"items":[]}}]}\')', context);
    const result = vm.runInContext('window.__ytafApplyGuideState()', context);
    assert.equal(result, 'handler-threw:Z->J');
    assert.ok(logs.some(([, error]) => error?.message === 'missing renderer context'));
  });
}
