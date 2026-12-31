import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscoverPanel } from '../src/discover-panel.mjs';

class Node {
  constructor() {
    this.children = [];
    this.style = {};
    this.listeners = {};
    this.className = '';
    this.text = '';
    this.classList = { toggle: (key, active) => {
      const names = this.className.split(' ').filter(name => name !== key);
      if (active) names.push(key);
      this.className = names.join(' ');
    } };
  }
  set textContent(value) { this.children = []; this.text = value; }
  get textContent() { return this.text + this.children.map(node => node.textContent).join(' '); }
  setAttribute() {}
  appendChild(node) { node.parentNode = this; this.children.push(node); }
  removeChild(node) { this.children = this.children.filter(child => child !== node); }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  find(name) {
    return this.children.flatMap(child => [
      ...(child.className.split(' ').includes('ytaf-discover-' + name) ? [child] : []),
      ...child.find(name)
    ]);
  }
}

const LEFT = 37, UP = 38, RIGHT = 39, DOWN = 40, OK = 13, BACK = 461;
const shelf = (title, count = 6) => ({ title, items: Array.from({ length: count }, (_, i) => ({
  id: title + i, title: title + i, channel: 'Maker', duration: '8:17'
})) });

function setup(t, respond) {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  let active = false, interval;
  const win = new Node(), doc = new Node(), body = new Node(), loads = [], played = [];
  win.innerWidth = 1920;
  win.setInterval = fn => { interval = fn; return 1; };
  win.clearInterval = () => { interval = null; };
  doc.body = body;
  doc.createElement = () => new Node();
  doc.querySelector = () => ({ getBoundingClientRect: () => ({ right: 410 }) });
  const panel = createDiscoverPanel({
    win, doc, t: key => key, focused: () => active,
    load(request) {
      loads.push(request);
      respond?.(request);
      return () => { request.cancelled = true; };
    },
    play(id) { assert.equal(panel.isOpen(), false); played.push(id); }
  });
  function send(type, options = {}, node = win) {
    let consumed = false;
    node.listeners[type]({ type, ...options, preventDefault() { consumed = true; }, stopPropagation() {} });
    return consumed;
  }
  const tick = (ms = 1000) => t.mock.timers.tick(ms);
  function press(keyCode) {
    tick();
    const taken = send('keydown', { keyCode });
    assert.equal(send('keyup', { keyCode }), taken);
    return taken;
  }
  const focus = value => { active = value; interval?.(); };
  const preview = () => { focus(true); panel.preview(); };
  const selected = () => body.find('selected').map(node => node.textContent).join();
  const click = name => send('click', { target: body.find(name)[0] });
  return { win, doc, body, panel, selected, send, focus, preview, tick, press, click, played, loads };
}

test('guide preview stays local and leaves navigation to YouTube until explicitly entered', t => {
  const p = setup(t);
  assert.equal(p.press(RIGHT), false);
  p.preview();
  p.panel.preview();
  assert.equal(p.body.children.length, 1);
  assert.equal(p.body.children[0].style.left, '410px');
  assert.match(p.body.textContent, /enter/);
  for (const key of [UP, DOWN, LEFT, BACK]) assert.equal(p.press(key), false);
  assert.equal(p.loads.length, 0);
  assert.equal(p.press(RIGHT), true);
  assert.match(p.body.textContent, /loading/);
  p.panel.preview();
  assert.equal(p.loads.length, 1);
  p.press(LEFT);
  assert.equal(p.loads[0].cancelled, true);
  p.loads[0].onRows([shelf('late')]);
  assert.match(p.body.textContent, /enter/);
  assert.equal(p.press(BACK), false);
  p.focus(false);
  assert.equal(p.panel.isOpen(), false);
});

test('holding OK and synthetic clicks cannot start a video or leak into playback', t => {
  const p = setup(t, req => { req.onRows([shelf('Box')]); req.onDone(); });
  p.focus(true); // OK can precede the guide's own preview command.
  for (let i = 0; i < 10; i++) {
    assert.ok(p.send('keydown', { keyCode: OK }));
    p.tick(150);
  }
  assert.ok(p.send('keypress', { keyCode: OK }));
  assert.ok(p.send('keyup', { keyCode: OK }));
  assert.ok(p.click('thumb'));
  assert.deepEqual(p.played, []);
  assert.equal(p.loads.length, 1);
  p.press(OK);
  assert.deepEqual(p.played, ['Box0']);
  assert.ok(p.send('click', { target: p.body }));
  p.tick();
  assert.equal(p.send('click', { target: p.body }), false);
});

test('only an explicit click on the focused Discover entry starts loading', t => {
  const p = setup(t);
  const target = { closest: () => target };
  assert.equal(p.send('click', { target }), false);
  p.preview();
  assert.ok(p.send('mousedown', { target }));
  assert.equal(p.loads.length, 0);
  assert.ok(p.send('click', { target }));
  assert.equal(p.loads.length, 1);
  p.loads[0].onRows([shelf('A')]);
  assert.ok(p.send('click', { target }));
  assert.equal(p.loads.length, 1);
  assert.deepEqual(p.played, []);
});

