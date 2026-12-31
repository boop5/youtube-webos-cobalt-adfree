import assert from 'node:assert/strict';
import test from 'node:test';
import { installChapterPanel } from '../src/chapter-panel.mjs';

function setup() {
  const observers = [];
  function node(localName, parent) {
    const children = [], events = {}, names = new Set();
    const child = {
      localName, children, nodeType: 1, events,
      classList: {
        add: name => names.add(name),
        remove: name => names.delete(name),
        toggle: (name, on) => on ? names.add(name) : names.delete(name),
        contains: name => names.has(name)
      },
      set className(value) { names.add(value); },
      appendChild(item) { item.parentNode = child; children.push(item); },
      removeChild(item) { children.splice(children.indexOf(item), 1); item.parentNode = null; },
      contains: item => child === item || children.some(c => c.contains(item)),
      querySelectorAll: selector => children.flatMap(c => [
        ...(selector.split(', ').some(s => c.localName === s || c.classList.contains(s.slice(1))) ? [c] : []),
        ...c.querySelectorAll(selector)
      ]),
      querySelector: selector => child.querySelectorAll(selector)[0],
      setAttribute(key, value) { child[key] = value; },
      addEventListener(type, cb) { events[type] = cb; }
    };
    if (parent) parent.appendChild(child);
    return child;
  }
  const win = node('window'), doc = win.document = node('document');
  win.MutationObserver = class {
    constructor(cb) { observers.push(cb); }
    observe() {}
    disconnect() {}
  };
  const id = 'abcdefghijk';
  win.location = {hash: '#/watch?v=' + id};
  const body = doc.body = node('body', doc);
  body.classList.add('WEB_PAGE_TYPE_WATCH');
  doc.createElement = node;
  const video = node('video', body);
  Object.assign(video, { paused: true, duration: 600, currentTime: 108 });
  const data = { video_id: id };
  doc.getElementById = () => ({ getVideoData: () => data });
  const bar = node('ytlr-progress-bar', body);
  bar.__instance = { props: { videoId: id, focused: true, isHidden: false } };
  const renderer = node('ytlr-multi-markers-player-bar-renderer', bar);
  const chapters = Array.from({length: 10}, (_, i) => ({ title: 'Chapter ' + i, start: 60 * i }));
  renderer.__instance = {props: {data: {chapters}}};
  const title = node('yt-formatted-string', bar);
  title.__instance = {props: {idomKey: 'marker-title'}};
  title.getBoundingClientRect = () => ({left: 100, top: 100, right: 200, bottom: 130, width: 100, height: 30});
  const panel = installChapterPanel({win, t: key => key});
  function send(type, target, props = {}) {
    let consumed = false;
    win.events[type]({
      type, target, preventDefault() {}, stopPropagation() { consumed = true; }, ...props
    });
    return consumed;
  }
  function press(keyCode) {
    const down = send('keydown', body, {keyCode});
    assert.equal(send('keyup', body, {keyCode}), down);
    return down;
  }
  const rows = () => body.querySelectorAll('.ytaf-chapter-row');
  const selected = () => body.querySelector('.ytaf-chapter-selected')?.querySelector('.ytaf-chapter-title').textContent;
  const focused = () => title.classList.contains('ytaf-chapter-focused');
  return { win, doc, bar, title, video, data, panel, send, press, rows, selected, focused, chapters, observers };
}

test('Up from the seek bar selects the title and OK opens without confirming a chapter', () => {
  const p = setup();
  const key = (type, keyCode) => p.send(type, p.doc.body, {keyCode});
  assert.equal(p.press(13), false);
  for (const type of ['keydown', 'keydown', 'keyup']) assert.equal(key(type, 38), true);
  assert.equal(p.focused(), true);
  assert.equal(p.panel.isOpen(), false);
  for (const type of ['keydown', 'keypress', 'keydown', 'keyup']) assert.equal(key(type, 13), true);
  assert.equal(p.focused(), false);
  assert.equal(p.send('click', p.rows()[0], {detail: 0}), true);
  assert.equal(p.selected(), 'Chapter 1');
  assert.equal(p.press(40), true);
  assert.equal(p.selected(), 'Chapter 2');
  assert.equal(p.video.currentTime, 108);
  assert.equal(p.press(13), true);
  assert.equal(p.video.currentTime, 120);
  assert.equal(p.video.paused, true);
  assert.equal(p.press(13), false);
});

test('Down and Back return to the bar, further Up and horizontal seeking stay native', () => {
  const p = setup();
  for (const key of [40, 461, 38, 37, 39]) {
    assert.equal(p.press(38), true);
    assert.equal(p.press(key), key === 40 || key === 461);
    assert.equal(p.focused(), false);
    assert.equal(p.press(13), false);
  }
  assert.equal(p.video.currentTime, 108);
});

test('only a visible chapter title on the focused bar can take Up or OK', () => {
  for (const leave of [
    p => { p.bar.__instance.props.focused = false; },
    p => { p.bar.__instance.props.isHidden = true; },
    p => { p.title.getBoundingClientRect = () => ({width: 0, height: 0}); },
    p => { p.bar.appendChild(p.doc.createElement('ytlr-macro-markers-film-strip')); },
    p => { p.bar.removeChild(p.title); },
    p => { p.chapters.length = 0; },
    p => { p.data.isLive = true; },
    p => { p.bar.__instance.seek = {progress: {allowSeeking: false}}; },
    p => { p.doc.events['ytaf-ui-visibility-changed']({detail: {open: true}}); },
    p => { p.doc.body.appendChild(p.doc.createElement('ytlr-keyboard')); },
    p => {
      const queue = p.doc.createElement('div');
      queue.className = 'ytaf-queue-panel';
      p.doc.body.appendChild(queue);
    }
  ]) {
    const p = setup();
    assert.equal(p.press(38), true);
    leave(p);
    assert.equal(p.press(13), false);
    assert.equal(p.focused(), false);
    assert.equal(p.press(38), false);
    assert.equal(p.panel.isOpen(), false);
  }
});

