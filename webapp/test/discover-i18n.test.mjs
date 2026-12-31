import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverLanguages, discoverText } from '../src/languages/discover.mjs';
import { queueLanguages } from '../src/languages/queue.mjs';

test('all supported locales have their own Discover labels, including loading and failure states', () => {
  assert.deepEqual([...discoverLanguages].sort(), [...queueLanguages].sort());
  const keys = [
    'title', 'enter', 'shuffle', 'loading', 'retry', 'empty', 'unavailable', 'signin',
    'mix', 'because', 'subscriptions', 'back', 'more', 'further'
  ];
  for (const language of discoverLanguages) {
    for (const key of keys) {
      const label = discoverText(key, [language]).trim();
      assert.ok(label && label !== key, language + ' ' + key);
      if (language !== 'en') assert.notEqual(label, discoverText(key, ['en']), language + ' ' + key);
    }
    assert.match(discoverText('enter', [language]), /OK/);
    assert.match(discoverText('signin', [language]), /YouTube/);
  }
});

test('Discover resolves regional preferences and falls back to English', () => {
  assert.equal(discoverText('title', ['de-DE']), 'Entdecken');
  assert.equal(discoverText('further', ['xx', 'de-AT']), 'Weitere Entdeckungen');
  assert.equal(discoverText('shuffle', ['pt_BR']), 'Embaralhar');
  assert.equal(discoverText('shuffle', ['pt-PT']), 'Baralhar');
  assert.equal(discoverText('title', ['no-NO']), 'Oppdag');
  assert.equal(discoverText('further', ['xx']), 'More to discover');
  assert.equal(discoverText('unknown', []), 'unknown');
});
