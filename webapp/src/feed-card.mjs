// SPDX-License-Identifier: GPL-3.0-only
const VIDEO_TYPES = new Set([
  'TILE_CONTENT_TYPE_VIDEO', 'TILE_CONTENT_TYPE_SHORT', 'TILE_CONTENT_TYPE_SHORTS',
  'LOCKUP_CONTENT_TYPE_VIDEO', 'LOCKUP_CONTENT_TYPE_SHORT', 'LOCKUP_CONTENT_TYPE_SHORTS'
]);

// Restricted TV videos can lack a watch endpoint. Use the renderer and its
// content type so that a playlist or channel with similar badges stays intact.
export function feedCard(entry, includeChannels = false) {
  const item = entry?.richItemRenderer?.content || entry;
  if (!item) return null;
  const card = item.tileRenderer || item.lockupViewModel || item.videoRenderer ||
    item.gridVideoRenderer || item.compactVideoRenderer || item.shortsLockupViewModel ||
    item.reelItemRenderer || (includeChannels && (item.channelRenderer || item.gridChannelRenderer));
  if (!card) return null;
  const type = card.contentType;
  if (!type || VIDEO_TYPES.has(type)) return card;
  if (includeChannels && (type === 'TILE_CONTENT_TYPE_CHANNEL' || type === 'LOCKUP_CONTENT_TYPE_CHANNEL')) {
    return card;
  }
  return null;
}

const MEMBERS_STYLE = /^(?:METADATA_|THUMBNAIL_OVERLAY_)?BADGE(?:_STYLE(?:_TYPE)?)?_MEMBERS_ONLY$/;
const MEMBERS_LABEL = /^(?:members[ -]only|nur für (?:kanal)?mitglieder)$/i;
const EARLY_ACCESS_LABEL = /^(?:members first|zuerst für (?:kanal)?mitglieder|für mitglieder zuerst)$/i;

function membersBadge(badge) {
  const text = badge.label || badge.text || badge.accessibilityText;
  const value = typeof text === 'string' ? text : text?.simpleText || text?.content ||
    (Array.isArray(text?.runs) && text.runs.map(run => run?.text).join(''));
  const label = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  // YouTube can reuse the members-only style for early access.
  if (EARLY_ACCESS_LABEL.test(label)) return false;
  return MEMBERS_STYLE.test(badge.badgeStyle || badge.style) || MEMBERS_LABEL.test(label);
}

// Follow only visual badge containers. Titles, owner badges, menus and
// commands (including previews of other videos) say nothing about access.
const BADGE_CONTAINERS = new Set([
  'badge', 'badges', 'metadata', 'tileMetadataRenderer', 'lines', 'lineRenderer',
  'items', 'lineItemRenderer', 'header', 'tileHeaderRenderer', 'thumbnailOverlays',
  'lockupMetadataViewModel', 'contentMetadataViewModel', 'metadataRows', 'metadataParts',
  'contentImage', 'thumbnailViewModel', 'overlays', 'thumbnailBottomOverlayViewModel',
  'thumbnailOverlayBadgeViewModel', 'thumbnailBadges'
]);

function hasMembersBadge(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return false;
  if (Array.isArray(node)) return node.some(item => hasMembersBadge(item, depth + 1));
  const badge = node.metadataBadgeRenderer || node.badgeViewModel ||
    node.thumbnailBadgeViewModel || node.thumbnailOverlayTimeStatusRenderer;
  if (badge && membersBadge(badge)) return true;
  for (const key in node) {
    if (BADGE_CONTAINERS.has(key) && hasMembersBadge(node[key], depth + 1)) return true;
  }
  return false;
}

export function isMembersOnlyVideo(entry) {
  const card = feedCard(entry);
  return Boolean(card && (card.isMembersOnly === true || hasMembersBadge(card)));
}
