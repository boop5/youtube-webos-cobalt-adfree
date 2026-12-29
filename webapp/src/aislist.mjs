// SPDX-License-Identifier: GPL-3.0-only
const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;
const CARD_TYPES = new Set([
  'TILE_CONTENT_TYPE_VIDEO', 'TILE_CONTENT_TYPE_SHORT', 'TILE_CONTENT_TYPE_SHORTS',
  'TILE_CONTENT_TYPE_CHANNEL', 'LOCKUP_CONTENT_TYPE_VIDEO', 'LOCKUP_CONTENT_TYPE_SHORT',
  'LOCKUP_CONTENT_TYPE_SHORTS', 'LOCKUP_CONTENT_TYPE_CHANNEL'
]);

function validChannel(id) {
  return typeof id === 'string' && CHANNEL_ID.test(id);
}

export function channelFromUrl(url) {
  if (typeof url !== 'string') return null;
  const match = /^(?:https:\/\/(?:www\.)?youtube\.com)?\/(?:channel\/(UC[\w-]{22})|(@[^/?#]+))\/?(?:[?#].*)?$/.exec(url);
  if (!match) return null;
  if (match[1]) return match[1];
  try {
    const handle = decodeURIComponent(match[2]);
    return /[/?#\s]/.test(handle) ? null : handle;
  } catch {
    return null;
  }
}

// Read only owner metadata and channel actions. A title, description, or
// suggested video in another part of the response can name an unrelated channel.
function ownerLink(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 12) return null;
  if (validChannel(node.channelId)) return node.channelId;
  const browse = node.browseEndpoint;
  if (validChannel(browse?.browseId)) return browse.browseId;
  const url = browse?.canonicalBaseUrl || node.commandMetadata?.webCommandMetadata?.url;
  const link = channelFromUrl(url);
  if (link) return link;
  for (const key of Object.keys(node)) {
    if (key === 'title' || key === 'description' || key === 'thumbnail') continue;
    const value = node[key];
    if (value && typeof value === 'object') {
      const owner = ownerLink(value, depth + 1);
      if (owner) return owner;
    }
  }
  return null;
}

function cardOwner(card) {
  if (validChannel(card.channelId)) return card.channelId;
  if (validChannel(card.contentId)) return card.contentId;
  const metadata = card.metadata;
  const context = card.rendererContext?.commandContext;
  return ownerLink(card.ownerText) || ownerLink(card.shortBylineText) ||
    ownerLink(card.longBylineText) || ownerLink(card.channelThumbnailSupportedRenderers) ||
    ownerLink(metadata?.tileMetadataRenderer?.lines) ||
    ownerLink(metadata?.lockupMetadataViewModel) ||
    ownerLink(card.onSelectCommand) || ownerLink(card.navigationEndpoint) ||
    ownerLink(context?.onTap) || ownerLink(card.onLongPressCommand) ||
    ownerLink(context?.onLongPress) || ownerLink(card.menu);
}

function videoIdOf(card) {
  const tap = card.rendererContext?.commandContext?.onTap || card.onTap;
  const command = card.onSelectCommand || card.navigationEndpoint || tap?.innertubeCommand || tap;
  const id = card.videoId || card.contentId || command?.watchEndpoint?.videoId ||
    command?.reelWatchEndpoint?.videoId;
  return typeof id === 'string' && VIDEO_ID.test(id) ? id : null;
}

// Keep decisions only for this session. The handle index arrives with the UI
// bundle, after the early channel-ID pass has already filtered initial data.
export function createAiSList(isListedId) {
  const owners = new Map();
  let isListedHandle;

  function check(owner) {
    if (!owner) return undefined;
    return validChannel(owner) ? isListedId(owner) : isListedHandle?.(owner);
  }

  function remember(videoId, owner) {
    if (!owner) return undefined;
    const blocked = check(owner);
    if (videoId) {
      // Handles from early HTML can only be checked once the main bundle loads.
      owners.set(videoId, blocked === undefined ? owner : blocked);
      if (owners.size > 1000) owners.delete(owners.keys().next().value);
    }
    return blocked;
  }

  function decision(videoId) {
    const entry = owners.get(videoId);
    return typeof entry === 'string' ? remember(videoId, entry) : entry;
  }

  function removeCard(entry) {
    const item = entry?.richItemRenderer?.content || entry;
    if (!item) return false;
    const card = item.tileRenderer || item.lockupViewModel || item.videoRenderer ||
      item.gridVideoRenderer || item.compactVideoRenderer || item.channelRenderer ||
      item.gridChannelRenderer || item.shortsLockupViewModel || item.reelItemRenderer;
    if (!card || (card.contentType && !CARD_TYPES.has(card.contentType))) return false;
    const videoId = videoIdOf(card);
    const owner = cardOwner(card);
    if (owner) return remember(videoId, owner) === true;
    return decision(videoId) === true;
  }

  return {
    removeCard,
    setHandleMatcher(matcher) { isListedHandle = matcher; },
    decision,
    resolve(videoId, authorUrl) {
      if (!owners.has(videoId)) remember(videoId, channelFromUrl(authorUrl));
      return decision(videoId);
    }
  };
}
