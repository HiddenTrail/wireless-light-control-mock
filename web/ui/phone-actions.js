// Event handlers for the phone UI. Each handler is (app, el, event); errors are shown as a toast by main.js.
import { $, $$, unhex } from './helpers.js';
import { parseRefKey } from '../engine/state.js';
import { currentNet } from './phone.js';

const phone = () => document.getElementById('phone');
const field = (name) => $(`[name="${name}"]`, phone());
const val = (name) => field(name)?.value;
const num = (name, dflt = 0) => (field(name) && field(name).value !== '' ? Number(field(name).value) : dflt);
const checked = (sel) => $$(sel, phone()).filter((c) => c.checked).map((c) => c.value);

// Snapshot of each luminaire's current state, used by scene capture.
function capture(app, net) {
  return app.engine.lumsOf(net.id).map((d) => {
    const { activeSource, activeLevel, ...state } = structuredClone(d.state);
    return { deviceId: d.id, state };
  });
}

// ---- scene editor draft ----
const newSceneDraft = (net) => ({
  id: null, name: `Scene ${net.scenes.length + 1}`, type: 'basic', targets: [], circadian: '', daylight: null,
  end: 'off', steps: [], conditions: [],
});
const DAYLIGHT_DEFAULTS = { mode: 'basic', sensorIds: [], onBelow: 300, offAbove: 600, minLevel: 0, target: 500 };

function syncScene(app) {
  const d = app.ui.sheet.draft;
  if (field('name')) d.name = val('name');
  if (field('type')) d.type = val('type');
  if (d.type === 'basic') {
    if (field('circadian')) d.circadian = val('circadian') || '';
    if (field('dl-mode')) {
      const mode = val('dl-mode');
      if (!mode) d.daylight = null;
      else {
        d.daylight = { ...DAYLIGHT_DEFAULTS, ...d.daylight, mode };
        d.daylight.sensorIds = checked('input[name^="dl-sensor-"]').length || $$('input[name^="dl-sensor-"]', phone()).length
          ? $$('input[name^="dl-sensor-"]', phone()).filter((c) => c.checked).map((c) => c.name.slice('dl-sensor-'.length))
          : d.daylight.sensorIds;
        d.daylight.onBelow = num('dl-onBelow', d.daylight.onBelow);
        d.daylight.offAbove = num('dl-offAbove', d.daylight.offAbove);
        d.daylight.target = num('dl-target', d.daylight.target);
        d.daylight.minLevel = num('dl-min', d.daylight.minLevel);
      }
    }
  } else if (d.type === 'animation') {
    d.end = val('end') || d.end;
    d.steps.forEach((s, i) => {
      if (s.kind === 'wait') s.seconds = num(`step-wait-${i}`, s.seconds);
      else {
        s.sceneId = val(`step-scene-${i}`) || s.sceneId;
        s.fade = num(`step-fade-${i}`, s.fade);
        s.dim = num(`step-dim-${i}`, s.dim);
      }
    });
  } else {
    d.conditions.forEach((c, i) => {
      c.start.kind = val(`cond-kind-${i}`) || c.start.kind;
      if (field(`cond-time-${i}`)) c.start.time = val(`cond-time-${i}`);
      c.start.offset = num(`cond-offset-${i}`, c.start.offset);
      c.fade = num(`cond-fade-${i}`, c.fade);
      c.scenes = [{ sceneId: val(`cond-scene-${i}`) || c.scenes[0]?.sceneId, dim: num(`cond-dim-${i}`, c.scenes[0]?.dim ?? 100) }];
    });
  }
}

// ---- timer editor draft ----
const newTimerDraft = (net) => ({
  id: null, sceneIds: [], onKind: 'time', onTime: '18:00', onOffset: 0, offKind: 'none', offTime: '22:00', offOffset: 0, offMinutes: 60,
  mode: 'week', date: '', days: [0, 1, 2, 3, 4, 5, 6], fadeTime: 0, overridePresence: false, removesManualControl: false, enabled: true,
});
function timerDraftFrom(t) {
  return {
    id: t.id, sceneIds: [...t.sceneIds],
    onKind: t.on?.kind || 'none', onTime: t.on?.time || '18:00', onOffset: t.on?.offset || 0,
    offKind: t.off?.kind || 'none', offTime: t.off?.time || '22:00', offOffset: t.off?.offset || 0, offMinutes: t.off?.minutes || 60,
    mode: t.date ? 'date' : 'week', date: t.date || '', days: t.days ? [...t.days] : [0, 1, 2, 3, 4, 5, 6],
    fadeTime: t.fadeTime, overridePresence: t.overridePresence, removesManualControl: t.removesManualControl, enabled: t.enabled,
  };
}
function syncTimer(app) {
  const d = app.ui.sheet.draft;
  d.sceneIds = checked('input[name="scene"]');
  for (const p of ['on', 'off']) {
    d[p + 'Kind'] = val(p + '-kind') ?? d[p + 'Kind'];
    if (field(p + '-time')) d[p + 'Time'] = val(p + '-time');
    d[p + 'Offset'] = num(p + '-offset', d[p + 'Offset']);
  }
  d.offMinutes = num('off-minutes', d.offMinutes);
  d.mode = val('mode') ?? d.mode;
  if (field('date')) d.date = val('date');
  if (d.mode === 'week') d.days = [0, 1, 2, 3, 4, 5, 6].filter((i) => field(`day-${i}`)?.checked);
  d.fadeTime = num('fadeTime', 0);
  d.overridePresence = !!field('overridePresence')?.checked;
  d.removesManualControl = !!field('removesManualControl')?.checked;
  d.enabled = !!field('enabled')?.checked;
}
function timerInput(d) {
  const spec = (p) => {
    const k = d[p + 'Kind'];
    if (k === 'none') return null;
    if (k === 'after') return { kind: 'after', minutes: d.offMinutes };
    return { kind: k, time: d[p + 'Time'], offset: d[p + 'Offset'] };
  };
  return {
    sceneIds: d.sceneIds, on: spec('on'), off: spec('off'), days: d.mode === 'week' ? d.days : undefined, date: d.mode === 'date' ? d.date : null,
    fadeTime: d.fadeTime, overridePresence: d.overridePresence, removesManualControl: d.removesManualControl, enabled: d.enabled,
  };
}

