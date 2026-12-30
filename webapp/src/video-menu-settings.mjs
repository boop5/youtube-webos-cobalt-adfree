// SPDX-License-Identifier: GPL-3.0-only
// One focus stop per action. The pointer can use the two arrows directly.
export function createVideoMenuSettings({ doc, text, checkboxTools, focusItem, entries, save }) {
  const list = doc.createElement('div');
  const controls = new Map();
  let rows = [];
  let moving = null;

  function stopMoving() {
    if (!moving) return false;
    moving.row.classList.remove('ytaf-moving');
    moving = null;
    return true;
  }

  function persist() {
    save(rows.map(({ key, enabled }) => ({ key, enabled })));
  }

  function updatePositions() {
    rows.forEach(({ key }, index) => {
      const { control, up, down } = controls.get(key);
      up.setAttribute('aria-disabled', String(index === 0));
      down.setAttribute('aria-disabled', String(index === rows.length - 1));
      control.setAttribute('aria-posinset', index + 1);
      control.setAttribute('aria-setsize', rows.length);
    });
  }

  function move(key, step) {
    const index = rows.findIndex(entry => entry.key === key);
    const target = index + step;
    if (index < 0 || !rows[target]) return;
    const { row, control } = controls.get(key);
    const other = controls.get(rows[target].key).row;
    // Move the neighbour so the focused switch stays mounted.
    if (step > 0) list.insertBefore(other, row);
    else list.insertBefore(other, row.nextSibling);
    [rows[index], rows[target]] = [rows[target], rows[index]];
    updatePositions();
    persist();
    focusItem(control);
  }

  function createRow(key) {
    const row = doc.createElement('div');
    row.classList.add('ytaf-menu-row');
    const id = '__video_menu_' + controls.size;
    const toggle = checkboxTools.add(id, '', false, enabled => {
      stopMoving();
      rows.find(entry => entry.key === key).enabled = enabled;
      control.setAttribute('aria-checked', String(enabled));
      persist();
    });
    const control = toggle.children[0];
    const label = toggle.children[1];
    control.setAttribute('role', 'switch');
    control.dataset.ytafControl = 'action';
    control.dataset.videoMenuKey = key;
    control.__ytafActivate = () => {
      if (!stopMoving()) checkboxTools.toggleCheck(id);
    };
    row.appendChild(toggle);
    function arrow(symbol, step) {
      const button = doc.createElement('div');
      button.classList.add('ytaf-menu-arrow');
      button.setAttribute('role', 'button');
      button.textContent = symbol;
      button.addEventListener('click', () => {
        stopMoving();
        move(key, step);
      });
      row.appendChild(button);
      return button;
    }
    return { row, control, label, up: arrow('↑', -1), down: arrow('↓', 1) };
  }

  const reset = doc.createElement('div');
  reset.classList.add('choice-wrapper', 'ytaf-button-map-reset');
  const button = doc.createElement('div');
  button.id = '__video_menu_reset';
  button.classList.add('choice-value');
  button.setAttribute('tabindex', 1800);
  button.setAttribute('role', 'button');
  button.dataset.ytafControl = 'action';
  button.textContent = text('videoMenuReset');
  button.__ytafActivate = () => {
    save([]);
    refresh();
    focusItem(rows.length ? controls.get(rows[0].key).control : button);
  };
  button.addEventListener('focus', () => reset.classList.add('ytaf-focused'));
  button.addEventListener('blur', () => reset.classList.remove('ytaf-focused'));
  reset.addEventListener('click', () => {
    if (Number(reset.dataset.ytafIgnoreClickUntil || 0) <= Date.now()) button.__ytafActivate();
  });
  reset.appendChild(button);

  function refresh() {
    stopMoving();
    rows = entries();
    for (const { key, label, enabled } of rows) {
      if (!controls.has(key)) controls.set(key, createRow(key));
      const view = controls.get(key);
      view.label.textContent = label;
      view.control.setAttribute('aria-label', label);
      view.control.setAttribute('aria-checked', String(enabled));
      view.up.setAttribute('aria-label', label + ' ↑');
      view.down.setAttribute('aria-label', label + ' ↓');
      list.appendChild(view.row);
      checkboxTools.setChecked(view.control.id, enabled);
    }
    updatePositions();
    list.appendChild(reset);
  }

  function direction(dir, origin) {
    const key = origin?.dataset?.videoMenuKey;
    if (!key) return false;
    const view = controls.get(key);
    if (dir === 'right') {
      moving = view;
      view.row.classList.add('ytaf-moving');
      return true;
    }
    if (moving !== view) return false;
    if (dir === 'left') return stopMoving();
    move(key, dir === 'up' ? -1 : 1);
    return true;
  }

  return { list, refresh, direction, stopMoving };
}
