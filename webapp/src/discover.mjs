// SPDX-License-Identifier: GPL-3.0-only
import { readHistory, readSuggestions, readSubscriptions } from './discover-cards.mjs';
import { chooseSeeds, mixDiscoverRows } from './discover-mix.mjs';
import { isMembersOnlyVideo } from './feed-card.mjs';

const TIMEOUT_MS = 8500;
const MAX_BATCHES = 4;
const SEEDS_PER_BATCH = 3;
const BROWSE = 'browse';

// The same TV services that load a page can read it independently of the
// navigation controller. Do not copy tokens or fall back to another client.
function tvServices(win) {
  const tv = win._yttv || {};
  for (const key of Object.keys(tv)) {
    try {
      const registry = tv[key];
      const mappings = registry?.mappings;
      if (!mappings?.get?.('KabukiInnerTubeClient') || !mappings.get('CurrentIdentityService')) continue;
      const client = registry.get('KabukiInnerTubeClient');
      const current = registry.get('CurrentIdentityService');
      if (typeof client?.fetch === 'function' && typeof current?.get === 'function') return { client, current };
    } catch { /* Optional modules and lazy getters can be unavailable. */ }
  }
  throw new Error('TV data service unavailable');
}

// Keep every subscription scoped to an explicit visit. Leaving the page or
// shuffling cancels outstanding reads, including a stalled identity lookup.
function openReader(win, pending) {
  const { client, current } = tvServices(win);
  const cancels = new Set();
  let active = true;
  let profile;

  function read(path, payload) {
    return new Promise((resolve, reject) => {
      if (!active) { reject('closed'); return; }
      let subscription, done = false;
      const abort = typeof win.AbortController === 'function' ? new win.AbortController() : null;
      const id = payload.videoId || BROWSE;
      const cancel = () => finish('closed');
      const timer = win.setTimeout(() => finish('unavailable'), TIMEOUT_MS);
      cancels.add(cancel);

      function finish(error, data) {
        if (done) return;
        done = true;
        win.clearTimeout(timer);
        cancels.delete(cancel);
        pending.delete(id);
        if (error) reject(error);
        else resolve(data);
        if (error) abort?.abort();
        subscription?.unsubscribe?.();
      }

      Promise.resolve().then(() => current.get()).then(identity => {
        if (done) return;
        if (profile && identity !== profile) return finish('changed');
        if (!identity || /^UNAUTHENTICATED/.test(identity.identityType)) return finish('signin');
        profile = identity;
        pending.add(id);
        // Only request the recommendation data. No player, watch command,
        // playback tracking, search, feedback or history mutation.
        const request = { path, identity, payload, isPrefetch: true };
        if (abort) request.signal = abort.signal;
        subscription = client.fetch(request).subscribe(data => {
          if (done) return;
          Promise.resolve().then(() => current.get()).then(latest => {
            if (latest !== profile) finish('changed');
            else if (!data || data.error) finish('unavailable');
            else finish(null, data);
          }).catch(() => finish('unavailable'));
        }, () => finish('unavailable'));
      }).catch(() => finish('unavailable'));
    });
  }

  return {
    history: token => read('/youtubei/v1/browse', token ? { continuation: token } : { browseId: 'FEhistory' }),
    suggestions: videoId => read('/youtubei/v1/next', { videoId }),
    subscriptions: () => read('/youtubei/v1/browse', { browseId: 'FEsubscriptions' }),
    close() {
      active = false;
      for (const cancel of cancels) cancel();
      profile = null;
    }
  };
}

export function createDiscoverSource({ win, t, readConfig, onProfileChange }) {
  const pending = new Set();
  const allow = item => !(readConfig('hideMembersOnlyVideos') && isMembersOnlyVideo(item)) &&
    !(readConfig('enableAiSList') && win.__ytafAiSList?.removeCard(item));

  function load({ onRows, onDone, onMore, shuffle }) {
    const reader = openReader(win, pending);
    const history = [], rows = [];
    const tokens = new Set(), seen = new Set();
    let closed = false, batch = 0, token = null;
    function close() {
      closed = true;
      reader.close();
    }

    async function append() {
      const candidates = [];
      let failed = false;
      // Shuffle reaches further back than the first visit. Skip an extra
      // filtered page (e.g. Shorts), but never crawl the entire account.
      const pages = shuffle && !batch ? 4 : 2;
      for (let page = 0; page < pages || (page === pages && !candidates.length); page++) {
        if (batch || page) {
          if (!token || tokens.has(token)) break;
          tokens.add(token);
        }
        try {
          // The second request needs the token from the first response.
          // eslint-disable-next-line no-await-in-loop
          const result = readHistory(await reader.history(token), allow);
          if (closed) return;
          token = result.continuation;
          for (const video of result.items) {
            if (seen.has(video.id)) continue;
            seen.add(video.id);
            history.push(video);
            candidates.push(video);
          }
        } catch (error) {
          if (error !== 'unavailable') throw error;
          failed = true;
          token = null;
          break;
        }
      }
      const seeds = chooseSeeds(candidates, SEEDS_PER_BATCH);
      const groups = await Promise.all(seeds.map(async seed => {
        try {
          const data = await reader.suggestions(seed.id);
          return { seed, items: closed ? [] : readSuggestions(data, allow).filter(item => !seen.has(item.id)) };
        } catch (error) {
          if (error !== 'unavailable') throw error;
          failed = true;
          return { seed, items: [] };
        }
      }));
      if (closed) return;
      const added = mixDiscoverRows(groups, history, t);
      if (batch && added.length) added[0].title = t('further');
      // When history is paused, empty or unavailable, an independent set of
      // recent uploads can still provide alternatives to the home page.
      if (!added.length && !rows.length) {
        const data = await reader.subscriptions();
        if (closed) return;
        const items = readSubscriptions(data, allow).filter(item => !seen.has(item.id));
        const picks = chooseSeeds(items, 16);
        if (picks.length) added.push({ title: t('subscriptions'), items: picks });
      }
      batch++;
      for (const row of added) {
        rows.push(row);
        for (const item of row.items) seen.add(item.id);
      }
      if (added.length) onRows(rows.slice());
      if (rows.length && batch < MAX_BATCHES && token && !tokens.has(token)) onMore?.(more);
      onDone(!rows.length && failed ? 'unavailable' : undefined);
    }

    function more() {
      append().catch(error => {
        if (closed) return;
        close();
        if (error === 'changed') onProfileChange();
        else onDone(error === 'signin' ? 'signin' : 'unavailable');
      });
    }
    more();
    return close;
  }

  // The global JSON hook also sees the TV service's responses. Keep them out
  // of playback state and optional metadata lookups, especially DeArrow.
  function isPrefetch(response) {
    if (!pending.size || response.playerResponse || response.videoDetails) return false;
    const id = response.currentVideoEndpoint?.watchEndpoint?.videoId;
    if (id) return pending.has(id);
    if (response.contents?.singleColumnWatchNextResults) return !pending.has(BROWSE);
    return pending.has(BROWSE) && Boolean(response.contents || response.continuationContents ||
      response.onResponseReceivedActions || response.onResponseReceivedEndpoints || response.onResponseReceivedCommands);
  }
  return { load, isPrefetch };
}
