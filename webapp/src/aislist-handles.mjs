/* global __YTAF_AISLIST_HANDLES__ */

// Handles are only needed in the main bundle. Each @ starts a sorted entry
// and the extra @ at the end terminates the last one.
const handles =
  typeof __YTAF_AISLIST_HANDLES__ === 'undefined'
    ? ''
    : __YTAF_AISLIST_HANDLES__;

export function isListedHandle(handle) {
  if (typeof handle !== 'string' || !handle.startsWith('@')) return false;
  const key = handle.toLowerCase();
  let low = 0;
  let high = handles.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const start = handles.lastIndexOf('@', middle);
    const end = handles.indexOf('@', middle + 1);
    const candidate = handles.slice(start, end);
    if (key === candidate) return true;
    if (key < candidate) high = start;
    else low = end;
  }
  return false;
}
