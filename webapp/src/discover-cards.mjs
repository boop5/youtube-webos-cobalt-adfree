// SPDX-License-Identifier: GPL-3.0-only
import { hasExplicitAdMetadata } from './ad-response-filter.mjs';
import { cardOwner } from './aislist.mjs';
import { isShortsResponseEntry } from './shorts-response-filter.mjs';
import { cardInfo } from './video-queue.mjs';

// Follow feed containers only. In particular, never turn a card buried in a
// menu, autoplay command, account header or player overlay into a suggestion.
const containers = new Set([
  'contents', 'content', 'items', 'tvBrowseRenderer', 'tvSurfaceContentRenderer',
  'twoColumnRenderer', 'rightColumn', 'sectionListRenderer', 'itemSectionRenderer',
  'shelfRenderer', 'clusterShelfRenderer', 'clusters', 'horizontalListRenderer',
  'verticalListRenderer', 'gridRenderer', 'pivot',
  'continuationContents', 'tvSurfaceContentContinuation', 'gridContinuation',
  'horizontalListContinuation', 'sectionListContinuation', 'itemSectionContinuation',
  'onResponseReceivedActions', 'onResponseReceivedEndpoints', 'onResponseReceivedCommands',
  'appendContinuationItemsAction', 'reloadContinuationItemsCommand', 'continuationItems'
]);

function nextToken(node) {
  const next = Array.isArray(node.continuations) &&
    node.continuations.find(item => item?.nextContinuationData?.continuation);
  const token = next?.nextContinuationData?.continuation ||
    node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
  return typeof token === 'string' && token ? token : null;
}

function watched(overlays) {
  return Array.isArray(overlays) && overlays.some(item =>
    item?.thumbnailOverlayResumePlaybackRenderer?.percentDurationWatched > 0 ||
    item?.thumbnailBottomOverlayViewModel?.progressBar?.thumbnailOverlayProgressBarViewModel?.startPercent > 0);
}

function thumbnailUrl(images) {
  if (!Array.isArray(images)) return;
  const valid = images.filter(item => typeof item?.url === 'string' &&
    /^https:\/\/i\d*\.ytimg\.com\/[^\s"'()\\]+$/.test(item.url));
  return (valid.find(image => image.width >= 320) || valid[valid.length - 1])?.url;
}

function readPage(root, history, allow) {
  const items = [];
  const seen = new Set();
  let continuation = null;
  function visit(node, depth) {
    if (!node || typeof node !== 'object' || depth > 24) return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, depth + 1);
      return;
    }
    if (node.shelfRenderer?.ytafVideoQueueShelf || isShortsResponseEntry(node)) return;
    const item = node.richItemRenderer?.content || node;
    const card = item.tileRenderer || item.lockupViewModel;
    if (card) {
      const info = cardInfo(item);
      if (!info || typeof info.title !== 'string' || seen.has(info.id) || hasExplicitAdMetadata(node)) return;
      const overlays = card.header?.tileHeaderRenderer?.thumbnailOverlays ||
        card.contentImage?.thumbnailViewModel?.overlays;
      if ((overlays && !Array.isArray(overlays)) || (!history && watched(overlays))) return;
      if (allow && !allow(node)) return;
      const video = { id: info.id, title: info.title, ...info.details() };
      const owner = cardOwner(card);
      const thumbnail = thumbnailUrl(info.thumbnail?.thumbnails);
      if (owner) video.channelId = owner;
      if (thumbnail) video.thumbnail = thumbnail;
      seen.add(info.id);
      items.push(video);
      return;
    }
    // A continuation can exist even if no playable videos survived filtering.
    if (history && !continuation) continuation = nextToken(node);
    for (const key of Object.keys(node)) {
      if (containers.has(key)) visit(node[key], depth + 1);
    }
  }
  visit(root, 0);
  return { items, continuation };
}

export function readHistory(response, allow) {
  return readPage(response, true, allow);
}

export function readSuggestions(response, allow) {
  return readPage(response?.contents?.singleColumnWatchNextResults?.pivot, false, allow).items;
}

export function readSubscriptions(response, allow) {
  return readPage(response, false, allow).items;
}
