// SPDX-License-Identifier: GPL-3.0-only
// The guide may arrive after GREEN opens. Keep the switches and their focus
// IDs stable as regional topics appear or the active account changes.
export function createSidebarSettings({ doc, text, queueLabel, checkboxTools, createAction,
  focusItem, entries, read, save }) {
  const labels = new Map([
    ['account', text('sidebarAccount')], ['search', text('sidebarSearch')],
    ['home', text('startupPageHome')], ['library', text('startupPageLibrary')],
    ['subscriptions', text('startupPageSubscriptions')], ['queue', queueLabel],
    ['music', text('sidebarMusic')], ['live', text('sidebarLive')],
    ['movies', text('sidebarMovies')], ['gaming', text('sidebarGaming')],
    ['podcasts', text('sidebarPodcasts')], ['settings', text('sidebarSettings')]
  ]);
  const defaults = Array.from(labels.keys(), key => ({ key }));
  labels.set('shorts', text('startupPageShorts'));
  const list = doc.createElement('div');
  const controls = new Map();
  let rows;
  let hidden;

  function sync() {
    const destinations = rows.filter(row => row.key !== 'account' && !hidden.has(row.key));
    for (const { key } of rows) {
      const { control, hint } = controls.get(key);
      const visible = !hidden.has(key);
      const last = destinations.length === 1 && key === destinations[0].key;
      checkboxTools.setChecked(control.id, visible);
      control.setAttribute('aria-checked', String(visible));
      control.setAttribute('aria-disabled', String(last));
      hint.style.display = last ? 'block' : 'none';
    }
  }

  function toggle(key, visible) {
    const { control } = controls.get(key);
    if (control.getAttribute('aria-disabled') === 'true') {
      checkboxTools.setChecked(control.id, true);
      return;
    }
    if (visible) hidden.delete(key);
    else hidden.add(key);
    sync();
    save(Array.from(hidden));
  }

  const reset = createAction('__sidebar_reset', text('sidebarReset'), () => {
    hidden.clear();
    save([]);
    sync();
    focusItem(controls.get(rows[0].key).control);
  }, list);
  reset.parentElement.classList.add('ytaf-button-map-reset');

  function refresh() {
    const available = entries();
    rows = available?.length ? available : defaults;
    hidden = new Set(read());
    for (const { row } of controls.values()) {
      if (list.contains(row)) list.removeChild(row);
    }
    for (const { key, label, fallback } of rows) {
      if (fallback) hidden.delete(key);
      if (!controls.has(key)) {
        const row = checkboxTools.add('__sidebar_' + key, '', false, value => toggle(key, value),
          { hint: text('sidebarKeepOne') });
        const control = row.children[0];
        control.setAttribute('role', 'switch');
        const description = row.children[1].children;
        controls.set(key, { row, control, title: description[0], hint: description[1] });
      }
      const { row, control, title } = controls.get(key);
      title.textContent = labels.get(key) || label || key;
      control.setAttribute('aria-label', title.textContent);
      list.appendChild(row);
    }
    list.appendChild(reset.parentElement);
    sync();
  }

  return { list, refresh };
}
