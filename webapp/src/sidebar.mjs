// SPDX-License-Identifier: GPL-3.0-only
// Match commands, never the translated label or the viewer's account name.
const browseKeys = new Map([
  ['FEtopics', 'home'], ['FEwhat_to_watch', 'home'], ['default', 'home'],
  ['FElibrary', 'library'], ['FEmy_youtube', 'library'],
  ['FEsubscriptions', 'subscriptions'], ['FEshorts', 'shorts'],
  ['FEtopics_music', 'music'], ['FEtopics_live', 'live'],
  ['FEtopics_movies', 'movies'], ['FEtopics_gaming', 'gaming'],
  ['FEtopics_podcasts', 'podcasts']
]);
const iconKeys = new Map([
  ['SIGN_IN', 'account'], ['SEARCH', 'search'], ['WHAT_TO_WATCH', 'home'],
  ['BOOKMARK', 'library'], ['TAB_LIBRARY', 'library'], ['SUBSCRIPTIONS', 'subscriptions'],
  ['YOUTUBE_SHORTS_FILL_24', 'shorts'], ['YOUTUBE_MUSIC', 'music'], ['LIVE', 'live'],
  ['CLAPPERBOARD', 'movies'], ['GAMING', 'gaming'], ['BROADCAST', 'podcasts'],
  ['SETTINGS', 'settings']
]);

export function sidebarKey(item) {
  if (item?.guideAccountEntryRenderer) return 'account';
  const entry = item?.guideEntryRenderer;
  const endpoint = entry?.navigationEndpoint;
  if (endpoint?.signalNavigationEndpoint?.signal === 'ACCOUNT_SETTINGS') return 'account';
  if (endpoint?.applicationSettingsEndpoint) return 'settings';
  if (endpoint?.searchEndpoint) return 'search';
  if (endpoint?.reelWatchEndpoint) return 'shorts';
  if (endpoint?.playlistEditEndpoint?.ytafQueueAction?.action === 'page') return 'queue';
  if (endpoint?.playlistEditEndpoint?.ytafQueueAction?.action === 'discover') return 'discover';
  const id = endpoint?.browseEndpoint?.browseId;
  if (browseKeys.has(id)) return browseKeys.get(id);
  // Additional regional topics (e.g. News and Sports) have their own IDs.
  if (typeof id === 'string' && /^FEtopics_[a-z0-9_]+$/.test(id)) return id;
  return iconKeys.get(entry?.icon?.iconType);
}

function sectionItems(section) {
  const items = section?.guideSectionRenderer?.items;
  return Array.isArray(items) ? items : [];
}

function destinations(guide) {
  const result = [];
  for (const section of guide.items || []) result.push(...sectionItems(section));
  result.push(...sectionItems(guide.footer));
  return result;
}

// YouTube indexes the combined guide and footer. The account topbar is -1.
function selection(guide) {
  if (!Number.isInteger(guide?.selectedIndex)) return;
  return guide.selectedIndex === -1 ? sectionItems(guide.topbar)[0] : destinations(guide)[guide.selectedIndex];
}

export function filterSidebar(guide, hidden, previous) {
  const all = destinations(guide);
  const entries = [];
  const seen = new Set();
  for (const item of [...sectionItems(guide.topbar), ...all]) {
    const key = sidebarKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const label = (key.startsWith('FEtopics_') || key === 'discover') && item.guideEntryRenderer.formattedTitle?.simpleText;
    entries.push({ key, label: typeof label === 'string' ? label : '' });
  }
  const removed = new Set(Array.isArray(hidden) ? hidden : []);
  // A different profile or the Shorts blocker can reduce the available set.
  // Keep a focus target even if the saved choices would remove every row.
  if (all.length && all.every(item => sidebarKey(item) === 'account' || removed.has(sidebarKey(item)))) {
    const fallback = entries.find(entry => entry.key === 'home') || entries.find(entry => entry.key !== 'account');
    if (fallback) {
      fallback.fallback = true;
      removed.delete(fallback.key);
    }
  }
  const current = selection(guide);
  const previousKey = sidebarKey(selection(previous));
  let changed = false;
  for (const section of [guide.topbar, ...guide.items, guide.footer]) {
    const items = sectionItems(section);
    for (let i = items.length - 1; i >= 0; i--) {
      if (removed.has(sidebarKey(items[i]))) {
        items.splice(i, 1);
        changed = true;
      }
    }
  }
  const visible = destinations(guide);
  if (visible.length && (changed || previous)) {
    const selected = previousKey
      ? visible.findIndex(item => sidebarKey(item) === previousKey)
      : visible.indexOf(current);
    const top = sectionItems(guide.topbar)[0];
    if (top && (previousKey ? sidebarKey(top) === previousKey : current === top)) {
      guide.selectedIndex = -1;
    } else if (selected >= 0) {
      guide.selectedIndex = selected;
    } else if (current || previous || visible.length <= 2 || guide.selectedIndex !== undefined) {
      // The TV client's default index can exceed a shortened guide's bounds.
      guide.selectedIndex = Math.max(0, visible.findIndex(item => sidebarKey(item) === 'home'));
    }
  }
  return entries;
}
