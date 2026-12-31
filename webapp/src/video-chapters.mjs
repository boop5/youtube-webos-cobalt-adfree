function chapterTitle(value) {
  if (typeof value === 'string') return value.trim();
  const text = value?.simpleText ?? value?.content;
  if (typeof text === 'string') return text.trim();
  if (!Array.isArray(value?.runs)) return '';
  return value.runs
    .map((run) => (typeof run?.text === 'string' ? run.text : ''))
    .join('')
    .trim();
}

// TVHTML5 resolves chapter markers into a time-ordered array in seconds.
// Other marker types (e.g. live highlights) live in separate lists.
export function readVideoChapters(renderer, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const source = renderer?.__instance?.props?.data?.chapters;
  if (!Array.isArray(source)) return [];

  const chapters = [];
  for (const item of source) {
    const start = item?.start;
    if (!Number.isFinite(start) || start < 0 || start >= duration) continue;
    const previous = chapters[chapters.length - 1];
    if (previous && start <= previous.start) continue;
    const title = chapterTitle(item.title);
    if (!title) continue;

    // The progress bar can merge very narrow chapters into the preceding
    // segment for display. Keep all jump targets and trim overlapping ends.
    if (previous) previous.end = Math.min(previous.end, start);
    const end =
      Number.isFinite(item.end) && item.end > start
        ? Math.min(item.end, duration)
        : duration;
    chapters.push({ title, start, end });
  }
  return chapters;
}

export function chapterIndexAt(chapters, seconds) {
  return chapters.findIndex(
    ({ start, end }) => start <= seconds && seconds < end
  );
}

export function formatChapterTime(seconds) {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return (hours ? hours + ':' + pad(minutes) : minutes) + ':' + pad(whole % 60);
}
