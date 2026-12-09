// Event handlers for the phone UI. Each handler is (app, el, event); errors are shown as a toast by main.js.
import { $, $$, unhex } from './helpers.js';
import { parseRefKey } from '../engine/state.js';
import { currentNet } from './phone.js';

const phone = () => document.getElementById('phone');
const field = (name) => $(`[name="${name}"]`, phone());
const val = (name) => field(name)?.value;
const num = (name, dflt = 0) => (field(name) && field(name).value !== '' ? Number(field(name).value) : dflt);

// Snapshot of each luminaire's current state, used by scene capture.
function capture(app, net) {
  return app.engine.devicesOf(net.id).filter((d) => d.type === 'luminaire').map((d) => {
    const { activeSource, ...state } = structuredClone(d.state);
    return { deviceId: d.id, state };
  });
}

function syncScene(app) {
  const d = app.ui.sheet.draft;
  if (field('name')) d.name = val('name');
  if (field('type')) d.type = val('type');
  if (d.type === 'animation') {
    d.loop = !!field('loop')?.checked;
    d.steps.forEach((s, i) => {
      s.fade = num(`step-fade-${i}`, s.fade);
      s.hold = num(`step-hold-${i}`, s.hold);
    });
  }
  if (d.type === 'circadian') {
    d.keyframes.forEach((k, i) => {
      k.time = val(`kf-time-${i}`) || k.time;
      k.level = num(`kf-level-${i}`, k.level);
      const cct = val(`kf-cct-${i}`);
      if (cct === '') delete k.cct;
      else k.cct = Number(cct);
    });
  }
}

function syncTimer(app) {
  const d = app.ui.sheet.draft;
  d.sceneId = val('scene') ?? d.sceneId;
  d.trigger = val('trigger') ?? d.trigger;
  if (field('time')) d.time = val('time');
  d.offset = num('offset', 0);
  d.fadeIn = num('fadeIn', 0);
  d.days = [0, 1, 2, 3, 4, 5, 6].filter((i) => field(`day-${i}`)?.checked);
  d.enabled = !!field('enabled')?.checked;
}

const newSceneDraft = (net) => ({ id: null, name: `Scene ${net.scenes.length + 1}`, type: 'static', loop: false, targets: [], steps: [], keyframes: [] });
const newTimerDraft = (net) => ({ id: null, sceneId: net.scenes[0]?.id, trigger: 'time', time: '18:00', offset: 0, fadeIn: 0, days: [0, 1, 2, 3, 4, 5, 6], enabled: true });

export const actions = {
  tab: (app, el) => {
    app.ui.tab = el.dataset.tab;
    app.ui.sheet = null;
  },
  closeSheet: (app) => (app.ui.sheet = null),
  toggleRef: (app, el) => app.engine.toggle(parseRefKey(el.dataset.ref)),

  // first-time flow and network management
  firstCreate: (app) => {
    const ids = $$('input[name="pair"]:checked', phone()).map((c) => c.value);
    const name = $('#newNetName', phone()).value.trim() || 'My network';
    app.ui.netId = app.engine.createNetwork({ name, deviceIds: ids }).id;
    app.ui.tab = 'lum';
  },
  newNetwork: (app) => {
    app.ui.netId = app.engine.createNetwork({ name: `Network ${app.engine.state.networks.length + 1}` }).id;
  },
  deleteNetwork: (app) => {
    app.engine.deleteNetwork(app.ui.netId);
    app.ui.netId = null;
  },
  pair: (app, el) => app.engine.pairDevice(app.ui.netId, el.dataset.id),
  unpair: (app, el) => app.engine.unpairDevice(el.dataset.id),

  // groups
  newGroup: (app) => (app.ui.sheet = { type: 'group', draft: { id: null, name: `Group ${currentNet(app).groups.length + 1}`, deviceIds: [] } }),
  editGroup: (app, el) => {
    const g = app.engine.group(el.dataset.id);
    app.ui.sheet = { type: 'group', draft: { id: g.id, name: g.name, deviceIds: [...g.deviceIds] } };
  },
  saveGroup: (app) => {
    const d = app.ui.sheet.draft;
    const payload = { name: val('name'), deviceIds: $$('input[name="member"]:checked', phone()).map((c) => c.value) };
    if (d.id) app.engine.updateGroup(d.id, payload);
    else app.engine.createGroup(app.ui.netId, payload);
    app.ui.sheet = null;
  },
  deleteGroup: (app) => {
    app.engine.deleteGroup(app.ui.sheet.draft.id);
    app.ui.sheet = null;
  },

  // scenes
  newScene: (app) => (app.ui.sheet = { type: 'scene', draft: newSceneDraft(currentNet(app)) }),
  editScene: (app, el) => {
    const s = currentNet(app).scenes.find((x) => x.id === el.dataset.id);
    app.ui.sheet = { type: 'scene', draft: { targets: [], steps: [], keyframes: [], loop: false, ...structuredClone(s) } };
  },
  sceneCapture: (app) => {
    syncScene(app);
    const d = app.ui.sheet.draft;
    const targets = capture(app, currentNet(app));
    if (d.type === 'static') d.targets = targets;
    else d.steps.push({ fade: 2, hold: 2, targets });
  },
  sceneAddKf: (app) => {
    syncScene(app);
    app.ui.sheet.draft.keyframes.push({ time: '12:00', level: 100, cct: 4000 });
  },
  sceneRemoveItem: (app, el) => {
    syncScene(app);
    app.ui.sheet.draft[el.dataset.kind].splice(Number(el.dataset.index), 1);
  },
  saveScene: (app) => {
    syncScene(app);
    const d = app.ui.sheet.draft;
    const net = currentNet(app);
    const payload = { name: d.name, type: d.type, loop: d.loop, steps: d.steps, keyframes: d.keyframes, targets: d.targets };
    if (d.type === 'circadian') payload.targets = app.engine.devicesOf(net.id).filter((x) => x.type === 'luminaire').map((x) => ({ deviceId: x.id }));
    if (d.id) app.engine.updateScene(d.id, payload);
    else app.engine.createScene(net.id, payload);
    app.ui.sheet = null;
  },
  playScene: (app, el) => app.engine.recallScene(el.dataset.id, 'scene'),
  stopScene: (app, el) => app.engine.stopScene(el.dataset.id),
  deleteScene: (app, el) => app.engine.deleteScene(el.dataset.id),

  // timers
  newTimer: (app) => {
    const net = currentNet(app);
    if (!net.scenes.length) throw new Error('Create a scene first');
    app.ui.sheet = { type: 'timer', draft: newTimerDraft(net) };
  },
  editTimer: (app, el) => {
    const t = currentNet(app).timers.find((x) => x.id === el.dataset.id);
    app.ui.sheet = { type: 'timer', draft: structuredClone(t) };
  },
  saveTimer: (app) => {
    syncTimer(app);
    const { id, ...d } = app.ui.sheet.draft;
    if (id) app.engine.updateTimer(id, d);
    else app.engine.createTimer(app.ui.netId, d);
    app.ui.sheet = null;
  },
  deleteTimer: (app, el) => app.engine.deleteTimer(el.dataset.id),

  // gallery
  galNew: (app) => {
    app.ui.galleryPage = app.engine.createGalleryPage(app.ui.netId, {}).id;
  },
  galDelete: (app) => app.engine.deleteGalleryPage(app.ui.galleryPage),
  galTap: (app, el, ev) => {
    ev.stopPropagation();
    app.engine.tapGalleryControl(app.ui.galleryPage, Number(el.dataset.index));
  },
  galPlace: (app, el, ev) => {
    const r = el.getBoundingClientRect();
    const key = $('#galTarget', phone()).value;
    if (!key) throw new Error('Choose what the control should operate');
    app.engine.addGalleryControl(app.ui.galleryPage, { ref: parseRefKey(key), x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height });
  },
  galRemove: (app, el) => app.engine.removeGalleryControl(app.ui.galleryPage, Number(el.dataset.index)),
};

