// SPDX-License-Identifier: GPL-3.0-only
// TV serves both menuRenderer items and, for PAcontext_menu, listItemViewModels.
// Keep the original objects, including YouTube's tracking and feedback commands.
const DEFAULTS = ['play', 'add', 'channel', 'watchLater', 'playlist',
  'notInterested', 'dontRecommend', 'report', 'remove'];
const NATIVE = 'native:';

function toggleState(item) {
  const toggle = item?.toggleMenuServiceItemRenderer;
  return toggle?.isToggled ? toggle.toggledServiceEndpoint : toggle?.defaultServiceEndpoint;
}

export function menuCommandOf(item) {
  return item?.menuServiceItemRenderer?.serviceEndpoint ||
    item?.menuNavigationItemRenderer?.navigationEndpoint ||
    toggleState(item) ||
    item?.listItemViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand;
}

function itemLabel(item) {
  const toggle = item?.toggleMenuServiceItemRenderer;
  const text = item?.menuServiceItemRenderer?.text || item?.menuNavigationItemRenderer?.text ||
    item?.listItemViewModel?.title || (toggle?.isToggled ? toggle.toggledText : toggle?.defaultText);
  const value = typeof text === 'string' ? text : text?.content || text?.simpleText ||
    (Array.isArray(text?.runs) && text.runs.map(run => run?.text || '').join(''));
  return typeof value === 'string' ? value.trim() : '';
}

function labelKey(value) {
  return value.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
}

// The first command often just closes the panel. Never identify feedback by
// its position, which varies by account, feed and video.
export function findMenuCommand(command, match, depth = 0) {
  if (!command || depth > 8) return null;
  if (match(command)) return command;
  const children = command.commandExecutorCommand?.commands;
  if (Array.isArray(children)) {
    for (const child of children) {
      const result = findMenuCommand(child, match, depth + 1);
      if (result) return result;
    }
  }
  return null;
}

// Signed-out TV clients wrap the membership purchase in an account prompt.
// The generic payment trigger also appears on unrelated store actions.
export function isMembershipCommand(command) {
  return Boolean(findMenuCommand(command, step => {
    const auth = step.authDeterminedCommand;
    const signIn = auth?.unauthenticatedCommand || step;
    const identity = signIn.authRequiredCommand?.identityActionContext;
    const handoff = auth?.authenticatedCommand?.handoffEndpoint || step.handoffEndpoint ||
      identity?.nextEndpoint?.handoffEndpoint;
    const purchase = handoff?.handoffParams?.featureData?.ytcPurchaseData;
    return /\/(?:membership|join)\/?(?:[?#]|$)/.test(purchase?.urlPath) ||
      identity?.eventTrigger === 'ACCOUNT_EVENT_TRIGGER_SPONSORSHIPS';
  }));
}

function commandKey(command) {
  const edit = command.playlistEditEndpoint;
  if (edit?.ytafQueueAction) return edit.ytafQueueAction.action;
  if (command.watchEndpoint) return 'play';
  if (/^UC/.test(command.browseEndpoint?.browseId)) return 'channel';
  if (edit?.playlistId === 'WL' && edit.actions?.[0]?.action === 'ACTION_ADD_VIDEO') return 'watchLater';
  if (command.addToPlaylistEndpoint) return 'playlist';
  if (command.reportEndpoint || command.getReportFormEndpoint) return 'report';
  return null;
}

export function createVideoMenu(t, read = () => null) {
  const labels = new Map(DEFAULTS.map(key => [key, t(key)]));
  const names = new Map(DEFAULTS.map(key => [labelKey(labels.get(key)), key]));
  const originals = new WeakMap();
  let previous;
  let order = new Map();
  let hidden = new Set();

  function sync() {
    const saved = read();
    if (saved === previous) return;
    previous = saved;
    order = new Map();
    hidden = new Set();
    if (!Array.isArray(saved)) return;
    for (const row of saved) {
      const key = row?.key;
      if (typeof key !== 'string' || order.has(key)) continue;
      if (key.startsWith(NATIVE) && key.length > NATIVE.length) labels.set(key, key.slice(NATIVE.length));
      if (!labels.has(key)) continue;
      order.set(key, order.size);
      if (row.enabled === false) hidden.add(key);
    }
  }

  function identify(item) {
    const label = itemLabel(item);
    const command = findMenuCommand(menuCommandOf(item), commandKey);
    const key = command ? commandKey(command) : names.get(labelKey(label)) ||
      (label && NATIVE + label);
    if (key && label) labels.set(key, label);
    return key;
  }

  function rank(key) {
    const index = DEFAULTS.indexOf(key);
    return order.get(key) ?? order.size + (index < 0 ? DEFAULTS.length : index);
  }

  function settings() {
    sync();
    return Array.from(labels, ([key, label]) => ({ key, label, enabled: !hidden.has(key) }))
      .sort((a, b) => rank(a.key) - rank(b.key));
  }

  function refresh(items) {
    const saved = originals.get(items);
    if (!saved) return false;
    sync();
    const visible = saved.all.filter(({ key }) => !hidden.has(key))
      .sort((a, b) => rank(a.key) - rank(b.key))
      .map(entry => entry.item);
    // An empty native list cannot receive remote focus.
    items.splice(0, items.length, ...(visible.length ? visible : [saved.empty()]));
    return true;
  }

  function arrange(items, add, empty) {
    // YouTube reuses the same tile on later presses. Restore hidden entries
    // from the unfiltered list without holding on to discarded feed pages.
    if (!originals.has(items)) {
      const all = items.filter(item => !isMembershipCommand(menuCommandOf(item)))
        .map(item => ({ item, key: identify(item) }));
      if (!all.some(({ key }) => key === 'add' || key === 'remove')) {
        all.push({ item: add(), key: 'add' });
      }
      originals.set(items, { all, empty });
    }
    refresh(items);
  }

  return { arrange, refresh, settings };
}
