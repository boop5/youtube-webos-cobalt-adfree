import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const KEY = 'ytaf-configuration-cobalt-adfree-v2';
const source =
  readFileSync(new URL('../src/config.js', import.meta.url), 'utf8').replace(
    /export function /g,
    'function '
  ) + '\nthis.api = { configRead, configWrite };';

function load(localStorage) {
  const context = vm.createContext({
    window: { localStorage, dispatchEvent() {} },
    document: { dispatchEvent() {} },
    CustomEvent: class {},
    console: { info() {}, warn() {}, error() {} }
  });
  // Modules are always strict, so evaluate the source the same way.
  vm.runInContext(`'use strict';\n${source}`, context);
  return context.api;
}

test('stored values that are not a config object fall back to defaults', () => {
  for (const stored of ['null', '5', '"text"', '[]', '{broken']) {
    const { configRead } = load({ [KEY]: stored });
    assert.equal(configRead('enableAdBlock'), true, stored);
    assert.equal(configRead('buttonMappings').blue.short, 'visualizer', stored);
  }
});

test('AiSList defaults on for new and existing profiles and remembers opting out', () => {
  assert.equal(load({}).configRead('enableAiSList'), true);
  const storage = { [KEY]: JSON.stringify({ enableAdBlock: false }) };
  const { configRead, configWrite } = load(storage);
  assert.equal(configRead('enableAiSList'), true);
  configWrite('enableAiSList', false);
  assert.equal(configRead('enableAiSList'), false);
  assert.equal(load(storage).configRead('enableAiSList'), false);
});

test('members-only filtering defaults on and remembers the choice across upgrades and restarts', () => {
  assert.equal(load({}).configRead('hideMembersOnlyVideos'), true);
  const storage = { [KEY]: JSON.stringify({ enableAiSList: false, enableAdBlock: false }) };
  const settings = load(storage);
  assert.equal(settings.configRead('hideMembersOnlyVideos'), true);
  settings.configWrite('hideMembersOnlyVideos', false);
  const restored = load(storage);
  assert.equal(restored.configRead('hideMembersOnlyVideos'), false);
  assert.equal(restored.configRead('enableAiSList'), false);
  restored.configWrite('hideMembersOnlyVideos', true);
  assert.equal(load(storage).configRead('hideMembersOnlyVideos'), true);
});

test('watched videos default to hidden on upgrade and the viewer can opt out', () => {
  for (const storage of [{}, { [KEY]: JSON.stringify({ hideMembersOnlyVideos: false }) }]) {
    const settings = load(storage);
    assert.equal(settings.configRead('hideWatchedVideos'), true);
    settings.configWrite('hideWatchedVideos', false);
    assert.equal(load(storage).configRead('hideWatchedVideos'), false);
  }
});

test('sidebar preferences default to visible, persist and tolerate invalid values', () => {
  const storage = { [KEY]: JSON.stringify({ enableShorts: false }) };
  const settings = load(storage);
  assert.equal(settings.configRead('hiddenSidebarItems').length, 0);
  settings.configWrite('hiddenSidebarItems', ['music', 'account']);
  assert.deepEqual([...load(storage).configRead('hiddenSidebarItems')], ['music', 'account']);
  assert.equal(load(storage).configRead('enableShorts'), false);
  for (const invalid of [42, 'home', [null], {}, null]) {
    const store = { [KEY]: JSON.stringify({ hiddenSidebarItems: invalid }) };
    assert.equal(load(store).configRead('hiddenSidebarItems').length, 0);
  }
});

test('a failing localStorage write keeps the setting for the session', () => {
  const storage = new Proxy({}, {
    set() {
      throw new Error('QuotaExceededError');
    }
  });
  const { configRead, configWrite } = load(storage);
  assert.doesNotThrow(() => configWrite('enableAdBlock', false));
  assert.equal(configRead('enableAdBlock'), false);
});