test('YouTube repaint preserves title focus until the bar loses focus or the route changes', () => {
  const p = setup();
  delete p.bar.__instance.props.focused;
  p.bar.classList.add('zylon-focus');
  assert.equal(p.press(38), true);
  p.title.classList.remove('ytaf-chapter-focused');
  p.observers[0]();
  assert.equal(p.focused(), true);
  p.bar.classList.remove('zylon-focus');
  p.observers[0]();
  assert.equal(p.focused(), false);
  p.bar.classList.add('zylon-focus');
  assert.equal(p.press(13), false);
  p.press(38);
  p.win.events.hashchange();
  assert.equal(p.focused(), false);
  assert.equal(p.press(13), false);
});

test('only name hits intercept pointer/mouse down, up and click before YouTube can seek', () => {
  const p = setup();
  assert.ok(p.title.classList.contains('ytaf-chapter-trigger'));
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    assert.equal(p.send(type, p.bar, {clientX: 120, clientY: 165}), false);
    assert.equal(p.send(type, p.bar, {clientX: 120, clientY: 115}), true);
    assert.equal(p.panel.isOpen(), type === 'click');
  }
  assert.equal(p.selected(), 'Chapter 1');
  assert.equal(p.video.currentTime, 108);
  assert.equal(p.send('click', p.rows()[4]), true);
  assert.equal(p.video.currentTime, 240);
  assert.equal(p.video.paused, true);
  assert.equal(p.panel.isOpen(), false);
});

test('wheel press confirms the new selection at the old cursor location until the pointer moves', () => {
  const p = setup();
  p.send('click', p.title);
  const root = p.doc.querySelector('.ytaf-chapter-overlay');
  const point = {clientX: 450, clientY: 250};
  const row = p.rows()[1];
  assert.equal(p.send('wheel', row, {deltaY: 1, ...point}), true);
  root.events.mousemove({target: row, ...point});
  assert.equal(p.selected(), 'Chapter 2');
  p.send('click', row, point);
  assert.equal(p.video.currentTime, 120);
  assert.equal(p.send('wheel', row, {deltaY: 1}), false);
  p.panel.toggle();
  p.send('wheel', p.rows()[2], {deltaY: -1, ...point});
  p.doc.querySelector('.ytaf-chapter-overlay').events.mousemove({target: p.rows()[5], clientX: 450, clientY: 400});
  assert.equal(p.selected(), 'Chapter 5');
  p.send('click', p.rows()[5]);
  assert.equal(p.video.currentTime, 300);
});

test('bounded list scrolls without seeking, Back cancels, held OK cannot toggle playback', () => {
  const p = setup();
  assert.equal(p.press(13), false);
  p.panel.toggle();
  for (let i = 0; i < 12; i++) p.press(40);
  assert.equal(p.rows().length, 7);
  assert.equal(p.selected(), 'Chapter 9');
  assert.equal(p.press(461), true);
  assert.equal(p.press(461), false);
  assert.equal(p.video.currentTime, 108);
  p.panel.toggle();
  p.press(38);
  assert.equal(p.send('keydown', p.doc.body, {keyCode: 13}), true);
  assert.equal(p.send('keydown', p.doc.body, {keyCode: 13}), true);
  assert.equal(p.send('keyup', p.doc.body, {keyCode: 13}), true);
  assert.equal(p.send('click', p.doc.body, {detail: 0}), true);
  assert.equal(p.video.currentTime, 0);
  assert.equal(p.press(13), false);
});

test('re-rendering or hiding the controls is safe and changing the video invalidates the jump', () => {
  const p = setup();
  p.title.classList.remove('ytaf-chapter-trigger');
  p.observers[0]();
  assert.ok(p.title.classList.contains('ytaf-chapter-trigger'));
  p.send('click', p.title);
  p.bar.__instance.props.isHidden = true;
  p.observers[0]();
  assert.equal(p.title.classList.contains('ytaf-chapter-trigger'), false);
  assert.equal(p.panel.isOpen(), true);
  p.video.currentTime = 125;
  p.doc.events.timeupdate({target:p.video});
  assert.equal(p.selected(), 'Chapter 1');
  assert.equal(p.rows()[2]['aria-current'], 'true');
  p.data.video_id = 'lmnopqrstuv';
  p.press(13);
  assert.equal(p.video.currentTime, 125);
  assert.equal(p.panel.isOpen(), false);
  assert.equal(p.panel.toggle(), false);
});

test('hidden bars, live streams, missing chapters and other menus leave native controls alone', () => {
  const p = setup();
  p.bar.__instance.props.isHidden = true;
  assert.equal(p.send('mousedown', p.title), false);
  assert.equal(p.panel.toggle(), true);
  p.doc.events['ytaf-ui-visibility-changed']({detail: {open: true}});
  assert.equal(p.panel.isOpen(), false);
  assert.equal(p.panel.toggle(), false);
  p.doc.events['ytaf-ui-visibility-changed']({detail: {open: false}});
  p.bar.__instance.props.isHidden = false;
  p.data.isLive = true;
  assert.equal(p.send('click', p.title), false);
  p.data.isLive = false;
  p.chapters.length = 0;
  assert.equal(p.send('click', p.title), false);
  assert.equal(p.panel.toggle(), false);
});
