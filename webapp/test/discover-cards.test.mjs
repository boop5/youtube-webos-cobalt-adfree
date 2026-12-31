// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { readHistory, readSuggestions, readSubscriptions } from '../src/discover-cards.mjs';

const first = 'video_A0012';
const second = 'video_B0012';
const owner = 'UC' + 'a'.repeat(22);
const thumb = 'https://i.ytimg.com/vi/video_A0012/mqdefault.jpg';
const next = continuation => ({ nextContinuationData: { continuation } });
const watch = videoId => ({ watchEndpoint: { videoId } });
function tile(id, extra) {
  return { tileRenderer: {
    contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: watch(id),
    metadata: { tileMetadataRenderer: { title: { simpleText: 'Box' } } }, ...extra
  } };
}
function lockup(id, percent = 0) {
  return { lockupViewModel: {
    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    rendererContext: { commandContext: { onTap: { innertubeCommand: watch(id) } } },
    metadata: { lockupMetadataViewModel: { title: { content: 'PCB' }, metadata: {
      contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Workshop' } }] }] }
    } } },
    contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: {
      badges: [{ thumbnailBadgeViewModel: { text: '1:03:00' } }],
      progressBar: { thumbnailOverlayProgressBarViewModel: { startPercent: percent } }
    } }] } }
  } };
}
const shelf = (items, extra) => ({ shelfRenderer: { content: { horizontalListRenderer: { items } }, ...extra } });
const pivot = (...contents) => ({ contents: { singleColumnWatchNextResults: {
  pivot: { sectionListRenderer: { contents } }
} } });

test('TV history keeps watched cards in order, compact metadata and a forward continuation', () => {
  const recent = tile(first, {
    metadata: { tileMetadataRenderer: { title: { runs: [{ text: 'Silver' }, { text: ' box' }] },
      lines: [{ lineRenderer: { items: [{ lineItemRenderer: {
        text: { runs: [{ text: 'Smith', navigationEndpoint: { browseEndpoint: { browseId: owner } } }] }
      } }] } }] } },
    header: { tileHeaderRenderer: {
      thumbnail: { thumbnails: [{ url: thumb, width: 320 }] },
      thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: '5:21' } } },
        { thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: 100 } }]
    } }
  });
  const grid = { items: [recent, lockup(second, 45), tile(first)],
    continuations: [{ previousContinuationData: { continuation: 'previous' } }, next('next')] };
  const page = { contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: {
    content: { gridRenderer: grid }, header: { contents: [tile('header_0000')] }
  } } } } };
  const before = structuredClone(page);
  assert.deepEqual(readHistory(page), {
    items: [{ id: first, title: 'Silver box', channel: 'Smith', channelId: owner, duration: '5:21', thumbnail: thumb },
      { id: second, title: 'PCB', channel: 'Workshop', duration: '1:03:00' }], continuation: 'next'
  });
  assert.deepEqual(page, before);
  assert.deepEqual(readSuggestions(pivot(shelf(grid.items.slice(0, 2)))), []);
});

test('reads grid and action continuations without following menu endpoints or shelf reloads', () => {
  const item = tile(first, { onLongPressCommand: { items: [tile(second)] } });
  const wrapped = { richItemRenderer: { content: item } };
  const expected = { items: [{ id: first, title: 'Box' }], continuation: 'more' };
  assert.deepEqual(readHistory({ continuationContents: { gridContinuation: {
    items: [item], continuations: [next('more')]
  } } }), expected);
  assert.deepEqual(readHistory({ onResponseReceivedActions: [{ appendContinuationItemsAction: {
    continuationItems: [wrapped, { continuationItemRenderer: {
      continuationEndpoint: { continuationCommand: { token: 'more' } }
    } }]
  } }] }), expected);
  assert.deepEqual(readHistory({ contents: { sectionListRenderer: {
    contents: [shelf([wrapped], { continuations: [next('row')] })], continuations: [next('more')]
  } } }), expected);
  assert.deepEqual(readHistory({ contents: [wrapped] }, entry => entry !== wrapped).items, []);
});

test('suggestions come only from the pivot, excluding queue, Shorts, ads, filtered and duplicate cards', () => {
  const blocked = tile('blocked_001');
  const allowed = lockup(second);
  const page = pivot(
    shelf([tile('queued_0000')], { ytafVideoQueueShelf: true }),
    shelf([tile('shorts_0000')], { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' }),
    shelf([tile(first, { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD' }),
      tile(first, { style: 'TILE_STYLE_YTLR_SHORTS' }),
      tile(first, { contentType: 'TILE_CONTENT_TYPE_PLAYLIST' }),
      tile(first, { adBadgeRenderer: {} }), blocked, allowed, allowed])
  );
  page.playerOverlays = { contents: [tile(first)] };
  page.contents.singleColumnWatchNextResults.results = { contents: [tile(first)] };
  assert.deepEqual(readSuggestions(page, entry => entry !== blocked), [
    { id: second, title: 'PCB', channel: 'Workshop', duration: '1:03:00' }
  ]);
});

test('subscriptions use the active grid and drop watched or otherwise filtered cards', () => {
  const page = { contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: {
    content: { twoColumnRenderer: {
      leftColumn: { items: [tile('sidebar_000')] },
      rightColumn: { gridRenderer: { items: [tile(first), lockup(second, 50)] } }
    } }
  } } } } };
  assert.deepEqual(readSubscriptions(page), [{ id: first, title: 'Box' }]);
  assert.deepEqual(readSubscriptions(page, () => false), []);
  assert.deepEqual(readHistory({ contents: { gridRenderer: {
    items: [tile(first)], continuations: [next('more')]
  } } }, () => false), { items: [], continuation: 'more' });
});

test('explicit watched markers stay available as Discover history seeds only', () => {
  const seen = tile(first, { isWatched: true });
  const page = { contents: [seen] };
  assert.deepEqual(readHistory(page).items, [{ id: first, title: 'Box' }]);
  assert.deepEqual(readSubscriptions(page), []);
  assert.deepEqual(readSuggestions(pivot(shelf([seen]))), []);
});

test('invalid cards and unsafe thumbnails do not leak through', () => {
  for (const url of ['https://i.ytimg.com.evil.test/image', 'data:image/png;base64,abc', thumb + '")']) {
    const unsafe = tile(first, { header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url }] } } } });
    const items = [null, {}, tile('wrong'), tile(second, { onSelectCommand: {} }), unsafe];
    assert.deepEqual(readSuggestions(pivot(shelf(items))), [{ id: first, title: 'Box' }]);
  }
  assert.deepEqual(readSuggestions(null), []);
  assert.deepEqual(readHistory({}), { items: [], continuation: null });
});
