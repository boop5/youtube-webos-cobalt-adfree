// SPDX-License-Identifier: GPL-3.0-only
import { panelKey } from './queue-panel.mjs';

const HEADER = -1;
const VISIBLE_ROWS = 2;
const RELEASE_MS = 700;
const REPEAT_MS = 120;
const CLICK_GUARD_MS = 400;

function consume(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

// Keep native focus on the guide throughout. Its preview command can run
// repeatedly while moving through the sidebar, even without pressing OK.
export function createDiscoverPanel({ win, doc, t, focused, play, load }) {
  let root = null, timer = null, session = null;
  let status = null, footer = null;
  let rows = [], row = 0, column = 0, first = 0, offsets = [];
  let loading = false, error = '', more = null;
  let modal = false, suppressClickUntil = 0;
  let columns = 3, width = 0;
  const held = {};
  const actions = new Map();
  const choices = [];

  function element(parent, name, text) {
    const node = doc.createElement('div');
    node.className = `ytaf-discover-${name}`;
    if (text) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function button(node, action, index, col = 0) {
    node.setAttribute('role', 'button');
    actions.set(node, action);
    if (index === undefined) return;
    choices.push({ node, index, col });
    node.addEventListener('mousemove', () => {
      if (!actions.has(node) || (row === index && column === col)) return;
      row = index;
      column = col;
      paint();
    });
  }

  function paint() {
    choices.forEach(({ node, index, col }) => {
      node.classList.toggle('ytaf-discover-selected', index === row && (row === HEADER || col === column));
    });
  }

  function place() {
    // The guide expands asynchronously and has different widths across TVs.
    const edge = doc.querySelector('ytlr-guide-response')?.getBoundingClientRect?.()?.right;
    const left = edge > 0 && edge < win.innerWidth * 0.4 ? Math.round(edge) : 0;
    const available = 100 - 100 * left / win.innerWidth - 6;
    columns = available > 78 ? 4 : 3;
    // On a 16:9 TV the same value in vw and vh gives a 16:9 thumbnail.
    width = (available - (columns - 1) * 1.5) / columns;
    root.style.left = `${left}px`;
  }

  function showVideo(id) {
    close();
    play(id);
  }

  function drawShelf(index) {
    const { title, items } = rows[index];
    const shelf = element(root, 'shelf');
    element(shelf, 'heading', title);
    const start = offsets[index] || 0;
    items.slice(start, start + columns).forEach((item, offset) => {
      const card = element(shelf, 'card');
      card.style.width = `${width}vw`;
      card.style.left = `${offset * (width + 1.5)}vw`;
      const thumb = element(card, 'thumb');
      thumb.style.height = `${width}vh`;
      const url = item.thumbnail || `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`;
      thumb.style.backgroundImage = `url("${url}")`;
      if (item.duration) element(thumb, 'duration', item.duration);
      element(card, 'name', item.title);
      if (item.channel) element(card, 'channel', item.channel);
      button(card, () => showVideo(item.id), index, start + offset);
    });
    // Pointer users can page across a shelf without switching to the D-pad.
    function arrow(previous) {
      const node = element(shelf, previous ? 'prev' : 'next', previous ? '‹' : '›');
      node.setAttribute('aria-label', t(previous ? 'back' : 'more'));
      button(node, () => select(index, previous ? Math.max(0, start - columns) : start + columns, true));
    }
    if (start) arrow(true);
    if (start + columns < items.length) arrow(false);
  }

  // Rows, continuation and completion can all arrive in one turn. Keep the
  // mounted thumbnails and pointer targets stable across status changes.
  function progress() {
    if (!status) return;
    status.textContent = loading ? t('loading') : error ? t(error) : '';
    footer.style.display = more && first + VISIBLE_ROWS >= rows.length ? 'block' : 'none';
  }

  function render() {
    root.textContent = '';
    status = footer = null;
    actions.clear();
    choices.length = 0;
    place();
    if (!session || !rows.length) {
      const center = element(root, 'center');
      const compass = element(center, 'compass');
      element(compass, 'north');
      element(compass, 'south');
      element(center, 'title', t('title'));
      if (!session) {
        button(element(center, 'enter', t('enter')), () => start(false));
      } else {
        element(center, 'message', t(loading ? 'loading' : error || 'empty'));
        if (!loading) button(element(center, 'action', t('retry')), () => start(false), HEADER);
      }
      paint();
      return;
    }

    const header = element(root, 'header');
    element(header, 'title', t('title'));
    status = element(header, 'status');
    button(element(header, 'action', t('shuffle')), () => start(true), HEADER);
    first = Math.max(0, Math.min(first, row, rows.length - VISIBLE_ROWS), row - VISIBLE_ROWS + 1);
    for (let i = first; i < first + VISIBLE_ROWS && i < rows.length; i++) {
      const last = Math.max(0, rows[i].items.length - columns);
      let start = Math.min(offsets[i] || 0, last);
      if (i === row) start = Math.min(column, Math.max(start, column - columns + 1));
      offsets[i] = start;
      drawShelf(i);
    }
    footer = element(root, 'more', t('more'));
    button(footer, requestMore);
    progress();
    paint();
  }

  function reset() {
    const pending = session;
    session = null;
    more = null;
    rows = [];
    offsets = [];
    first = row = column = 0;
    loading = false;
    error = '';
    pending?.cancel?.();
  }

  function start(shuffle) {
    reset();
    const current = {};
    session = current;
    loading = true;
    render();
    function onRows(next) {
      if (session !== current) return;
      // New suggestions can arrive while a viewer is making their choice.
      const id = rows[row]?.items[column]?.id;
      rows = next.filter(shelf => shelf.items.length);
      if (row !== HEADER) {
        const kept = id ? rows.findIndex(shelf => shelf.items.some(item => item.id === id)) : -1;
        row = kept < 0 ? 0 : kept;
        column = kept < 0 ? 0 : rows[row].items.findIndex(item => item.id === id);
      }
      render();
    }
    function onDone(reason) {
      if (session !== current) return;
      loading = false;
      error = reason || '';
      if (rows.length) progress();
      else { row = HEADER; render(); }
    }
    function onMore(callback) {
      if (session !== current) return;
      more = callback;
      progress();
    }
    try { current.cancel = load({ onRows, onDone, onMore, shuffle }); }
    catch (_) { onDone('unavailable'); }
  }

  function requestMore() {
    if (!more) return;
    const next = more;
    more = null;
    loading = true;
    progress();
    next();
  }

  function select(index, col, page = false) {
    row = index;
    column = col;
    const start = offsets[row] || 0;
    if (page) offsets[row] = column;
    if (page || (row !== HEADER && (row < first || row >= first + VISIBLE_ROWS ||
      column < start || column >= start + columns))) render();
    else paint();
  }

  function back() {
    if (!focused()) { close(); return; }
    reset();
    render();
  }

  function move(key) {
    if (key === 'back' || (key === 'left' && (row === HEADER || !column))) { back(); return; }
    if (!rows.length) {
      if (!loading && key === 'ok') start(false);
      return;
    }
    if (key === 'ok') {
      if (row === HEADER) start(true);
      else showVideo(rows[row].items[column].id);
    } else if (key === 'up' || key === 'down') {
      const next = row + (key === 'down' ? 1 : -1);
      if (next === HEADER) select(HEADER, 0);
      else if (rows[next]) {
        const relative = column - (offsets[row] || 0);
        select(next, Math.min((offsets[next] || 0) + relative, rows[next].items.length - 1));
      }
      if (key === 'down' && row >= rows.length - VISIBLE_ROWS) requestMore();
    } else if (row !== HEADER) {
      const last = rows[row].items.length - 1;
      select(row, Math.min(last, column + (key === 'right' ? 1 : -1)));
      if (key === 'right' && row === rows.length - 1 && column === last) requestMore();
    }
  }

  function close() {
    if (!root) return;
    win.clearInterval(timer);
    root.parentNode?.removeChild(root);
    root = null;
    status = footer = null;
    actions.clear();
    choices.length = 0;
    reset();
  }

  function preview() {
    if (root || modal) return;
    root = element(doc.body || doc.documentElement, 'page');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', t('title'));
    root.addEventListener('wheel', event => {
      consume(event);
      if (!session) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) move(event.deltaX > 0 ? 'right' : 'left');
      else if (event.deltaY) move(event.deltaY > 0 ? 'down' : 'up');
    }, { passive: false });
    render();
    timer = win.setInterval(() => { if (!focused()) close(); }, 120);
  }

  function onKey(event) {
    const key = panelKey(event);
    if (!key) return;
    const previous = held[key];
    if (event.type !== 'keydown') {
      if (previous) {
        consume(event);
        if (event.type === 'keyup') {
          if (key === 'ok') suppressClickUntil = Date.now() + CLICK_GUARD_MS;
          delete held[key];
        }
      }
      return;
    }
    const now = Date.now();
    const repeat = previous && (event.repeat || now - previous.seen < RELEASE_MS);
    if (!session && !repeat) {
      if (modal || (key !== 'right' && key !== 'ok') || !focused()) return;
      preview();
    }
    consume(event);
    if (key === 'ok') suppressClickUntil = now + CLICK_GUARD_MS;
    if (repeat) {
      previous.seen = now;
      if (!session || key === 'ok' || key === 'back' || now - previous.acted < REPEAT_MS) return;
    }
    held[key] = { seen: now, acted: now };
    if (!session) start(false);
    else move(key);
  }

  function guideClick(target) {
    return !modal && target?.closest?.('ytlr-guide-entry-renderer.zylon-focus') && focused();
  }

  ['keydown', 'keypress', 'keyup'].forEach(type => win.addEventListener(type, onKey, true));
  win.addEventListener('mousedown', event => {
    if (!root) return;
    if (root.contains(event.target) || guideClick(event.target)) consume(event);
    else close();
  }, true);
  win.addEventListener('click', event => {
    // OK can also dispatch a synthetic click, even after playback has begun.
    if (Date.now() < suppressClickUntil || (held.ok && Date.now() - held.ok.seen < RELEASE_MS)) {
      consume(event);
      return;
    }
    if (guideClick(event.target)) {
      consume(event);
      preview();
      if (!session) start(false);
      return;
    }
    if (!root?.contains(event.target)) return;
    consume(event);
    for (let node = event.target; node !== root; node = node.parentNode) {
      const action = actions.get(node);
      if (action) { action(); return; }
    }
    if (!session) start(false);
  }, true);
  win.addEventListener('hashchange', close);
  win.addEventListener('blur', close);
  doc.addEventListener('ytaf-ui-visibility-changed', event => {
    modal = Boolean(event.detail?.open);
    if (modal) close();
  });
  return { preview, close, isOpen: () => Boolean(root) };
}