export const changes = {
  netSelect: (app, el) => (app.ui.netId = el.value),
  netField: (app, el) => {
    const f = el.dataset.field;
    const net = currentNet(app);
    if (f === 'sharingMode') app.engine.updateNetwork(net.id, { sharing: { mode: el.value } });
    else if (f === 'sharingPassword') app.engine.updateNetwork(net.id, { sharing: { password: el.value } });
    else app.engine.updateNetwork(net.id, { [f]: el.value });
  },
  devName: (app, el) => app.engine.renameDevice(el.dataset.id, el.value),
  devProfile: (app, el) => app.engine.setProfile(el.dataset.id, el.value),

  swField: (app, el) => {
    const { dev, btn, field: f } = el.dataset;
    let v = el.value;
    if (f === 'target') {
      const action = currentNet(app).switchConfigs.find((c) => c.deviceId === dev).buttons[btn].action;
      v = v === '' ? null : action === 'toggle' ? parseRefKey(v) : v;
    }
    app.engine.setSwitchButton(dev, Number(btn), { [f]: v });
  },
  swCycle: (app, el) => {
    const { dev, btn } = el.dataset;
    const ids = $$(`input[data-change="swCycle"][data-dev="${dev}"][data-btn="${btn}"]:checked`, phone()).map((c) => c.value);
    app.engine.setSwitchButton(dev, Number(btn), { target: ids });
  },
  senField: (app, el) => app.engine.setSensorConfig(el.dataset.dev, { [el.dataset.field]: el.value === '' ? null : el.value }),
  senTarget: (app, el) => {
    const keys = $$(`input[data-change="senTarget"][data-dev="${el.dataset.dev}"]:checked`, phone()).map((c) => c.value);
    app.engine.setSensorConfig(el.dataset.dev, { targets: keys.map(parseRefKey) });
  },

  sceneSync: (app) => syncScene(app),
  timerSync: (app) => syncTimer(app),
  timerEnabled: (app, el) => app.engine.updateTimer(el.dataset.id, { enabled: el.checked }),

  galSelect: (app, el) => (app.ui.galleryPage = el.value),
  galEdit: (app, el) => (app.ui.galleryEdit = el.checked),
  galUpload: (app, el) => {
    const file = el.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      app.engine.updateGalleryPage(app.ui.galleryPage, { image: reader.result });
      app.render(true);
    };
    reader.readAsDataURL(file);
  },
};

// Live sliders in the detail sheet: apply immediately, update the label in place.
export const inputs = {
  'detail-level': (app, el) => {
    const level = Number(el.value);
    app.engine.control(parseRefKey(el.dataset.ref), { on: level > 0, level });
    $('[data-out="detail-level"]', phone()).textContent = level + '%';
  },
  'detail-cct': (app, el) => {
    app.engine.control(parseRefKey(el.dataset.ref), { cct: Number(el.value) });
    $('[data-out="detail-cct"]', phone()).textContent = el.value + 'K';
  },
  'detail-color': (app, el) => app.engine.control(parseRefKey(el.dataset.ref), { on: true, rgb: unhex(el.value) }),
};
