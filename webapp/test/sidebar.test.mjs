import test from 'node:test';
import assert from 'node:assert/strict';
import { filterSidebar, sidebarKey } from '../src/sidebar.mjs';
import { extendGuide } from '../src/video-queue.mjs';

const section = (...items) => ({ guideSectionRenderer: { items } });
const entry = (navigationEndpoint, title = 'Localized') => ({
  guideEntryRenderer: { navigationEndpoint, formattedTitle: { simpleText: title } }
});
const browse = (browseId, title) => entry({ browseEndpoint: { browseId } }, title);
const account = { guideAccountEntryRenderer: { title: { simpleText: 'Private name' } } };
const settings = entry({ applicationSettingsEndpoint: {} });
const home = browse('FEtopics');
const library = browse('FElibrary');
const menu = () => ({
  topbar: section(account),
  items: [section(entry({ searchEndpoint: {} }), home, library, browse('FEsubscriptions')),
    section(...['music', 'live', 'movies', 'gaming', 'podcasts'].map(id => browse('FEtopics_' + id)))],
  footer: section(settings)
});
const keys = guide => [guide.topbar, ...guide.items, guide.footer]
  .flatMap(row => (row?.guideSectionRenderer.items || []).map(sidebarKey));

test('all requested switches hide just their own row, independent of title and section', () => {
  const expected = ['account', 'search', 'home', 'library', 'subscriptions', 'queue',
    'music', 'live', 'movies', 'gaming', 'podcasts', 'settings'];
  for (const hidden of expected) {
    const guide = menu();
    extendGuide(guide, () => 'Warteschlange');
    const options = filterSidebar(guide, [hidden]);
    assert.deepEqual(options.map(row => row.key), expected);
    assert.deepEqual(keys(guide), expected.filter(key => key !== hidden));
    assert.ok(!JSON.stringify(options).includes('Private name'));
  }
});

test('account, settings and regional topics work in ordinary sections without touching unrelated items', () => {
  const unknown = browse('UCcustom', 'Gaming');
  const news = browse('FEtopics_news', 'Nachrichten');
  const guide = { items: [section(account, home, unknown, news, settings)] };
  const before = structuredClone(guide);
  const options = filterSidebar(guide, []);
  assert.deepEqual(guide, before);
  assert.equal(options.find(opt => opt.key === 'FEtopics_news').label, 'Nachrichten');
  filterSidebar(guide, ['account', 'settings', 'gaming', 'FEtopics_news']);
  assert.deepEqual(guide.items[0].guideSectionRenderer.items, [home, unknown]);
  assert.equal(sidebarKey(entry({ signalNavigationEndpoint: { signal: 'ACCOUNT_SETTINGS' } })), 'account');
  assert.equal(sidebarKey({ guideEntryRenderer: { icon: { iconType: 'SIGN_IN' } } }), 'account');
  assert.equal(sidebarKey({ guideEntryRenderer: { icon: { iconType: 'PLAYLISTS' } } }), undefined);
});

test('focus follows the selected destination through the topbar, main sections, footer and live reset', () => {
  const guide = menu();
  guide.selectedIndex = 9;
  extendGuide(guide, () => 'Queue');
  assert.equal(guide.selectedIndex, 10);
  filterSidebar(guide, ['queue']);
  assert.equal(guide.selectedIndex, 9);
  filterSidebar(guide, ['account', 'library', 'music']);
  assert.equal(guide.selectedIndex, 7);
  const reset = menu();
  filterSidebar(reset, [], guide);
  assert.equal(reset.selectedIndex, 9);
  const next = menu();
  filterSidebar(next, ['settings'], reset);
  assert.equal(next.selectedIndex, 1);
  next.selectedIndex = -1;
  const noAccount = menu();
  filterSidebar(noAccount, ['account', 'search'], next);
  assert.equal(noAccount.selectedIndex, 0);
});

test('a reduced guide after an account switch still has a valid focus target', () => {
  const guide = { items: [section(home, library)] };
  const choices = filterSidebar(guide, ['home', 'library', 'settings']);
  assert.deepEqual(keys(guide), ['home']);
  assert.equal(guide.selectedIndex, 0);
  assert.equal(choices.find(row => row.fallback).key, 'home');
  const one = { items: [section(home, library)] };
  filterSidebar(one, ['home']);
  assert.deepEqual(keys(one), ['library']);
  assert.equal(one.selectedIndex, 0);
  const inline = { items: [section(account, home, settings)] };
  filterSidebar(inline, ['home', 'settings']);
  assert.deepEqual(keys(inline), ['account', 'home']);
});
