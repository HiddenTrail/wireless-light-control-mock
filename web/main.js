import { Engine } from './engine/engine.js';
import { parseRefKey } from './engine/state.js';
import { $, $$ } from './ui/helpers.js';
import { renderPhone, cardInner } from './ui/phone.js';
import { renderSim } from './ui/sim.js';
import { actions, changes, inputs } from './ui/phone-actions.js';

const KEY = 'wireless-light-control-mock/state';

function loadEngine() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return Engine.fromExport(JSON.parse(raw));
  } catch (e) {
    console.warn('Ignoring saved state:', e.message);
  }
  return new Engine();
}

const engine = loadEngine();
const app = {
  engine,
  ui: { tab: 'lum', netId: null, sheet: null, running: false, speed: 60, galleryPage: null, galleryEdit: false, advTo: '18:00' },
  dragging: false,
  render: () => {},
};
// Hook for demos and test automation: window.mock.engine drives the same state the UI shows.
window.mock = app;

const phoneEl = $('#phone');
const simEl = $('#sim');
const toastEl = $('#toast');

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 3500);
}

// Rendering is batched; a text/slider field being edited is not replaced under the user's hands.
const TYPING = 'input[type=range],input[type=text],input[type=number],input[type=time],input[type=color],textarea';
const editing = (root) => root.contains(document.activeElement) && document.activeElement.matches(TYPING);
let scheduled = false;
let forced = false;
app.render = (force = false) => {
  forced = forced || force;
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    const f = forced;
    forced = false;
    paint(f);
  }, 0);
};

function replace(root, html, scrollSelectors) {
  const scrolls = scrollSelectors.map((s) => $(s, root)?.scrollTop ?? 0);
  root.innerHTML = html;
  scrollSelectors.forEach((s, i) => {
    const el = $(s, root);
    if (el) el.scrollTop = scrolls[i];
  });
}

function paint(force) {
  if (force || !editing(simEl)) replace(simEl, renderSim(app), []);
  if (app.dragging) {
    $$('[data-gesture]', phoneEl).forEach((c) => (c.innerHTML = cardInner(engine, c.dataset.ref)));
    return;
  }
  if (force || !editing(phoneEl)) replace(phoneEl, renderPhone(app), ['.screen', '.sheet-body']);
}

// ---- persistence ----
let saveTimer;
engine.subscribe(() => {
  app.render();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(engine.exportState()));
    } catch (e) {
      console.warn('Could not save state:', e.message);
    }
  }, 400);
});

// ---- simulator actions ----
const simActions = {
  runToggle: () => (app.ui.running = !app.ui.running),
  adv: (a, el) => engine.advance(Number(el.dataset.sec)),
  advTo: () => {
    app.ui.advTo = $('#advTo').value || '18:00';
    engine.advanceTo(app.ui.advTo);
  },
  press: (a, el) => engine.pressSwitch(el.dataset.id, Number(el.dataset.btn), { holdSeconds: Number(el.dataset.hold || 0) }),
  motion: (a, el) => engine.detectMotion(el.dataset.id),
  export: () => {
    const blob = new Blob([JSON.stringify(engine.exportState(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'wireless-light-control-mock.json';
    a.click();
    URL.revokeObjectURL(a.href);
  },
  reset: () => {
    if (!confirm('Reset all state? Networks, scenes and timers will be lost.')) return;
    engine.reset();
    app.ui.netId = null;
    app.ui.sheet = null;
  },
};
const simChanges = {
  speed: (a, el) => (app.ui.speed = Number(el.value)),
  range: (a, el) => engine.setInRange(el.dataset.id, el.checked),
  lux: (a, el) => engine.setLux(el.dataset.id, Number(el.value)),
  import: (a, el) => {
    const file = el.files[0];
    if (!file) return;
    file.text().then((text) => {
      try {
        engine.importState(JSON.parse(text));
        app.ui.netId = null;
        app.ui.sheet = null;
      } catch (e) {
        toast(e.message);
      }
      app.render(true);
    });
  },
};

function run(fn, el, ev) {
  try {
    fn(app, el, ev);
  } catch (e) {
    toast(e.message);
  }
  app.render(true);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  const fn = el && (actions[el.dataset.action] || simActions[el.dataset.action]);
  if (fn) run(fn, el, e);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  const fn = el && (changes[el.dataset.change] || simChanges[el.dataset.change]);
  if (!fn) return;
  if (el.matches(TYPING)) el.blur();
  run(fn, el, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  try {
    inputs[el.dataset.input](app, el, e);
  } catch (err) {
    toast(err.message);
  }
});
// Range sliders are replaced after release so the thumb is not rebuilt mid-drag.
document.addEventListener('pointerup', () => {
  if (document.activeElement?.matches('input[type=range]')) {
    document.activeElement.blur();
    app.render(true);
  }
});

// ---- gestures on luminaire / group cards ----
// Tap = on/off, horizontal swipe = dim, vertical swipe = colour temperature, long-press = details.
let g = null;
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-gesture]');
  if (!el) return;
  const ds = engine.targets(parseRefKey(el.dataset.ref));
  const first = ds[0];
  g = {
    el, ref: parseRefKey(el.dataset.ref), x: e.clientX, y: e.clientY, mode: null, long: false,
    level: first ? (first.state.on ? first.state.level : 0) : 0,
    cct: ds.find((d) => d.profile === 'tw')?.state.cct,
    width: el.getBoundingClientRect().width,
  };
  g.timer = setTimeout(() => {
    if (g && !g.mode) {
      g.long = true;
      app.ui.sheet = { type: 'detail', ref: el.dataset.ref };
      app.render(true);
    }
  }, 500);
});
document.addEventListener('pointermove', (e) => {
  if (!g || g.long) return;
  const dx = e.clientX - g.x;
  const dy = e.clientY - g.y;
  if (!g.mode) {
    if (Math.abs(dx) > 8) g.mode = 'dim';
    else if (Math.abs(dy) > 8 && g.cct != null) g.mode = 'cct';
    if (!g.mode) return;
    clearTimeout(g.timer);
    app.dragging = true;
  }
  if (g.mode === 'dim') {
    const level = Math.max(0, Math.min(100, Math.round(g.level + (dx / g.width) * 100)));
    engine.control(g.ref, { on: level > 0, level });
  } else {
    engine.control(g.ref, { cct: Math.max(2700, Math.min(6500, Math.round((g.cct - dy * 20) / 100) * 100)) });
  }
});
function endGesture() {
  if (!g) return;
  clearTimeout(g.timer);
  const { mode, long, ref } = g;
  g = null;
  app.dragging = false;
  if (!mode && !long) engine.toggle(ref);
  app.render(true);
}
document.addEventListener('pointerup', endGesture);
document.addEventListener('pointercancel', endGesture);

// ---- simulated clock runner ----
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  if (app.ui.running) engine.advance(dt * app.ui.speed);
}, 250);

paint(true);
