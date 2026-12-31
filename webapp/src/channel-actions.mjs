// SPDX-License-Identifier: GPL-3.0-only
import { findMenuCommand, isMembershipCommand, menuCommandOf } from './video-menu.mjs';

const CHANNEL_PANEL = 'channel-actions-panel';
const CHANNEL_ID = /^UC[\w-]{22}$/;
const list = value => Array.isArray(value) ? value : [];

function commandOf(item) {
  const button = item?.compactLinkRenderer || item?.buttonRenderer || item?.buttonViewModel;
  return button?.navigationEndpoint || button?.serviceEndpoint || button?.command ||
    button?.onTap?.innertubeCommand || menuCommandOf(item);
}

function isMembershipAction(entry) {
  const item = entry?.button || entry;
  return entry?.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPONSORSHIPS' ||
    item?.sponsorshipsButtonViewModel || isMembershipCommand(commandOf(item));
}

// Remove the action before the TV builds its remote-control focus order.
function removeOffers(owner, key) {
  const items = list(owner?.[key]);
  for (let i = items.length - 1; i >= 0; i--) {
    if (!isMembershipAction(items[i])) continue;
    items.splice(i, 1);
    for (const index of ['selectedIndex', 'initialSelectedIndex', 'selectedButtonIndex']) {
      const current = owner[index];
      if (Number.isInteger(current) && current >= i) {
        owner[index] = Math.max(0, Math.min(current > i ? current - 1 : current, items.length - 1));
      }
    }
  }
  return items;
}

function channelDestination(items) {
  let destination;
  for (const item of items) {
    // The menu normally closes the panel first. Only the channel browse
    // endpoint belongs on the avatar, including its canonical channel URL.
    const go = findMenuCommand(commandOf(item), cmd => CHANNEL_ID.test(cmd.browseEndpoint?.browseId));
    if (!go) continue;
    if (destination && destination.browseId !== go.browseEndpoint.browseId) return;
    destination = go.browseEndpoint;
  }
  return destination;
}

function updateOwner(owner, destination) {
  if (!owner) return;
  delete owner.membershipButton;
  const endpoint = owner.navigationEndpoint;
  if (!endpoint || endpoint.browseEndpoint) return;
  if (endpoint.showEngagementPanelEndpoint?.identifier?.tag === CHANNEL_PANEL) {
    if (!destination) return;
    delete endpoint.showEngagementPanelEndpoint;
  } else if (endpoint.openPopupAction) {
    // Older TV clients embed the channel menu in the avatar command.
    const overlay = endpoint.openPopupAction.popup?.overlaySectionRenderer?.overlay;
    const content = overlay?.overlayTwoPanelRenderer?.actionPanel?.overlayPanelRenderer?.content;
    destination = channelDestination(removeOffers(content?.overlayPanelItemListRenderer, 'items'));
    if (!destination) return;
    delete endpoint.openPopupAction;
  } else {
    return;
  }
  endpoint.browseEndpoint = destination;
}

function filterPanel(panel) {
  if ((panel?.identifier?.tag || panel?.panelIdentifier) !== CHANNEL_PANEL) return;
  const items = removeOffers(panel.content?.itemSectionRenderer, 'contents');
  const rows = removeOffers(panel.content?.listViewModel, 'listItems');
  return channelDestination(items) || channelDestination(rows);
}

function filterHeader(header) {
  const channel = header?.channelHeaderRenderer || header?.tvSurfaceHeaderRenderer;
  if (!Array.isArray(channel?.buttons) || !channel.buttons.length) return;
  if (!removeOffers(channel, 'buttons').length) delete channel.buttons;
}

function filterDescription(panel, destination) {
  const rows = panel?.content?.structuredDescriptionContentRenderer?.items;
  for (const row of list(rows)) {
    updateOwner(row?.videoDescriptionChannelSectionRenderer?.channel?.videoOwnerRenderer, destination);
  }
}

export function filterChannelActions(response) {
  filterHeader(response.contents?.tvBrowseRenderer?.content?.tvSurfaceContentRenderer?.header);
  filterHeader(response.continuationContents?.tvSurfaceContentContinuation?.header);
  const standalone = response.content?.engagementPanelSectionListRenderer;
  const controls = response.transportControls?.transportControlsRenderer;
  const results = response.contents?.singleColumnWatchNextResults?.results?.results?.contents;
  if (!controls && !results && !standalone && !response.engagementPanels) return;

  // Early and cached responses can still contain the panel. Never infer the
  // destination from a recommended video, the queue or a previous response.
  const panels = list(response.engagementPanels);
  let destination = filterPanel(standalone);
  for (const entry of panels) {
    destination = filterPanel(entry?.engagementPanelSectionListRenderer) || destination;
  }

  if (controls) {
    updateOwner(controls.channelButton?.videoOwnerRenderer, destination);
    for (const key of ['promotedActions', 'engagementActions', 'buttons', 'settingActions']) {
      for (const action of removeOffers(controls, key)) {
        if (action?.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_CHANNEL_BUTTON') {
          updateOwner(action.button?.videoOwnerRenderer, destination);
        }
      }
    }
  }

  if (standalone) filterDescription(standalone, destination);
  for (const entry of panels) filterDescription(entry?.engagementPanelSectionListRenderer, destination);
  for (const section of list(results)) {
    for (const item of list(section?.itemSectionRenderer?.contents)) {
      updateOwner(item?.videoMetadataRenderer?.owner?.videoOwnerRenderer, destination);
    }
  }
}
