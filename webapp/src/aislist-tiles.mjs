// SPDX-License-Identifier: GPL-3.0-only
import { compactWatchRows, stripFeedCards } from './ad-response-filter.mjs';
import { videoIdOf } from './aislist.mjs';
import { feedCard } from './feed-card.mjs';
import { updateWatchRows } from './video-queue.mjs';
import {
  TILE_CONTAINER_SELECTOR,
  extractVideoIdFromElement,
  isElementVisibleInViewport
} from './original-titles.mjs';

const HIDDEN = 'ytaf-aislist-hidden';

// Some signed-in Home cards expose only a video ID. Share the original-title
// client's YouTube requests, cache and rate limits. Never wait on the network
// in the JSON parser or request an entire feed of off-screen videos.
export function installAiSListTiles({ win, doc, readConfig, client, isListedHandle }) {
  const list = win.__ytafAiSList;
  if (!list) return;
  list.setHandleMatcher(isListedHandle);

  const pending = new Set();
  let observer = null;
  let timer = null;
  let enabled = false;

  function schedule() {
    if (enabled && timer === null) {
      timer = win.setTimeout(() => {
        timer = null;
        scan();
      }, 200);
    }
  }

  function lookup(id) {
    if (pending.size >= 12 || pending.has(id)) return;
    pending.add(id);
    function done() {
      pending.delete(id);
      // Re-read the current video before touching a recycled TV element.
      schedule();
    }
    client.lookup(id, { visible: true }).then(done, done);
  }

  function scan() {
    if (!enabled) return;
    const tiles = doc.querySelectorAll(TILE_CONTAINER_SELECTOR);
    const hiddenInPlayer = new Set();
    let focusedId;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const id = extractVideoIdFromElement(tile, win.__ytafDeArrowThumbOwner);
      let blocked = id ? list.decision(id) : false;
      if (blocked === undefined) {
        const cached = client.getCached(id);
        if (cached.hit) {
          blocked = list.resolve(id, cached.authorUrl);
        } else {
          tile.classList.remove(HIDDEN);
          if (isElementVisibleInViewport(tile, win)) lookup(id);
          continue;
        }
      }
      tile.classList.toggle(HIDDEN, Boolean(blocked));
      if (blocked && tile.closest?.('ytlr-pivot')) {
        if (tile === doc.activeElement || tile.classList.contains('zylon-focus')) focusedId = id;
        else hiddenInPlayer.add(id);
      }
    }
    // A late match can leave a hole in the native grid. Update it once per
    // scan, and keep the focused video in place until the viewer moves away.
    hiddenInPlayer.delete(focusedId);
    if (!hiddenInPlayer.size) return;
    try {
      const removeCard = entry => {
        const card = feedCard(entry);
        return card && hiddenInPlayer.has(videoIdOf(card));
      };
      const changed = updateWatchRows(doc, section => {
        if (!stripFeedCards(section, removeCard)) return false;
        compactWatchRows(section);
        return true;
      });
      if (changed) schedule();
    } catch { /* The CSS fallback still works for stale or read-only views. */ }
  }

  function sync() {
    enabled = Boolean(readConfig('enableAiSList'));
    if (!enabled) {
      observer?.disconnect();
      doc.removeEventListener('keydown', schedule, true);
      doc.removeEventListener('focus', schedule, true);
      win.removeEventListener('hashchange', schedule);
      if (timer !== null) win.clearTimeout(timer);
      timer = null;
      if (!readConfig('enableOriginalVideoTitles')) client.cancelPending();
      const hidden = doc.querySelectorAll('.' + HIDDEN);
      for (let i = 0; i < hidden.length; i++) hidden[i].classList.remove(HIDDEN);
      return;
    }
    if (win.MutationObserver) {
      if (!observer) observer = new win.MutationObserver(schedule);
      observer.observe(doc.body, { childList: true, subtree: true });
    }
    doc.addEventListener('keydown', schedule, true);
    doc.addEventListener('focus', schedule, true);
    win.addEventListener('hashchange', schedule);
    schedule();
  }

  doc.addEventListener('ytaf-config-changed', (event) => {
    if (event.detail?.key === 'enableAiSList') sync();
  }, true);
  sync();
}
