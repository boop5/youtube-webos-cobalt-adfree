// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { filterChannelActions } from '../src/channel-actions.mjs';
import { createVideoMenu } from '../src/video-menu.mjs';

const channelId = 'UC' + 'a'.repeat(22);
const browseEndpoint = { browseId: channelId, canonicalBaseUrl: '/channel/' + channelId };
const subscribe = { subscribeButtonRenderer: { channelId, subscribed: true } };
const close = { signalAction: { signal: 'CLOSE_POPUP' } };
const execute = (...commands) => ({ commandExecutorCommand: { commands } });
const go = { compactLinkRenderer: { title: { simpleText: 'Zum Kanal' },
  navigationEndpoint: execute(close, { browseEndpoint }) } };
const handoff = path => ({ handoffEndpoint: { handoffParams: {
  featureData: { ytcPurchaseData: { urlPath: 'https://www.youtube.com/channel/' + channelId + path } }
} } });
const purchase = execute({ logYpcFlowStartCommand: {} }, {
  authDeterminedCommand: { authenticatedCommand: handoff('/membership') }
});
const join = { compactLinkRenderer: { title: { simpleText: 'Mitglied werden' }, navigationEndpoint: purchase } };
const identifier = { tag: 'channel-actions-panel' };
const open = () => ({ clickTrackingParams: 'avatar', showEngagementPanelEndpoint: { identifier } });
const action = (type, button) => ({ type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_' + type, button });

test('TV watch requests enable native channel links without changing unrelated requests', () => {
  const source = readFileSync(new URL('../src/json-stringify-hook.js', import.meta.url), 'utf8');
  const stringify = vm.runInNewContext(source + '\nJSON.stringify');
  const request = () => ({ context: { client: { tvAppInfo: { watchPageInfo: {
    enableDirectToChannelPage: false, combineChannelSdEntrypoints: false
  } } } } });
  const data = request();
  assert.equal(stringify(data), JSON.stringify(request()));
  data.videoId = 'abcdefghijk';
  const info = JSON.parse(stringify(data)).context.client.tvAppInfo.watchPageInfo;
  assert.deepEqual(info, { enableDirectToChannelPage: true, combineChannelSdEntrypoints: false });
  const frozen = request();
  Object.freeze(frozen.context.client.tvAppInfo.watchPageInfo);
  frozen.videoId = data.videoId;
  assert.equal(stringify(frozen), JSON.stringify(frozen));
});

test('cached TV avatar goes directly to the channel, leaving Description and Subscribe in place', () => {
  const owner = { navigationEndpoint: open() };
  const avatar = action('CHANNEL_BUTTON', { videoOwnerRenderer: owner });
  const about = action('ABOUT_BUTTON', { buttonRenderer: { navigationEndpoint: open() } });
  const sponsor = action('SPONSORSHIPS', { sponsorshipsButtonViewModel: { subscriptionStateEntityKey: 'key' } });
  const sub = action('SUBSCRIBE', subscribe);
  const controls = { promotedActions: [avatar, about, sponsor, sub] };
  const section = { contents: [subscribe, join, go], selectedIndex: 2 };
  const description = { navigationEndpoint: open(), membershipButton: { buttonRenderer: {} } };
  const metadata = { navigationEndpoint: { browseEndpoint }, membershipButton: {}, subscribeButton: subscribe };
  const response = {
    contents: { singleColumnWatchNextResults: { results: { results: { contents: [
      { itemSectionRenderer: { contents: [{ videoMetadataRenderer: { owner: { videoOwnerRenderer: metadata } } }] } }
    ] } } } },
    transportControls: { transportControlsRenderer: controls },
    engagementPanels: [
      { engagementPanelSectionListRenderer: { content: { structuredDescriptionContentRenderer: { items: [
        { videoDescriptionChannelSectionRenderer: { channel: { videoOwnerRenderer: description } } }
      ] } } } },
      { engagementPanelSectionListRenderer: { identifier, content: { itemSectionRenderer: section } } }
    ]
  };
  filterChannelActions(response);
  filterChannelActions(response);
  assert.deepEqual(controls.promotedActions, [avatar, about, sub]);
  assert.deepEqual(owner.navigationEndpoint, { clickTrackingParams: 'avatar', browseEndpoint });
  assert.deepEqual(about.button.buttonRenderer.navigationEndpoint, open());
  assert.deepEqual(section, { contents: [subscribe, go], selectedIndex: 1 });
  assert.equal(go.compactLinkRenderer.navigationEndpoint.commandExecutorCommand.commands[0], close);
  assert.deepEqual(description, owner);
  assert.deepEqual(metadata, { navigationEndpoint: { browseEndpoint }, subscribeButton: subscribe });
});

test('missing channel destination keeps a usable menu without Join and ignores recommendations', () => {
  const owner = { navigationEndpoint: open() };
  const section = { contents: [subscribe, join, { compactLinkRenderer: {
    navigationEndpoint: { browseEndpoint: { browseId: 'FEsubscriptions' } }
  } }] };
  const response = {
    contents: { singleColumnWatchNextResults: { pivot: { items: [go] } } },
    transportControls: { transportControlsRenderer: { promotedActions: [
      action('CHANNEL_BUTTON', { videoOwnerRenderer: owner })
    ] } },
    engagementPanels: [{ engagementPanelSectionListRenderer: {
      panelIdentifier: identifier.tag, content: { itemSectionRenderer: section }
    } }]
  };
  filterChannelActions(response);
  assert.deepEqual(owner.navigationEndpoint, open());
  assert.equal(section.contents.length, 2);
  assert.ok(!section.contents.includes(join));
  section.contents.push(go, { compactLinkRenderer: { navigationEndpoint: {
    browseEndpoint: { browseId: 'UC' + 'b'.repeat(22) }
  } } });
  filterChannelActions(response);
  assert.deepEqual(owner.navigationEndpoint, open());
});

test('legacy overlay and existing direct navigation use only their own channel actions', () => {
  const menu = { items: [subscribe, join, go] };
  const content = { overlayPanelItemListRenderer: menu };
  const overlay = { overlayTwoPanelRenderer: { actionPanel: { overlayPanelRenderer: { content } } } };
  const owner = { navigationEndpoint: { openPopupAction: { popup: { overlaySectionRenderer: { overlay } } } } };
  const direct = { navigationEndpoint: { browseEndpoint: { ...browseEndpoint, params: 'existing' } } };
  const controls = { channelButton: { videoOwnerRenderer: owner },
    buttons: [action('CHANNEL_BUTTON', { videoOwnerRenderer: direct })],
    engagementActions: [action('SPONSORSHIPS', {}), action('SUBSCRIBE', subscribe)] };
  filterChannelActions({ transportControls: { transportControlsRenderer: controls } });
  assert.equal(owner.navigationEndpoint.browseEndpoint, browseEndpoint);
  assert.deepEqual(menu.items, [subscribe, go]);
  assert.equal(direct.navigationEndpoint.browseEndpoint.params, 'existing');
  assert.deepEqual(controls.engagementActions, [action('SUBSCRIBE', subscribe)]);
});

test('channel page removes only membership offers, independent of language and sign-in state', () => {
  const store = { buttonViewModel: { title: 'Store', onTap: { innertubeCommand: handoff('/store') } } };
  const offer = { buttonRenderer: { text: { simpleText: 'Rejoindre' }, navigationEndpoint: purchase } };
  const header = { title: { simpleText: 'Join' }, buttons: [subscribe, offer, store], selectedButtonIndex: 2 };
  const surface = { header: { channelHeaderRenderer: header } };
  filterChannelActions({ contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: surface } } } });
  assert.deepEqual(header.buttons, [subscribe, store]);
  assert.equal(header.selectedButtonIndex, 1);
  const other = { buttons: [{ buttonViewModel: { onTap: { innertubeCommand: handoff('/membership') } } }, store] };
  filterChannelActions({ continuationContents: { tvSurfaceContentContinuation: {
    header: { tvSurfaceHeaderRenderer: other }
  } } });
  assert.deepEqual(other.buttons, [store]);
});

