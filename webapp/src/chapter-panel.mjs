import { isDigitShortcutSuppressed } from './button-mapping.mjs';
import { panelKey } from './queue-panel.mjs';
import { playbackVideoId } from './sponsorblock-policy.mjs';
import { chapterIndexAt, formatChapterTime, readVideoChapters } from './video-chapters.mjs';

const BAR = 'ytlr-progress-bar';
const RENDERER = 'ytlr-multi-markers-player-bar-renderer';
const TITLE = '[idomkey="marker-title"]';
const ROWS = 7;

function consume(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function barOf(node) {
  for (; node; node = node.parentNode) if (node.localName === BAR) return node;
  return null;
}

function titleOf(bar) {
  // Some builds only keep the incremental DOM key on the component.
  return bar.querySelector(TITLE) || Array.from(bar.querySelectorAll('yt-formatted-string'))
    .find(node => node.__instance?.props?.idomKey === 'marker-title');
}

export function installChapterPanel({ win, t }) {
  const doc = win.document;
  let panel = null;
  let trigger = null;
  let titleFocused = false;
  let settingsOpen = false;
  const held = {};
  let lastOK = 0;
  const visibility = new win.MutationObserver(refresh);

  function playback() {
    if (!doc.body.classList.contains('WEB_PAGE_TYPE_WATCH')) return null;
    const id = playbackVideoId(win, doc);
    const player = doc.getElementById('ytlr-player__player-container-player');
    let data;
    try { data = player?.getVideoData?.(); } catch { return null; }
    if (!id || data?.isLive || (data?.video_id && data.video_id !== id)) return null;
    const video = player?.querySelector?.('video') || doc.querySelector('video');
    if (!video || video.ended || !Number.isFinite(video.duration) || video.duration <= 0) return null;
    return { video, id };
  }

  function source(bar, current) {
    const instance = bar.__instance;
    const id = instance?.props?.videoId;
    if (!current || (id && id !== current.id) || instance?.isLive ||
        instance?.seek?.progress?.allowSeeking === false) return null;
    const renderer = bar.querySelector(RENDERER);
    const chapters = readVideoChapters(renderer, current.video.duration);
    return chapters.length ? { ...current, chapters } : null;
  }

  // Keep YouTube's spatial focus on the bar so seeking still works. During
  // scrubbing the bar stays focused but the filmstrip hides its time label.
  function focusedBar() {
    const bar = barOf(trigger);
    const props = bar?.__instance?.props;
    if (!bar || props?.isHidden || !(props?.focused ?? bar.classList.contains('zylon-focus'))) return null;
    if (!doc.body.contains(trigger) || bar.querySelector('ytlr-macro-markers-film-strip')) return null;
    const rect = trigger.getBoundingClientRect();
    return rect.width && rect.height ? bar : null;
  }

  function focusTitle(active) {
    titleFocused = active;
    if (trigger && trigger.classList.contains('ytaf-chapter-focused') !== active) {
      trigger.classList.toggle('ytaf-chapter-focused', active);
    }
  }

  // YouTube replaces the time label when the controls reappear. Only decorate
  // the existing title, leaving both its text and the track in YouTube's care.
  function refresh() {
    visibility.disconnect();
    const watchClass = { attributes: true, attributeFilter: ['class'] };
    visibility.observe(doc.body, watchClass);
    const current = playback();
    if (panel && (current?.video !== panel.video || current?.id !== panel.id)) close();
    let next = null;
    if (current) for (const bar of doc.querySelectorAll(BAR)) {
      visibility.observe(bar, watchClass);
      if (bar.__instance?.props?.isHidden) continue;
      const title = titleOf(bar);
      if (title && source(bar, current)) {
        next = title;
        break;
      }
    }
    if (trigger && trigger !== next) {
      focusTitle(false);
      trigger.classList.remove('ytaf-chapter-trigger');
    }
    trigger = next;
    if (trigger) {
      if (!trigger.classList.contains('ytaf-chapter-trigger')) trigger.classList.add('ytaf-chapter-trigger');
      if (titleFocused) focusTitle(Boolean(focusedBar()));
      visibility.observe(trigger, watchClass);
    }
  }

  function element(parent, name, text) {
    const node = doc.createElement('div');
    node.className = 'ytaf-chapter-' + name;
    if (text) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function paint() {
    const { chapters, selected, current, rows, first, count } = panel;
    count.textContent = (selected + 1) + ' / ' + chapters.length;
    rows.forEach(({ row, number, title, range }, offset) => {
      const index = first + offset;
      const chapter = chapters[index];
      row.classList.toggle('ytaf-chapter-selected', index === selected);
      row.classList.toggle('ytaf-chapter-current', index === current);
      row.setAttribute('aria-current', index === current ? 'true' : 'false');
      number.textContent = index === current ? '▶' : String(index + 1);
      if (title.textContent !== chapter.title) title.textContent = chapter.title;
      const interval = formatChapterTime(chapter.start) + ' – ' + formatChapterTime(chapter.end);
      if (range.textContent !== interval) range.textContent = interval;
    });
  }

  function select(index) {
    const next = Math.max(0, Math.min(index, panel.chapters.length - 1));
    if (next === panel.selected) return;
    panel.selected = next;
    if (next < panel.first) panel.first = next;
    if (next >= panel.first + ROWS) panel.first = next - ROWS + 1;
    paint();
  }

  function close() {
    focusTitle(false);
    if (!panel) return;
    panel.root.parentNode?.removeChild(panel.root);
    panel = null;
  }

  function stillPlaying() {
    const active = playback();
    if (active && active.id === panel.id && active.video === panel.video) return true;
    close();
    return false;
  }

  function jump(index) {
    if (!stillPlaying()) return;
    const { chapters, video } = panel;
    close();
    // A single seek on confirmation preserves the playing/paused state.
    if (chapters[index].start < video.duration) video.currentTime = chapters[index].start;
  }

  function blocked() {
    return settingsOpen || doc.querySelector('.ytaf-queue-panel, .ytaf-discover-page');
  }

  function open(data) {
    if (!data || blocked()) return false;
    focusTitle(false);
    const current = chapterIndexAt(data.chapters, data.video.currentTime);
    const selected = Math.max(0, current);
    const first = Math.max(0, Math.min(selected - Math.floor(ROWS / 2), data.chapters.length - ROWS));
    const root = element(doc.body, 'overlay');
    const dialog = element(root, 'panel');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', t('chapters'));
    const header = element(dialog, 'header', t('chapters'));
    const count = element(header, 'count');
    const back = element(header, 'close', '✕');
    back.setAttribute('role', 'button');
    back.setAttribute('aria-label', t('closeChapters'));
    const rows = [];
    for (let i = 0; i < Math.min(ROWS, data.chapters.length); i++) {
      const row = element(dialog, 'row');
      row.setAttribute('role', 'button');
      const number = element(row, 'number');
      const info = element(row, 'info');
      rows.push({ row, number, title: element(info, 'title'), range: element(info, 'range') });
    }
    root.addEventListener('mousemove', event => {
      const { wheel } = panel;
      if (wheel && Math.abs(event.clientX - wheel.x) < 5 && Math.abs(event.clientY - wheel.y) < 5) return;
      panel.wheel = null;
      const offset = rows.findIndex(({ row }) => row.contains(event.target));
      if (offset >= 0) select(panel.first + offset);
    });
    panel = { ...data, current, selected, first, root, count, rows, back };
    paint();
    return true;
  }

  function toggle() {
    if (panel) { close(); return true; }
    const current = playback();
    if (!current) return false;
    for (const bar of doc.querySelectorAll(BAR)) {
      if (open(source(bar, current))) return true;
    }
    return false;
  }

  function onPointer(event) {
    if (event.type === 'click' && event.detail === 0 && lastOK && Date.now() - lastOK < 400) {
      consume(event);
      return;
    }
    if (event.button > 0 || settingsOpen) return;
    if (titleFocused) focusTitle(false);
    if (panel) {
      if (event.type !== 'click') return;
      consume(event);
      // Pressing the Magic Remote wheel can click at the old cursor position.
      // Keep the wheel selection until the pointer actually moves.
      if (panel.back.contains(event.target)) close();
      else if (panel.wheel) jump(panel.selected);
      else {
        const offset = panel.rows.findIndex(({ row }) => row.contains(event.target));
        if (offset >= 0) jump(panel.first + offset);
        else if (event.target === panel.root) close();
      }
      return;
    }
    const bar = barOf(event.target);
    if (!bar || bar.__instance?.props?.isHidden) return;
    const title = titleOf(bar);
    if (!title) return;
    // The parent time-label normally ignores pointer input. Some TV builds
    // still target the bar itself, even with pointer-events on the child.
    if (!title.contains(event.target)) {
      const rect = title.getBoundingClientRect();
      if (!(rect.width && rect.height && event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    }
    const data = source(bar, playback());
    if (!data) return;
    // YouTube begins a seek on down, before the click reaches the title.
    event.stopPropagation();
    event.stopImmediatePropagation?.();
    if (event.type === 'click') {
      event.preventDefault();
      open(data);
    }
  }

  function onTitleKey(key, event) {
    if (!titleFocused && key !== 'up') return false;
    const bar = focusedBar();
    const data = bar && !blocked() && !isDigitShortcutSuppressed(event, doc, win)
      ? source(bar, playback()) : null;
    if (titleFocused) {
      focusTitle(false);
      if (key === 'ok') return open(data);
      // Another Up continues through YouTube's controls. Left/Right seek.
      return Boolean(data) && (key === 'down' || key === 'back');
    }
    if (!data) return false;
    focusTitle(true);
    return true;
  }

  function onKey(event) {
    const key = panelKey(event);
    if (!key) return;
    const previous = held[key];
    const now = Date.now();
    if (event.type === 'keyup') {
      if (previous) {
        if (key === 'ok') lastOK = now;
        delete held[key];
        consume(event);
      }
      return;
    }
    const repeat = previous && (event.repeat || now - previous.seen < 700);
    // The OK that opens the list must not also activate its first selection.
    const browsing = Boolean(panel);
    if (!browsing && !repeat && (event.type !== 'keydown' || !onTitleKey(key, event))) return;
    consume(event);
    if (event.type !== 'keydown') return;
    if (key === 'ok') lastOK = now;
    if (repeat) {
      previous.seen = now;
      if (!browsing || (key !== 'up' && key !== 'down') || now - previous.acted < 110) return;
    }
    held[key] = { seen: now, acted: now };
    if (!browsing) return;
    if (key === 'up' || key === 'down') select(panel.selected + (key === 'up' ? -1 : 1));
    else if (key === 'ok') jump(panel.selected);
    else if (key === 'back' || key === 'left') close();
  }

  // Capture before the native seek handler. Never claim unrelated player keys.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    win.addEventListener(type, onPointer, true);
  }
  for (const type of ['keydown', 'keypress', 'keyup']) win.addEventListener(type, onKey, true);
  win.addEventListener('wheel', event => {
    if (!panel) return;
    consume(event);
    if (event.deltaY) {
      panel.wheel = { x: event.clientX, y: event.clientY };
      select(panel.selected + Math.sign(event.deltaY));
    }
  }, { capture: true, passive: false });
  win.addEventListener('hashchange', () => { close(); refresh(); });
  doc.addEventListener('ytaf-ui-visibility-changed', event => {
    settingsOpen = event.detail.open;
    if (settingsOpen) close();
  });
  for (const type of ['ended', 'emptied', 'loadstart']) {
    doc.addEventListener(type, event => {
      if (panel?.video === event.target || (titleFocused && event.target.localName === 'video')) close();
    }, true);
  }
  doc.addEventListener('timeupdate', event => {
    if (!panel || panel.video !== event.target || !stillPlaying()) return;
    const current = chapterIndexAt(panel.chapters, panel.video.currentTime);
    if (current === panel.current) return;
    panel.current = current;
    paint();
  }, true);
  doc.addEventListener('durationchange', refresh, true);
  doc.addEventListener('playing', refresh, true);
  const observer = new win.MutationObserver(records => {
    if (trigger && !doc.body.contains(trigger)) { refresh(); return; }
    if (trigger?.classList.contains('ytaf-chapter-trigger')) return;
    if (!doc.body.classList.contains('WEB_PAGE_TYPE_WATCH')) return;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && (barOf(node) || node.querySelector(BAR))) {
          refresh();
          return;
        }
      }
    }
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  refresh();
  return { close, toggle, isOpen: () => Boolean(panel) };
}
