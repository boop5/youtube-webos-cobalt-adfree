import { readFileSync } from 'node:fs';

function readData(name) {
  return readFileSync(new URL('./data/' + name, import.meta.url), 'utf8');
}

function entries(text, title) {
  const lines = text.split(/\r?\n/);
  const data = lines.filter((line) => line && !line.startsWith('!'));
  const count = /^! Total Channels: (\d+)(?: \(unique channel IDs\))?$/m.exec(
    text
  );
  if (
    !lines.includes('! Title: AISList - ' + title) ||
    !lines.includes('! License: CC BY-NC 4.0') ||
    !data.length ||
    data.length !== Number(count?.[1])
  ) {
    throw new Error('Invalid AiSList ' + title + ' header or entry count');
  }
  return data;
}

// Keep the full source snapshots in data/. Only the build process needs to
// allocate a collection per list. The TV can search the packed strings directly.
export function packAiSList(
  idText = readData('aislist_blocklist_channelids.txt'),
  handleText = readData('aislist_blocklist.txt')
) {
  const ids = new Set();
  const handles = new Set();
  const channelId = /^UC[A-Za-z0-9_-]{22}$/;
  for (const id of entries(idText, 'Blocklist (Channel IDs)')) {
    if (!channelId.test(id)) throw new Error('Invalid AiSList channel ID');
    ids.add(id.slice(2));
  }
  for (const entry of entries(handleText, 'Blocklist')) {
    // The upstream handle list also permits channel IDs.
    if (channelId.test(entry)) {
      ids.add(entry.slice(2));
      continue;
    }
    const handle = decodeURIComponent(entry).toLowerCase();
    if (!/^@[\p{L}\p{M}\p{N}_.·-]+$/u.test(handle)) {
      throw new Error('Invalid AiSList handle');
    }
    handles.add(handle);
  }
  return {
    ids: [...ids].sort().join(''),
    handles: [...handles].sort().join('') + '@'
  };
}