// ---- circadian profile editor draft ----
const DEFAULT_CCT = [{ time: '06:00', value: 2700 }, { time: '12:00', value: 5000 }, { time: '20:00', value: 2700 }];
const DEFAULT_DIM = [{ time: '06:00', value: 20 }, { time: '12:00', value: 100 }, { time: '20:00', value: 30 }];
function syncProfile(app) {
  const d = app.ui.sheet.draft;
  if (field('name')) d.name = val('name');
  d.mode = val('mode') || d.mode;
  d.cctOn = !!field('cctOn')?.checked;
  d.dimmerOn = !!field('dimmerOn')?.checked;
  for (const key of ['cct', 'dimmer']) {
    d[key].forEach((p, i) => {
      p.time = val(`${key}-time-${i}`) || p.time;
      p.value = num(`${key}-val-${i}`, p.value);
    });
  }
}

export const actions = {
  tab: (app, el) => {
    app.ui.tab = el.dataset.tab;
    app.ui.sheet = null;
  },
  closeSheet: (app) => (app.ui.sheet = null),
  toggleRef: (app, el) => app.engine.toggle(parseRefKey(el.dataset.ref)),
  resume: (app) => app.engine.resumeAutomation(app.ui.netId),

  // first-time flow and network management
  firstCreate: (app) => {
    const ids = checked('input[name="pair"]');
    const name = $('#newNetName', phone()).value.trim() || 'My network';
    app.ui.netId = app.engine.createNetwork({ name, firmwareGrade: app.ui.newNetType || 'evolution', deviceIds: ids }).id;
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
    const payload = { name: val('name'), deviceIds: checked('input[name="member"]') };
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
    app.ui.sheet = { type: 'scene', draft: { ...newSceneDraft(currentNet(app)), ...structuredClone(s), circadian: s.circadian || '' } };
  },
  sceneCapture: (app) => {
    syncScene(app);
    app.ui.sheet.draft.targets = capture(app, currentNet(app));
  },
  sceneAddStep: (app) => {
    syncScene(app);
    const first = currentNet(app).scenes.find((s) => s.type === 'basic');
    if (!first) throw new Error('Create a basic scene first');
    app.ui.sheet.draft.steps.push({ kind: 'scene', sceneId: first.id, fade: 2, dim: 100 });
  },
  sceneAddWait: (app) => {
    syncScene(app);
    app.ui.sheet.draft.steps.push({ kind: 'wait', seconds: 5 });
  },
  sceneAddCond: (app) => {
    syncScene(app);
    const first = currentNet(app).scenes.find((s) => s.type === 'basic');
    if (!first) throw new Error('Create a basic scene first');
    app.ui.sheet.draft.conditions.push({ start: { kind: 'time', time: '08:00', offset: 0 }, fade: 0, scenes: [{ sceneId: first.id, dim: 100 }] });
  },
  sceneRemoveItem: (app, el) => {
    syncScene(app);
    app.ui.sheet.draft[el.dataset.kind].splice(Number(el.dataset.index), 1);
  },
  saveScene: (app) => {
    syncScene(app);
    const d = app.ui.sheet.draft;
    const net = currentNet(app);
    const payload = { name: d.name, type: d.type };
    if (d.type === 'basic') Object.assign(payload, { targets: d.targets, circadian: d.circadian || null, daylight: d.daylight });
    else if (d.type === 'animation') Object.assign(payload, { end: d.end, steps: d.steps });
    else Object.assign(payload, { conditions: d.conditions });
    if (d.id) app.engine.updateScene(d.id, payload);
    else app.engine.createScene(net.id, payload);
    app.ui.sheet = null;
  },
  toggleScene: (app, el) => app.engine.toggleScene(el.dataset.id, 'scene'),
  deleteScene: (app, el) => app.engine.deleteScene(el.dataset.id),

  // circadian profiles
  newProfile: (app) => (app.ui.sheet = { type: 'profile', draft: { id: null, name: 'Circadian', mode: 'curve', cctOn: true, dimmerOn: false, cct: structuredClone(DEFAULT_CCT), dimmer: structuredClone(DEFAULT_DIM) } }),
  editProfile: (app, el) => {
    const p = currentNet(app).circadianProfiles.find((x) => x.id === el.dataset.id);
    app.ui.sheet = {
      type: 'profile',
      draft: { id: p.id, name: p.name, mode: p.mode, cctOn: !!p.cct, dimmerOn: !!p.dimmer, cct: structuredClone(p.cct || DEFAULT_CCT), dimmer: structuredClone(p.dimmer || DEFAULT_DIM) },
    };
  },
  profAddPoint: (app, el) => {
    syncProfile(app);
    app.ui.sheet.draft[el.dataset.key].push({ time: '12:00', value: el.dataset.key === 'cct' ? 4000 : 100 });
  },
  profRemovePoint: (app, el) => {
    syncProfile(app);
    app.ui.sheet.draft[el.dataset.key].splice(Number(el.dataset.index), 1);
  },
  saveProfile: (app) => {
    syncProfile(app);
    const d = app.ui.sheet.draft;
    const payload = { name: d.name, mode: d.mode, cct: d.cctOn ? d.cct : null, dimmer: d.dimmerOn ? d.dimmer : null };
    if (d.id) app.engine.updateProfile(d.id, payload);
    else app.engine.createProfile(app.ui.netId, payload);
    app.ui.sheet = null;
  },
  deleteProfile: (app) => {
    app.engine.deleteProfile(app.ui.sheet.draft.id);
    app.ui.sheet = null;
  },

  // timers
  newTimer: (app) => (app.ui.sheet = { type: 'timer', draft: newTimerDraft(currentNet(app)) }),
  editTimer: (app, el) => {
    const t = currentNet(app).timers.find((x) => x.id === el.dataset.id);
    app.ui.sheet = { type: 'timer', draft: timerDraftFrom(t) };
  },
  saveTimer: (app) => {
    syncTimer(app);
    const d = app.ui.sheet.draft;
    if (d.id) app.engine.updateTimer(d.id, timerInput(d));
    else app.engine.createTimer(app.ui.netId, timerInput(d));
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
  galArea: (app) => app.engine.controlGalleryArea(app.ui.galleryPage),
  galPlace: (app, el, ev) => {
    const r = el.getBoundingClientRect();
    const deviceId = $('#galTarget', phone())?.value;
    if (!deviceId) throw new Error('No luminaire left to place');
    app.engine.addGalleryControl(app.ui.galleryPage, { deviceId, x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height });
  },
  galRemove: (app, el) => app.engine.removeGalleryControl(app.ui.galleryPage, Number(el.dataset.index)),
};

const typed = (el) => (el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value);

export const changes = {
  welcomeType: (app, el) => {
    app.ui.newNetName = $('#newNetName', phone())?.value;
    app.ui.newNetType = el.value;
  },
  netSelect: (app, el) => (app.ui.netId = el.value),
  netField: (app, el) => {
    const f = el.dataset.field;
    const id = currentNet(app).id;
    if (f === 'sharingMode') app.engine.updateNetwork(id, { sharing: { mode: el.value } });
    else if (f === 'sharingPassword') app.engine.updateNetwork(id, { sharing: { password: el.value } });
    else app.engine.updateNetwork(id, { [f]: typed(el) });
  },
  devName: (app, el) => app.engine.renameDevice(el.dataset.id, el.value),
  devProfile: (app, el) => app.engine.setProfile(el.dataset.id, el.value),

  swField: (app, el) => {
    const { dev, btn, field: f } = el.dataset;
    let v = typed(el);
    if (f === 'target' && v === '') v = null;
    app.engine.setSwitchButton(dev, Number(btn), { [f]: v });
  },
  swCycle: (app, el) => {
    const { dev, btn } = el.dataset;
    const ids = $$(`input[data-change="swCycle"][data-dev="${dev}"][data-btn="${btn}"]`, phone()).filter((c) => c.checked).map((c) => c.value);
    app.engine.setSwitchButton(dev, Number(btn), { target: ids });
  },
  senField: (app, el) => {
    const f = el.dataset.field;
    const v = typed(el);
    app.engine.setSensorConfig(el.dataset.dev, { [f]: f === 'absenceTimeout' && v === '' ? null : v });
  },
  senScenes: (app, el) => {
    const { dev, kind } = el.dataset;
    const ids = $$(`input[data-change="senScenes"][data-dev="${dev}"][data-kind="${kind}"]`, phone()).filter((c) => c.checked).map((c) => c.value);
    app.engine.setSensorConfig(dev, { [kind]: ids });
  },

  sceneSync: (app) => syncScene(app),
  timerSync: (app) => syncTimer(app),
  profSync: (app) => syncProfile(app),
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
