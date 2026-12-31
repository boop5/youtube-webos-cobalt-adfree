// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { isMembersOnlyVideo, isWatchedVideo } from '../src/feed-card.mjs';

const style = 'BADGE_STYLE_TYPE_MEMBERS_ONLY';
const badges = [{ metadataBadgeRenderer: { style, label: 'メンバー限定' } }];

test('watched videos use explicit flags or reliable progress on the video thumbnail only', () => {
  const resume = value => [{ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: value } }];
  const lockup = startPercent => ({ lockupViewModel: {
    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: {
      progressBar: { thumbnailOverlayProgressBarViewModel: { startPercent } }
    } }] } }
  } });
  for (const entry of [
    { tileRenderer: { isWatched: true } },
    { videoRenderer: { thumbnailOverlays: resume(100) } },
    { compactVideoRenderer: { thumbnailOverlays: resume(95) } },
    { gridVideoRenderer: { thumbnailOverlays: resume(90) } },
    { richItemRenderer: { content: lockup(90) } },
    lockup(99.5),
    lockup('90'),
    { videoRenderer: { thumbnailOverlays: resume('100') } }
  ]) assert.equal(isWatchedVideo(entry), true);

  for (const value of [-1, 0, 89.99, 101, Infinity, NaN, undefined, null, true, '100%', [100]]) {
    assert.equal(isWatchedVideo(lockup(value)), false);
    assert.equal(isWatchedVideo({ tileRenderer: {
      header: { tileHeaderRenderer: { thumbnailOverlays: resume(value) } }
    } }), false);
  }
  for (const entry of [
    null, {}, { videoRenderer: { isWatched: 'false', title: 'Watched', thumbnailOverlays: {} } },
    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_PLAYLIST', isWatched: true } },
    { channelRenderer: { isWatched: true } }, { playlistVideoRenderer: { isWatched: true } },
    { tileRenderer: { menu: { items: [lockup(100)] } } }
  ]) assert.equal(isWatchedVideo(entry), false);
});

test('identifies members-only badges on video results regardless of UI language', () => {
  for (const renderer of ['videoRenderer', 'compactVideoRenderer', 'gridVideoRenderer', 'reelItemRenderer']) {
    assert.equal(isMembersOnlyVideo({ [renderer]: { badges } }), true, renderer);
  }
  assert.equal(isMembersOnlyVideo({ videoRenderer: { isMembersOnly: true } }), true);
  assert.equal(isMembersOnlyVideo({ videoRenderer: { isMembersOnly: 'false' } }), false);
});

test('reads lockup metadata and thumbnail badges inside rich items', () => {
  const member = { badgeViewModel: { badgeStyle: 'BADGE_MEMBERS_ONLY' } };
  const metadata = { lockupMetadataViewModel: { metadata: { contentMetadataViewModel: {
    metadataRows: [{ metadataParts: [{ text: { content: 'Channel' } }] }, { badges: [member] }]
  } } } };
  const thumbnail = { thumbnailBadgeViewModel: {
    badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_MEMBERS_ONLY'
  } };
  const contentImage = { thumbnailViewModel: { overlays: [
    { thumbnailOverlayBadgeViewModel: { thumbnailBadges: [thumbnail] } }
  ] } };
  for (const fields of [{ metadata }, { contentImage }]) {
    const content = { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', ...fields } };
    assert.equal(isMembersOnlyVideo({ richItemRenderer: { content } }), true);
  }
});

test('accepts exact German and English membership labels only on badges', () => {
  for (const label of ['Nur für Mitglieder', ' Members only ', 'Members-only']) {
    const overlay = { thumbnailOverlayTimeStatusRenderer: { text: { simpleText: label } } };
    const header = { tileHeaderRenderer: { thumbnailOverlays: [overlay] } };
    assert.equal(isMembersOnlyVideo({ tileRenderer: { header } }), true);
    assert.equal(isMembersOnlyVideo({ videoRenderer: { badges: [{ metadataBadgeRenderer: { label } }] } }), true);
  }
  const text = { runs: [{ text: 'Nur für' }, { text: '\u00a0Mitglieder' }] };
  assert.equal(isMembersOnlyVideo({ videoRenderer: { badges: [{ badgeViewModel: { text } }] } }), true);
});

test('keeps public videos, unrelated badges, early access labels, channels and playlists', () => {
  const publicCard = {
    title: { simpleText: 'Members only' }, description: { simpleText: 'Nur für Mitglieder' },
    ownerBadges: badges, menu: { items: [{ videoRenderer: { badges } }] },
    onLongPressCommand: { badges }, accessibility: { accessibilityData: { label: 'Members only' } },
    badges: [
      { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_SIMPLE', label: '4K' } },
      { metadataBadgeRenderer: { style, label: 'Members first' } },
      { metadataBadgeRenderer: { style, label: { runs: [{ text: 'Members first ' }] } } },
      { badgeViewModel: { badgeStyle: 'BADGE_MEMBERS_ONLY', text: 'Zuerst für Mitglieder' } },
      { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY_PROMO', label: 'Join' } }
    ]
  };
  for (const entry of [
    null, {}, { videoRenderer: publicCard }, { tileRenderer: publicCard },
    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_CHANNEL', badges } },
    { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', badges } },
    { playlistPanelVideoRenderer: { badges } }, { channelRenderer: { badges } },
    { shelfRenderer: { items: [{ videoRenderer: { badges } }] } }
  ]) assert.equal(isMembersOnlyVideo(entry), false);
});
