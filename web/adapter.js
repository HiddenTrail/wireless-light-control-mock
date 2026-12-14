import { Engine } from './engine/engine.js';
import { FIXTURES, fixtureView } from './adapter-model.js';
import { bug } from './bugs.js';

// Same key the main app saves to; the adapter only reads it.
const KEY = 'wireless-light-control-mock/state';
const room = document.getElementById('room');
const source = document.getElementById('source');

room.innerHTML = FIXTURES.map(
  (f) => `<div class="fx ${f.kind}" id="fx-${f.id}" data-testid="fixture-${f.id}">
    <div class="glow"></div><div class="body"></div>
    <div class="label">${f.label}<small></small></div>
  </div>`,
).join('');

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? Engine.fromExport(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function paint() {
  const engine = load();
  source.textContent = engine ? 'following the main app' : 'no state saved yet: open the main app';
  for (const f of FIXTURES) {
    const v = fixtureView(f, engine?.state.devices.find((d) => d.id === f.deviceId));
    const el = document.getElementById('fx-' + f.id);
    el.dataset.status = v.status;
    el.dataset.lit = String(v.status === 'on');
    el.dataset.level = String(v.level);
    el.style.setProperty('--c', v.rgb.join(' '));
    el.style.setProperty('--k', v.level / 100);
    el.querySelector('small').textContent = v.status === 'on' ? `${v.level}%` : v.status;
  }
}

// 'storage' fires when another tab (the main app) saves its state.
window.addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) setTimeout(paint, bug('bug8') ? 3000 : 0);
});
paint();
