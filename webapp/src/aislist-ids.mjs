/* global __YTAF_AISLIST_IDS__ */

// Only the preload imports this module. Each sorted record omits the common UC.
const ids =
  typeof __YTAF_AISLIST_IDS__ === 'undefined' ? '' : __YTAF_AISLIST_IDS__;
const width = 22;

export function isListedId(id) {
  if (typeof id !== 'string' || id.length !== 24 || !id.startsWith('UC')) {
    return false;
  }
  const key = id.slice(2);
  let low = 0;
  let high = ids.length / width;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const offset = middle * width;
    const candidate = ids.slice(offset, offset + width);
    if (key === candidate) return true;
    if (key < candidate) high = middle;
    else low = middle + 1;
  }
  return false;
}