test('a bounded viewport follows the selected video through progressive row changes', t => {
  const p = setup(t);
  p.preview();
  p.press(OK);
  const rows = [shelf('Wood'), shelf('PCB'), shelf('Print')];
  p.loads[0].onRows(rows);
  assert.equal(p.body.find('card').length, 6);
  assert.match(p.selected(), /Wood0.*Maker/);
  assert.match(p.selected(), /8:17/);
  p.press(RIGHT); p.press(RIGHT); p.press(RIGHT);
  assert.match(p.selected(), /Wood3/);
  p.press(DOWN);
  assert.match(p.selected(), /PCB2/);
  p.loads[0].onRows([shelf('New'), ...rows]);
  assert.match(p.selected(), /PCB2/);
  p.press(DOWN);
  assert.match(p.selected(), /Print2/);
  assert.equal(p.body.find('shelf').length, 2);
  p.press(LEFT); p.press(OK);
  assert.deepEqual(p.played, ['Print1']);
  assert.ok(p.loads[0].cancelled);
});

test('lazy loading runs once per continuation, from deliberate navigation only', t => {
  const p = setup(t);
  p.preview(); p.press(RIGHT);
  const req = p.loads[0];
  let calls = 0;
  req.onRows([shelf('A'), shelf('B'), shelf('C')]);
  const first = p.body.find('card')[0];
  req.onMore(() => { calls++; });
  req.onDone();
  assert.equal(p.body.find('card')[0], first);
  assert.equal(calls, 0);
  p.press(DOWN);
  assert.equal(calls, 1);
  p.press(DOWN); p.press(DOWN);
  assert.equal(calls, 1);
  req.onMore(() => { calls++; });
  req.onDone();
  assert.ok(p.click('more'));
  assert.equal(calls, 2);
  p.press(BACK);
  req.onMore(() => { calls++; });
  assert.match(p.body.textContent, /enter/);
  assert.equal(p.press(DOWN), false);
});

test('the last horizontal item can request a continuation and keeps focus while it loads', t => {
  const p = setup(t);
  p.preview(); p.press(RIGHT);
  const req = p.loads[0];
  req.onRows([shelf('A', 2)]);
  let calls = 0;
  req.onMore(() => { calls++; });
  req.onDone();
  p.press(RIGHT); p.press(RIGHT);
  assert.equal(calls, 1);
  assert.match(p.selected(), /A1/);
  assert.match(p.body.textContent, /loading/);
  req.onRows([shelf('A', 2), shelf('B')]);
  req.onDone();
  assert.match(p.selected(), /A1/);
});

test('an unavailable TV service still lets the viewer retry or exit with Left', t => {
  const p = setup(t, () => { throw new Error('TV data service unavailable'); });
  p.preview(); p.press(OK);
  assert.match(p.body.textContent, /unavailable/);
  assert.equal(p.selected(), 'retry');
  p.press(OK);
  assert.equal(p.loads.length, 2);
  p.press(LEFT);
  assert.match(p.body.textContent, /enter/);
  assert.equal(p.press(LEFT), false);
});

test('retry and shuffle start fresh sessions and ignore stale results', t => {
  const p = setup(t);
  p.preview(); p.press(RIGHT);
  p.loads[0].onDone('signin');
  assert.match(p.body.textContent, /signin/);
  assert.equal(p.selected(), 'retry');
  p.press(OK);
  assert.equal(p.loads[1].shuffle, false);
  p.loads[1].onRows([shelf('Box')]);
  p.loads[1].onDone();
  p.press(UP);
  assert.equal(p.selected(), 'shuffle');
  p.press(OK);
  assert.equal(p.loads[2].shuffle, true);
  p.loads[1].onDone('unavailable');
  p.loads[1].onRows([shelf('late')]);
  assert.match(p.body.textContent, /loading/);
  assert.equal(p.body.find('card').length, 0);
  p.loads[2].onDone();
  assert.match(p.body.textContent, /empty/);
  assert.deepEqual(p.played, []);
});

test('pointer, page arrows and wheel stay inside the panel', t => {
  const p = setup(t);
  p.preview();
  assert.ok(p.click('enter'));
  p.loads[0].onRows([shelf('A'), shelf('B')]);
  assert.ok(p.click('next'));
  assert.match(p.selected(), /A3/);
  assert.ok(p.click('prev'));
  assert.match(p.selected(), /A0/);
  assert.ok(p.send('wheel', { deltaY: 3 }, p.body.children[0]));
  assert.match(p.selected(), /B0/);
  const card = p.body.find('card')[4];
  card.listeners.mousemove();
  assert.match(p.selected(), /B1/);
  assert.ok(p.send('mousedown', { target: card }));
  assert.ok(p.send('click', { target: card }));
  assert.deepEqual(p.played, ['B1']);
});

test('pending loads stop on focus loss, route change, app blur, external click and settings', t => {
  const p = setup(t);
  for (const leave of [
    () => p.focus(false), () => p.send('hashchange'), () => p.send('blur'),
    () => p.send('mousedown', { target: p.body }),
    () => p.send('ytaf-ui-visibility-changed', { detail: { open: true } }, p.doc)
  ]) {
    p.preview(); p.press(RIGHT);
    const request = p.loads.at(-1);
    leave();
    assert.equal(p.panel.isOpen(), false);
    assert.ok(request.cancelled);
    request.onRows([shelf('stale')]);
    request.onDone();
    assert.equal(p.body.children.length, 0);
  }
  assert.equal(p.press(RIGHT), false);
});