test('a separately loaded panel keeps regular payment prompts and corrects focus after Join', () => {
  const prompt = eventTrigger => ({ compactLinkRenderer: { navigationEndpoint: {
    authDeterminedCommand: { unauthenticatedCommand: { authRequiredCommand: {
      identityActionContext: { eventTrigger }
    } } }
  } } });
  const other = prompt('ACCOUNT_EVENT_TRIGGER_PAYMENT');
  const section = { contents: [other, prompt('ACCOUNT_EVENT_TRIGGER_SPONSORSHIPS')], initialSelectedIndex: 1 };
  filterChannelActions({ content: { engagementPanelSectionListRenderer: {
    identifier, content: { itemSectionRenderer: section }
  } } });
  assert.deepEqual(section, { contents: [other], initialSelectedIndex: 0 });
});

test('video menu does not cache or restore membership offers when settings change', () => {
  const menu = createVideoMenu(key => key);
  const link = { menuNavigationItemRenderer: { navigationEndpoint: { browseEndpoint } } };
  const items = [link, { menuNavigationItemRenderer: { navigationEndpoint: purchase } },
    { listItemViewModel: { title: { content: 'Join' }, rendererContext: { commandContext: {
      onTap: { innertubeCommand: execute(close, handoff('/membership')) }
    } } } }];
  const add = {};
  menu.arrange(items, () => add, () => ({}));
  menu.refresh(items);
  assert.deepEqual(items, [add, link]);
  assert.ok(!menu.settings().some(row => row.label === 'Join'));
});

test('unrelated actions, videos and metadata are not matched by words in user content', () => {
  const response = {
    contents: { items: [{ videoRenderer: { title: { simpleText: 'Join' }, isMembersOnly: true } }] },
    engagementPanels: [{ engagementPanelSectionListRenderer: { identifier: { tag: 'live-chat' },
      content: { itemSectionRenderer: { contents: [{ compactLinkRenderer: { title: { simpleText: 'Join' } } }] } }
    } }],
    transportControls: { transportControlsRenderer: { buttons: null, promotedActions: {} } }
  };
  const expected = structuredClone(response);
  filterChannelActions(response);
  assert.deepEqual(response, expected);
});
