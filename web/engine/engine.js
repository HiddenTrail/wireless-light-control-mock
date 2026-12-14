import { FORMAT, VERSION, PROFILES, createInitialState, normalizeState } from './state.js';
import { trackState, lerpState, profileValue, graphLevel } from './animation.js';
import { bug } from '../bugs.js';
import { DAY, dateOf, parseHM, secondOfDay, specSecond, weekday } from './time.js';

// Control hierarchy, highest priority first (Casambi app manual, "Control Hierarchy").
export const LEVELS_DESC = [
  'emergency', 'higherThanManual', 'manual', 'higherThanAutomation', 'dateTimerOverride',
  'weekTimerOverride', 'presence', 'dateTimer', 'weekTimer', 'lowest',
];
const LEVELS = [...LEVELS_DESC].reverse(); // index = rank, higher wins
const rank = (l) => LEVELS.indexOf(l);

const MIN_FADE = 0.2; // a fade of 0 is an actual fade of about 0.2 s
const MAX_SCENES = 255;
const MAX_DEVICES = { classic: 127, evolution: 250 };
const eff = (s) => (s.on ? s.level : 0);
const clean = ({ activeSource, activeLevel, ...rest }) => rest;
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const result = () => ({ applied: 0, blocked: 0, unreachable: 0 });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Engine {
  constructor(state = createInitialState()) {
    this.state = state;
    this.listeners = new Set();
  }
  static fromExport(obj) {
    const e = new Engine();
    e.importState(obj);
    return e;
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    for (const fn of this.listeners) fn(this.state);
  }
  _done(res) {
    this._pruneRuns();
    this.emit();
    return res;
  }
  get now() {
    return this.state.clock.t;
  }
  _id(prefix) {
    return prefix + this.state.nextId++;
  }

  // ---- lookups ----
  device(id) {
    const d = this.state.devices.find((x) => x.id === id);
    if (!d) throw new Error(`Unknown device ${id}`);
    return d;
  }
  network(id) {
    const n = this.state.networks.find((x) => x.id === id);
    if (!n) throw new Error(`Unknown network ${id}`);
    return n;
  }
  _netOf(d) {
    return this.network(d.networkId);
  }
  group(id) {
    for (const n of this.state.networks) {
      const g = n.groups.find((x) => x.id === id);
      if (g) return g;
    }
    throw new Error(`Unknown group ${id}`);
  }
  _findScene(id) {
    for (const net of this.state.networks) {
      const scene = net.scenes.find((s) => s.id === id);
      if (scene) return { net, scene };
    }
    throw new Error(`Unknown scene ${id}`);
  }
  _findPage(id) {
    for (const net of this.state.networks) {
      const page = net.galleryPages.find((p) => p.id === id);
      if (page) return { net, page };
    }
    throw new Error(`Unknown gallery page ${id}`);
  }
  devicesOf(networkId) {
    return this.state.devices.filter((d) => d.networkId === networkId);
  }
  lumsOf(networkId) {
    return this.devicesOf(networkId).filter((d) => d.type === 'luminaire');
  }
  // Luminaires addressed by a {deviceId} or {groupId} ref.
  targets(ref) {
    if (ref.deviceId) {
      const d = this.state.devices.find((x) => x.id === ref.deviceId);
      return d && d.type === 'luminaire' && d.paired ? [d] : [];
    }
    if (ref.groupId) {
      for (const net of this.state.networks) {
        const g = net.groups.find((x) => x.id === ref.groupId);
        if (g) return g.deviceIds.map((id) => this.state.devices.find((d) => d.id === id)).filter((d) => d && d.networkId === net.id);
      }
    }
    return [];
  }
  isActive(sceneId) {
    return this.state.runs.some((r) => r.sceneId === sceneId);
  }

  // ---- networks and pairing ----
  createNetwork({ name = 'My network', firmwareGrade = 'evolution', sharing = { mode: 'admin' }, deviceIds = [] } = {}) {
    if (!MAX_DEVICES[firmwareGrade]) throw new Error('Invalid firmware grade');
    const net = {
      id: this._id('net'), name, firmwareGrade, sharing, locationEnabled: true,
      settings: { manualBehaviour: 'always', manualTimeout: 7200, manualFadeOut: 0 },
      groups: [], scenes: [], timers: [], circadianProfiles: [], galleryPages: [], switchConfigs: [], sensorConfigs: [],
    };
    this.state.networks.push(net);
    for (const id of deviceIds) this._pair(net, this.device(id));
    return this._done(net);
  }

  updateNetwork(id, patch) {
    const net = this.network(id);
    if (patch.name !== undefined) net.name = String(patch.name).trim() || net.name;
    if (patch.firmwareGrade !== undefined) throw new Error('A network keeps the firmware type it was created with');
    if (patch.sharing !== undefined) {
      const sharing = { ...net.sharing, ...patch.sharing };
      if (!['admin', 'password', 'open', 'notShared'].includes(sharing.mode)) throw new Error('Invalid sharing mode');
      net.sharing = sharing;
    }
    if (patch.locationEnabled !== undefined) {
      if (!patch.locationEnabled && net.timers.some((t) => [t.on, t.off].some((s) => s && ['sunrise', 'sunset'].includes(s.kind)))) {
        throw new Error('Sunrise/sunset timers need the network location');
      }
      net.locationEnabled = !!patch.locationEnabled;
    }
    const s = net.settings;
    if (patch.manualBehaviour !== undefined) {
      if (!['always', 'ifWaiting', 'never'].includes(patch.manualBehaviour)) throw new Error('Invalid manual control behaviour');
      s.manualBehaviour = patch.manualBehaviour;
    }
    if (patch.manualTimeout !== undefined) s.manualTimeout = Math.max(1, Number(patch.manualTimeout) || 1);
    if (patch.manualFadeOut !== undefined) s.manualFadeOut = Math.max(0, Number(patch.manualFadeOut) || 0);
    return this._done(net);
  }

  deleteNetwork(id) {
    const net = this.network(id);
    for (const d of this.devicesOf(id)) this._unpair(d);
    this.state.networks = this.state.networks.filter((n) => n !== net);
    return this._done();
  }

  _pair(net, d) {
    if (d.paired) throw new Error(`${d.name} is already paired`);
    if (!d.inRange) throw new Error(`${d.name} is out of range`);
    if (net.firmwareGrade === 'evolution' && d.firmware === 'classic') throw new Error(`${d.name} only supports Classic networks`);
    if (this.devicesOf(net.id).length >= MAX_DEVICES[net.firmwareGrade]) throw new Error(`A ${net.firmwareGrade} network holds at most ${MAX_DEVICES[net.firmwareGrade]} devices`);
    d.paired = true;
    d.networkId = net.id;
    if (d.type === 'switch') {
      net.switchConfigs.push({
        deviceId: d.id,
        buttons: Array.from({ length: d.buttonCount }, () => ({ action: 'none', target: null, useToggle: true, disableDimming: false, minDimLevel: 0, includeOff: true })),
      });
    }
    if (d.type === 'sensor' && d.profile === 'presence') {
      net.sensorConfigs.push({
        deviceId: d.id, mode: 'presence', presenceScenes: [], absenceScenes: [], lingerTime: 30, absenceTimeout: null, fadeTime: 0, removesManual: false,
      });
    }
  }
  pairDevice(networkId, deviceId) {
    this._pair(this.network(networkId), this.device(deviceId));
    return this._done();
  }

  _unpair(d) {
    const net = this.state.networks.find((n) => n.id === d.networkId);
    if (net) {
      for (const run of this.state.runs) run.deviceIds = run.deviceIds.filter((id) => id !== d.id);
      net.groups.forEach((g) => (g.deviceIds = g.deviceIds.filter((id) => id !== d.id)));
      net.switchConfigs = net.switchConfigs.filter((c) => c.deviceId !== d.id);
      net.sensorConfigs = net.sensorConfigs.filter((c) => c.deviceId !== d.id);
      net.galleryPages.forEach((p) => (p.controls = p.controls.filter((c) => c.deviceId !== d.id)));
      net.scenes.forEach((s) => {
        if (s.targets) s.targets = s.targets.filter((t) => t.deviceId !== d.id);
        if (s.daylight) s.daylight.sensorIds = s.daylight.sensorIds.filter((id) => id !== d.id);
      });
    }
    d.paired = false;
    d.networkId = null;
    d.stack = [];
    delete d.fade;
    if (d.type === 'luminaire') d.state = { ...normalizeState(d.profile, { on: false, level: 100 }), activeSource: null, activeLevel: null };
    if (d.type === 'sensor') d.state = { phase: 'idle', lastMotion: null, phaseSince: null, lux: 0 };
  }
  unpairDevice(deviceId) {
    this._unpair(this.device(deviceId));
    return this._done();
  }
  renameDevice(deviceId, name) {
    const n = String(name).trim();
    if (n) this.device(deviceId).name = n;
    return this._done();
  }
  setProfile(deviceId, profile) {
    const d = this.device(deviceId);
    if (d.type !== 'luminaire') throw new Error('Only luminaires have a profile');
    if (!PROFILES[profile]) throw new Error(`Unknown profile ${profile}`);
    d.profile = profile;
    d.stack = d.stack.map((e) => ({ ...e, state: normalizeState(profile, e.state) }));
    d.state = { ...normalizeState(profile, d.state), activeSource: d.state.activeSource, activeLevel: d.state.activeLevel };
    return this._done();
  }
  // Mesh simulation: an out-of-range device is an island and ignores commands.
  setInRange(deviceId, inRange) {
    this.device(deviceId).inRange = !!inRange;
    return this._done();
  }

  // ---- groups (a luminaire can be in only one group) ----
  createGroup(networkId, { name, deviceIds = [] }) {
    const net = this.network(networkId);
    if (!String(name || '').trim()) throw new Error('Group needs a name');
    const g = { id: this._id('grp'), name: name.trim(), deviceIds: this._groupMembers(net, deviceIds, null) };
    net.groups.push(g);
    return this._done(g);
  }
  updateGroup(groupId, { name, deviceIds }) {
    const g = this.group(groupId);
    const net = this.state.networks.find((n) => n.groups.includes(g));
    if (name !== undefined && name.trim()) g.name = name.trim();
    if (deviceIds) g.deviceIds = this._groupMembers(net, deviceIds, g);
    return this._done(g);
  }
  deleteGroup(groupId) {
    const g = this.group(groupId);
    const net = this.state.networks.find((n) => n.groups.includes(g));
    net.groups = net.groups.filter((x) => x !== g);
    return this._done();
  }
  _groupMembers(net, ids, self) {
    return ids.filter((id) => {
      const d = this.state.devices.find((x) => x.id === id);
      if (!d || d.type !== 'luminaire' || d.networkId !== net.id) return false;
      if (net.groups.some((g) => g !== self && g.deviceIds.includes(id))) throw new Error(`${d.name} is already in another group`);
      return true;
    });
  }

  // ---- control hierarchy: each luminaire holds a stack of commands ----
  // Entry: {key, level, origin, runId, state, at, expiresAt}. The highest level wins; at equal
  // level the latest wins (for presence: the brightest). With no entries the luminaire is off.
  _base(d) {
    return structuredClone(d.fade ? d.fade.to : clean(d.state));
  }
  _hasLower(d, e) {
    return d.stack.some((x) => rank(x.level) < rank(e.level));
  }
  _purge(d) {
    if (!d.networkId) return false;
    const behaviour = this._netOf(d).settings.manualBehaviour;
    const before = d.stack.length;
    d.stack = d.stack.filter((e) => {
      if (e.expiresAt == null || e.expiresAt > this.now || behaviour === 'never') return true;
      return behaviour === 'ifWaiting' && !this._hasLower(d, e);
    });
    return d.stack.length !== before;
  }
  _top(d) {
    let best = null;
    for (const e of d.stack) {
      if (!best || rank(e.level) > rank(best.level)) best = e;
      else if (rank(e.level) === rank(best.level)) {
        const better = e.level === 'presence' && eff(e.state) !== eff(best.state) ? eff(e.state) > eff(best.state) : e.at > best.at;
        if (better) best = e;
      }
    }
    return best;
  }
  _resolve(d, fade = 0) {
    const expired = this._purge(d);
    const top = this._top(d);
    const target = top ? top.state : normalizeState(d.profile, { ...this._base(d), on: false });
    const meta = { activeSource: top ? top.origin : null, activeLevel: top ? top.level : null };
    const f = fade || (expired && d.networkId ? this._netOf(d).settings.manualFadeOut : 0);
    const cur = clean(d.state);
    if (f > 0 && !same(cur, target)) {
      d.fade = { from: cur, to: target, start: this.now, dur: Math.max(f, MIN_FADE) };
      d.state = { ...cur, ...meta };
    } else {
      delete d.fade;
      d.state = { ...target, ...meta };
    }
  }
  _stepFades() {
    for (const d of this.state.devices) {
      if (!d.fade) continue;
      const f = (this.now - d.fade.start) / d.fade.dur;
      const meta = { activeSource: d.state.activeSource, activeLevel: d.state.activeLevel };
      if (f >= 1) {
        d.state = { ...d.fade.to, ...meta };
        delete d.fade;
      } else d.state = { ...lerpState(d.fade.from, d.fade.to, Math.max(0, f)), ...meta };
    }
  }
  // Add or replace the command with this key. Returns true if it is now the effective one.
  _put(d, { key, level, origin, runId = null, state }, fade = 0) {
    const s = this._netOf(d).settings;
    const expiresAt = level === 'manual' && s.manualBehaviour !== 'never' ? this.now + s.manualTimeout : null;
    d.stack = d.stack.filter((x) => x.key !== key);
    const e = { key, level, origin, runId, state, at: ++this.state.seq, expiresAt };
    d.stack.push(e);
    this._resolve(d, fade);
    return d.stack.includes(e) && this._top(d) === e;
  }
  _removeWhere(d, pred, fade = 0) {
    const before = d.stack.length;
    d.stack = d.stack.filter((e) => !pred(e));
    this._resolve(d, d.stack.length !== before ? fade : 0);
  }

  // Direct control from the app (or a switch). Replaces the luminaire's manual command.
  _manual(d, patch, origin) {
    if (!d.paired || !d.inRange) return 'unreachable';
    const state = normalizeState(d.profile, { ...this._base(d), ...defined(patch) });
    return this._put(d, { key: 'manual', level: 'manual', origin, state }) ? 'ok' : 'blocked';
  }
  _applyMany(devices, patch, origin) {
    const res = result();
    for (const d of devices) {
      const status = this._manual(d, patch, origin);
      res[status === 'ok' ? 'applied' : status]++;
    }
    return res;
  }
  control(ref, patch, origin = 'manual') {
    return this._done(this._applyMany(this.targets(ref), patch, origin));
  }
  _toggle(ref, origin, on) {
    const ds = this.targets(ref);
    return this._applyMany(ds, { on: on ?? !ds.some((d) => this._base(d).on) }, origin);
  }
  toggle(ref, origin = 'manual') {
    return this._done(this._toggle(ref, origin));
  }

  // Generic command at any hierarchy level (used for levels the app UI does not expose).
  setCommand(ref, { level, key = 'api', patch, fade = 0 }) {
    if (rank(level) < 0) throw new Error(`Unknown hierarchy level ${level}`);
    const res = result();
    for (const d of this.targets(ref)) {
      if (!d.inRange) {
        res.unreachable++;
        continue;
      }
      const state = normalizeState(d.profile, { ...this._base(d), ...defined(patch) });
      res[this._put(d, { key, level, origin: key, state }, fade) ? 'applied' : 'blocked']++;
    }
    return this._done(res);
  }
  clearCommand(ref, key = 'api', fade = 0) {
    for (const d of this.targets(ref)) this._removeWhere(d, (e) => e.key === key, fade);
    return this._done();
  }

  // Resume automation (@): drop manual commands for the whole network or one group.
  resumeAutomation(networkId, groupId = null) {
    const net = this.network(networkId);
    const ds = groupId ? this.targets({ groupId }) : this.lumsOf(net.id);
    for (const d of ds) this._removeWhere(d, (e) => e.level === 'manual', net.settings.manualFadeOut);
    return this._done();
  }

  // ---- scenes ----
  _sceneFrom(net, input, selfId) {
    const { name, type = 'basic' } = input;
    if (!String(name || '').trim()) throw new Error('Scene needs a name');
    if (!['basic', 'animation', 'timeBased'].includes(type)) throw new Error(`Unsupported scene type ${type}`);
    const s = { name: name.trim(), type };
    const basicIds = (ids) =>
      ids.map((id) => {
        const sc = net.scenes.find((x) => x.id === id);
        if (!sc || sc.type !== 'basic') throw new Error('Only basic scenes can be used here');
        return id;
      });
    if (type === 'basic') {
      if (!(input.targets || []).length) throw new Error('Scene has no luminaires');
      s.targets = structuredClone(input.targets);
      s.circadian = input.circadian || null;
      if (s.circadian && !net.circadianProfiles.some((p) => p.id === s.circadian)) throw new Error('Unknown circadian profile');
      const dl = input.daylight;
      if (dl) {
        if (!['basic', 'open', 'closed'].includes(dl.mode)) throw new Error('Unsupported daylight mode');
        if (s.circadian && net.circadianProfiles.find((p) => p.id === s.circadian)?.dimmer) {
          throw new Error('A circadian profile with a dimmer graph cannot be combined with daylight control');
        }
        s.daylight = {
          mode: dl.mode, sensorIds: [...(dl.sensorIds || [])], onBelow: Number(dl.onBelow ?? 300), offAbove: Number(dl.offAbove ?? 600),
          minLevel: clamp(Number(dl.minLevel ?? 0), 0, 100), target: Math.max(1, Number(dl.target ?? 500)),
          graph: dl.graph ? structuredClone(dl.graph) : [{ lux: 0, level: 100 }, { lux: 1000, level: 0 }],
        };
        if (s.daylight.mode === 'basic' && s.daylight.onBelow > s.daylight.offAbove) throw new Error('"Switch on at" must not exceed "Switch off at"');
      } else s.daylight = null;
    } else if (type === 'animation') {
      if (!(input.steps || []).length) throw new Error('Animation needs at least one step');
      if (!['off', 'stay', 'repeat'].includes(input.end ?? 'off')) throw new Error('Invalid animation end behaviour');
      s.end = input.end ?? 'off';
      s.steps = input.steps.map((st) => {
        if (st.kind === 'wait') return { kind: 'wait', seconds: Math.max(0, Number(st.seconds) || 0) };
        basicIds([st.sceneId]);
        return { kind: 'scene', sceneId: st.sceneId, fade: Math.max(0, Number(st.fade) || 0), dim: clamp(Number(st.dim ?? 100), 0, 100) };
      });
    } else {
      if ((input.conditions || []).length < 2) throw new Error('A time-based scene needs at least two conditions');
      s.conditions = input.conditions.map((c) => {
        specSecond(c.start);
        if (['sunrise', 'sunset'].includes(c.start.kind) && !net.locationEnabled) throw new Error('Sunrise/sunset needs the network location');
        return {
          start: { kind: c.start.kind, time: c.start.time, offset: Number(c.start.offset) || 0 },
          fade: Math.max(0, Number(c.fade) || 0),
          scenes: c.scenes.map((x) => ({ sceneId: basicIds([x.sceneId])[0], dim: clamp(Number(x.dim ?? 100), 0, 100) })),
        };
      });
    }
    return s;
  }
  createScene(networkId, input) {
    const net = this.network(networkId);
    if (net.scenes.length >= MAX_SCENES) throw new Error(`A network holds at most ${MAX_SCENES} scenes`);
    const s = this._sceneFrom(net, input);
    s.id = this._id('scn');
    net.scenes.push(s);
    return this._done(s);
  }
  updateScene(sceneId, input) {
    const { net, scene: old } = this._findScene(sceneId);
    const s = this._sceneFrom(net, input);
    s.id = old.id;
    net.scenes[net.scenes.indexOf(old)] = s;
    for (const run of [...this.state.runs]) if (run.sceneId === sceneId) this._removeRun(run);
    return this._done(s);
  }
  deleteScene(sceneId) {
    const { net, scene } = this._findScene(sceneId);
    for (const run of [...this.state.runs]) if (run.sceneId === sceneId) this._removeRun(run);
    net.scenes = net.scenes.filter((s) => s !== scene);
    for (const t of net.timers) t.sceneIds = t.sceneIds.filter((id) => id !== sceneId);
    for (const s of net.scenes) {
      if (s.steps) s.steps = s.steps.filter((st) => st.sceneId !== sceneId);
      if (s.conditions) s.conditions.forEach((c) => (c.scenes = c.scenes.filter((x) => x.sceneId !== sceneId)));
    }
    for (const c of net.sensorConfigs) {
      c.presenceScenes = c.presenceScenes.filter((id) => id !== sceneId);
      c.absenceScenes = c.absenceScenes.filter((id) => id !== sceneId);
    }
    for (const c of net.switchConfigs) {
      for (const b of c.buttons) {
        if (b.action === 'scene' && b.target === sceneId) b.target = null;
        if (b.action === 'cycleScenes') b.target = (b.target || []).filter((id) => id !== sceneId);
      }
    }
    return this._done();
  }

  // Circadian profiles: graphs of colour temperature (K) and/or dimming (%) over 24 h.
  _profileFrom({ name, mode = 'curve', cct = null, dimmer = null }) {
    if (!String(name || '').trim()) throw new Error('Profile needs a name');
    if (!['curve', 'steps'].includes(mode)) throw new Error('Invalid graph mode');
    if (!cct && !dimmer) throw new Error('Enable a colour temperature and/or dimmer graph');
    for (const g of [cct, dimmer]) {
      if (!g) continue;
      if (!g.length) throw new Error('A graph needs at least one point');
      g.forEach((p) => parseHM(p.time));
    }
    return { name: name.trim(), mode, cct: cct && structuredClone(cct), dimmer: dimmer && structuredClone(dimmer) };
  }
  createProfile(networkId, input) {
    const net = this.network(networkId);
    const p = { id: this._id('prf'), ...this._profileFrom(input) };
    net.circadianProfiles.push(p);
    return this._done(p);
  }
  updateProfile(profileId, input) {
    for (const net of this.state.networks) {
      const p = net.circadianProfiles.find((x) => x.id === profileId);
      if (p) {
        Object.assign(p, this._profileFrom(input));
        this._stepRuns();
        return this._done(p);
      }
    }
    throw new Error(`Unknown profile ${profileId}`);
  }
  deleteProfile(profileId) {
    for (const net of this.state.networks) {
      net.circadianProfiles = net.circadianProfiles.filter((p) => p.id !== profileId);
      net.scenes.forEach((s) => s.circadian === profileId && (s.circadian = null));
    }
    return this._done();
  }

  // Map deviceId -> raw target state for the luminaires of a basic scene's targets.
  _expand(targets) {
    const map = new Map();
    for (const t of targets) for (const d of this.targets(t)) map.set(d.id, t.state ?? null);
    return map;
  }
  _scale(d, s, f) {
    if (!s.on || f >= 1) return s;
    if (f <= 0) return { ...s, on: false };
    return normalizeState(d.profile, { ...s, level: Math.max(1, Math.round(s.level * f)) });
  }
  _lux(ids) {
    const v = ids.map((id) => this.state.devices.find((d) => d.id === id)).filter((d) => d && d.paired && d.inRange).map((d) => d.state.lux);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }
  _daylightFactor(cfg, run) {
    const lux = this._lux(cfg.sensorIds);
    if (lux == null) return 1;
    const min = cfg.minLevel / 100;
    if (cfg.mode === 'basic') {
      if (lux < cfg.onBelow) run.dayOn = true;
      else if (lux > cfg.offAbove) run.dayOn = false;
      else if (run.dayOn == null) run.dayOn = true;
      return run.dayOn ? 1 : min;
    }
    if (cfg.mode === 'open') return Math.max(min, graphLevel(cfg.graph, lux) / 100);
    return Math.max(min, 1 - lux / cfg.target);
  }
  // Luminaire states for a basic scene, with circadian, daylight and relative dim applied.
  _basicStates(net, scene, run, dimPct = 100) {
    const out = new Map();
    for (const [id, st] of this._expand(scene.targets)) {
      const d = this.device(id);
      out.set(id, normalizeState(d.profile, { ...this._base(d), ...(st || { on: true }) }));
    }
    const prof = scene.circadian && net.circadianProfiles.find((p) => p.id === scene.circadian);
    if (prof) {
      const sod = secondOfDay(this.now);
      for (const [id, s] of out) {
        const d = this.device(id);
        if (!s.on) continue;
        const next = { ...s };
        if (prof.cct && d.profile === 'tw') next.cct = Math.round(profileValue(prof.cct, prof.mode, sod));
        if (prof.dimmer) next.level = Math.max(1, Math.round(profileValue(prof.dimmer, prof.mode, sod)));
        out.set(id, normalizeState(d.profile, next));
      }
    }
    const dayF = scene.daylight ? this._daylightFactor(scene.daylight, run) : 1;
    const f = (dayF * dimPct) / 100;
    if (f < 1) for (const [id, s] of out) out.set(id, this._scale(this.device(id), s, f));
    return out;
  }
  _conditionIndex(scene) {
    const sod = secondOfDay(this.now);
    const starts = scene.conditions.map((c) => specSecond(c.start) % DAY);
    let best = -1;
    let bestStart = -1;
    let latest = 0;
    starts.forEach((s, i) => {
      if (s <= sod && s > bestStart) {
        best = i;
        bestStart = s;
      }
      if (s > starts[latest]) latest = i;
    });
    return best >= 0 ? best : latest; // before the first start: the last condition of the previous day
  }
  _conditionStates(net, scene, idx, run) {
    const out = new Map();
    for (const { sceneId, dim } of scene.conditions[idx].scenes) {
      const sub = net.scenes.find((s) => s.id === sceneId);
      if (sub) for (const [id, s] of this._basicStates(net, sub, run, (dim * run.dim) / 100)) out.set(id, s);
    }
    return out;
  }
  _animationTracks(net, scene, run) {
    const ids = new Set();
    const stepStates = scene.steps.map((st) => {
      if (st.kind !== 'scene') return null;
      const sub = net.scenes.find((s) => s.id === st.sceneId);
      const m = sub ? this._basicStates(net, sub, null, (st.dim * run.dim) / 100) : new Map();
      for (const id of m.keys()) ids.add(id);
      return m;
    });
    run.tracks = {};
    run.from = {};
    for (const id of ids) {
      run.tracks[id] = scene.steps.map((st, i) =>
        st.kind === 'wait' ? { fade: 0, hold: st.seconds, state: null } : { fade: Math.max(st.fade, MIN_FADE), hold: 0, state: stepStates[i].get(id) ?? null },
      );
      run.from[id] = this._base(this.device(id));
    }
    return ids;
  }

  // Activate a scene: creates a run and one command per reachable luminaire.
  _activate(scene, { key, level, origin, fade = 0, endAt = null, dim = 100 }) {
    const { net } = this._findScene(scene.id);
    const run = { id: this._id('run'), sceneId: scene.id, key, level, origin, start: this.now, endAt, dim, deviceIds: [], dayOn: null, cond: null, done: false };
    let plan;
    if (scene.type === 'basic') plan = this._basicStates(net, scene, run);
    else if (scene.type === 'animation') {
      plan = new Map([...this._animationTracks(net, scene, run)].map((id) => [id, this._base(this.device(id))]));
    } else {
      plan = new Map();
      for (const c of scene.conditions) for (const { sceneId } of c.scenes) {
        const sub = net.scenes.find((s) => s.id === sceneId);
        if (sub) for (const id of this._expand(sub.targets).keys()) plan.set(id, this._base(this.device(id)));
      }
    }
    const res = result();
    for (const [id, state] of plan) {
      const d = this.device(id);
      if (!d.paired || !d.inRange) {
        res.unreachable++;
        continue;
      }
      const ok = this._put(d, { key, level, origin, runId: run.id, state }, scene.type === 'basic' ? fade : 0);
      run.deviceIds.push(id);
      res[ok ? 'applied' : 'blocked']++;
    }
    if (run.deviceIds.length) {
      this.state.runs.push(run);
      if (scene.type !== 'basic') this._stepRun(run, fade);
    }
    return res;
  }
  _removeRun(run, fade = 0) {
    for (const id of run.deviceIds) {
      const d = this.state.devices.find((x) => x.id === id);
      if (d) this._removeWhere(d, (e) => e.runId === run.id, fade);
    }
    this.state.runs = this.state.runs.filter((r) => r !== run);
  }
  _removeRunsByKey(key, fade = 0, sceneId = null) {
    for (const run of [...this.state.runs]) if (run.key === key && (!sceneId || run.sceneId === sceneId)) this._removeRun(run, fade);
  }
  _pruneRuns() {
    for (const run of this.state.runs) {
      run.deviceIds = run.deviceIds.filter((id) => this.state.devices.find((d) => d.id === id)?.stack.some((e) => e.runId === run.id));
    }
    this.state.runs = this.state.runs.filter((r) => r.deviceIds.length);
  }
  _applyStates(run, states, fade) {
    for (const id of [...run.deviceIds]) {
      const d = this.device(id);
      const e = d.stack.find((x) => x.runId === run.id);
      if (!e) {
        run.deviceIds = run.deviceIds.filter((x) => x !== id);
        continue;
      }
      const st = states.get(id);
      if (st && !same(e.state, st)) {
        e.state = st;
        this._resolve(d, fade);
      }
    }
  }
  _stepRun(run, fade = 0, force = false) {
    let found;
    try {
      found = this._findScene(run.sceneId);
    } catch {
      this._removeRun(run);
      return;
    }
    const { net, scene } = found;
    if (scene.type === 'basic') {
      if (force || scene.circadian || scene.daylight) this._applyStates(run, this._basicStates(net, scene, run, run.dim), fade);
    } else if (scene.type === 'animation') {
      if (run.done) return;
      const elapsed = this.now - run.start;
      const states = new Map();
      let allDone = true;
      for (const id of run.deviceIds) {
        const { state, done } = trackState(run.tracks[id], run.from[id], elapsed, scene.end === 'repeat');
        states.set(id, normalizeState(this.device(id).profile, state));
        if (!done) allDone = false;
      }
      this._applyStates(run, states, 0);
      if (allDone) {
        if (scene.end === 'off') this._removeRun(run, 1);
        else run.done = true;
      }
    } else {
      const idx = this._conditionIndex(scene);
      if (idx !== run.cond || force) {
        const cfade = run.cond == null ? fade : scene.conditions[idx].fade;
        run.cond = idx;
        this._applyStates(run, this._conditionStates(net, scene, idx, run), cfade);
      }
    }
  }
  _stepRuns() {
    for (const run of [...this.state.runs]) this._stepRun(run);
    this._pruneRuns();
  }

  // Scene activation from the app: manual priority, replaces earlier manual commands on its luminaires.
  recallScene(sceneId, origin = 'scene') {
    const { scene } = this._findScene(sceneId);
    this._removeRunsByKey('manual', 0, sceneId);
    return this._done(this._activate(scene, { key: 'manual', level: 'manual', origin }));
  }
  toggleScene(sceneId, origin = 'scene') {
    if (this.state.runs.some((r) => r.sceneId === sceneId && r.key === 'manual')) return this.deactivateScene(sceneId);
    return this.recallScene(sceneId, origin);
  }
  deactivateScene(sceneId) {
    this._removeRunsByKey('manual', 0, sceneId);
    return this._done();
  }

  // ---- timers ----
  _timerFrom(net, input) {
    const spec = (s, allowAfter) => {
      if (!s || s.kind === 'none') return null;
      if (allowAfter && s.kind === 'after') return { kind: 'after', minutes: Math.max(1, Number(s.minutes) || 1) };
      if (!['time', 'sunrise', 'sunset'].includes(s.kind)) throw new Error('Invalid timer time');
      if (s.kind !== 'time' && !net.locationEnabled) throw new Error('Sunrise/sunset timers need the network location');
      specSecond(s);
      return { kind: s.kind, time: s.time, offset: Number(s.offset) || 0 };
    };
    const t = {
      name: String(input.name || '').trim(), sceneIds: [...(input.sceneIds || [])], on: spec(input.on, false), off: spec(input.off, true),
      days: input.date ? null : [...(input.days ?? [0, 1, 2, 3, 4, 5, 6])], date: input.date || null,
      fadeTime: Math.max(0, Number(input.fadeTime) || 0), overridePresence: !!input.overridePresence,
      removesManualControl: !!input.removesManualControl, enabled: input.enabled !== false,
    };
    t.sceneIds.forEach((id) => this._findScene(id));
    if (!t.on && !t.off) throw new Error('A timer needs a switch-on or switch-off time');
    if (t.off?.kind === 'after' && !t.on) throw new Error('"After" needs a switch-on time');
    if (t.overridePresence && !(t.on && t.off)) throw new Error('Override presence needs both switch-on and switch-off times');
    if (t.date && !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) throw new Error('Invalid date');
    return t;
  }
  createTimer(networkId, input) {
    const net = this.network(networkId);
    const t = { id: this._id('tmr'), ...this._timerFrom(net, input) };
    net.timers.push(t);
    return this._done(t);
  }
  updateTimer(timerId, patch) {
    for (const net of this.state.networks) {
      const t = net.timers.find((x) => x.id === timerId);
      if (t) {
        Object.assign(t, this._timerFrom(net, { ...t, ...patch }));
        return this._done(t);
      }
    }
    throw new Error(`Unknown timer ${timerId}`);
  }
  deleteTimer(timerId) {
    for (const net of this.state.networks) net.timers = net.timers.filter((t) => t.id !== timerId);
    this._removeRunsByKey(`timer:${timerId}`);
    return this._done();
  }
  _timerLevel(t) {
    return t.date ? (t.overridePresence ? 'dateTimerOverride' : 'dateTimer') : t.overridePresence ? 'weekTimerOverride' : 'weekTimer';
  }
  _timerOn(net, t) {
    const scenes = t.sceneIds.map((id) => net.scenes.find((s) => s.id === id)).filter(Boolean);
    if (t.removesManualControl) {
      const ds = scenes.length ? scenes.flatMap((s) => (s.targets ? [...this._expand(s.targets).keys()] : [])).map((id) => this.device(id)) : this.lumsOf(net.id);
      for (const d of new Set(ds)) this._removeWhere(d, (e) => e.level === 'manual', 0);
    }
    const endAt = t.off?.kind === 'after' ? this.now + t.off.minutes * 60 : null;
    for (const scene of scenes) this._activate(scene, { key: `timer:${t.id}`, level: this._timerLevel(t), origin: 'timer', fade: t.fadeTime, endAt });
  }

  // ---- clock ----
  // Candidate events in (from, to]; each {at, run}. Overdue items are clamped just after `from`.
  _events(from, to) {
    const ev = [];
    const late = (at) => Math.max(at, from + 1e-6);
    for (const net of this.state.networks) {
      const days = [Math.floor(from / DAY) - 1, Math.floor(to / DAY) + 1];
      for (let day = days[0]; day <= days[1]; day++) {
        for (const t of net.timers) {
          if (!t.enabled) continue;
          const matches = t.date ? dateOf(day * DAY) === t.date : t.days.includes(weekday(day * DAY));
          if (!matches) continue;
          if (t.on) ev.push({ at: day * DAY + specSecond(t.on), run: () => this._timerOn(net, t) });
          if (t.off && t.off.kind !== 'after') ev.push({ at: day * DAY + specSecond(t.off), run: () => this._removeRunsByKey(`timer:${t.id}`, t.fadeTime) });
        }
        for (const run of this.state.runs) {
          const scene = net.scenes.find((s) => s.id === run.sceneId);
          if (scene?.type === 'timeBased') for (const c of scene.conditions) ev.push({ at: day * DAY + specSecond(c.start), run: () => {} });
        }
      }
      for (const cfg of net.sensorConfigs) {
        const d = this.device(cfg.deviceId);
        if (d.state.phase === 'present') ev.push({ at: late(d.state.lastMotion + cfg.lingerTime), run: () => this._lingerEnd(d, cfg), overdue: true });
        if (d.state.phase === 'absent' && cfg.absenceTimeout != null) ev.push({ at: late(d.state.phaseSince + cfg.absenceTimeout), run: () => this._absenceEnd(d, cfg), overdue: true });
      }
      for (const d of this.devicesOf(net.id)) for (const e of d.stack) if (e.expiresAt != null) ev.push({ at: e.expiresAt, run: () => this._resolve(d) });
    }
    for (const run of this.state.runs) if (run.endAt != null) ev.push({ at: late(run.endAt), run: () => this._removeRun(run, 0), overdue: true });
    return ev.filter((e) => e.overdue || e.at > from).filter((e) => e.at <= to);
  }
  // Move simulated time forward, firing timers, sensor timeouts and manual-control expiry in time order.
  advance(seconds) {
    if (!(seconds > 0)) return;
    const to = this.now + seconds;
    let from = this.now;
    for (const d of this.state.devices) if (d.paired && d.type === 'luminaire') this._resolve(d);
    for (let guard = 0; guard < 100000; guard++) {
      const ev = this._events(from, to);
      if (!ev.length) break;
      const at = Math.min(...ev.map((e) => e.at));
      this.state.clock.t = at;
      this._stepRuns();
      this._stepFades();
      for (const e of ev.filter((x) => x.at === at)) e.run();
      this._pruneRuns();
      from = at;
    }
    this.state.clock.t = to;
    this._stepRuns();
    this._stepFades();
    this.emit();
  }
  // Advance to the next occurrence of HH:MM (a full day if it is exactly now).
  advanceTo(hhmm) {
    const delta = (parseHM(hhmm) - secondOfDay(this.now) + DAY) % DAY;
    this.advance(delta || DAY);
  }

  // ---- switches ----
  setSwitchButton(deviceId, index, patch) {
    const cfg = this._switchConfig(deviceId);
    const b = cfg.buttons[index];
    if (!b) throw new Error(`Switch has no button ${index + 1}`);
    const actions = ['none', 'luminaire', 'group', 'allLuminaires', 'scene', 'cycleScenes', 'resumeAutomation', 'resumeAutomationGroup'];
    if (patch.action !== undefined && !actions.includes(patch.action)) throw new Error('Invalid action');
    Object.assign(b, patch);
    if (patch.action !== undefined && patch.target === undefined) b.target = patch.action === 'cycleScenes' ? [] : null;
    return this._done(b);
  }
  _switchConfig(deviceId) {
    const d = this.device(deviceId);
    const cfg = d.paired && this.network(d.networkId).switchConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg) throw new Error(`${d.name} is not a paired switch`);
    return cfg;
  }

  // Short press runs the button action. A hold (holdSeconds >= 1) dims the controlled luminaires
  // or scene by 10%/s unless "disable dimming" is set; successive holds alternate up and down.
  // On an Xpress, holding any button for 5 s or more turns all luminaires off.
  pressSwitch(deviceId, index = 0, { holdSeconds = 0 } = {}) {
    const d = this.device(deviceId);
    const cfg = this._switchConfig(deviceId);
    const net = this._netOf(d);
    if (!d.inRange && !bug('bug5')) return this._done({ ...result(), unreachable: 1 });
    const b = cfg.buttons[index];
    if (!b) throw new Error(`Switch has no button ${index + 1}`);
    if (d.profile === 'xpress' && holdSeconds >= 5) return this._done(this._applyMany(this.lumsOf(net.id).slice(0, bug('bug3') ? -1 : undefined), { on: false }, 'switch'));
    const hold = holdSeconds >= 1 && !b.disableDimming;
    const minDim = Math.max(1, b.minDimLevel || 0);
    const dimStep = (cur) => {
      const dir = b.dimDir ?? 1;
      b.dimDir = bug('bug2') ? dir : -dir;
      return clamp(cur + dir * 10 * holdSeconds, minDim, 100);
    };
    let res = result();
    const refOf = { luminaire: b.target && { deviceId: b.target }, group: b.target && { groupId: b.target }, allLuminaires: { all: true } }[b.action];
    if (refOf) {
      const ds = refOf.all ? this.lumsOf(net.id).filter((x) => !(bug('bug4') && x.profile === 'rgb')) : this.targets(refOf);
      if (hold) res = this._applyMany(ds, { on: true, level: dimStep(Math.max(0, ...ds.map((x) => eff(this._base(x))))) }, 'switch');
      else res = this._applyMany(ds, { on: b.useToggle && !bug('bug1') ? !ds.some((x) => this._base(x).on) : true }, 'switch');
    } else if (b.action === 'scene' && b.target) {
      const run = this.state.runs.find((r) => r.sceneId === b.target && r.key === 'manual');
      if (hold && run) {
        run.dim = dimStep(run.dim);
        this._stepRun(run, 0, true);
      } else if (run && b.useToggle) this._removeRunsByKey('manual', 0, b.target);
      else {
        this._removeRunsByKey('manual', 0, b.target);
        res = this._activate(this._findScene(b.target).scene, { key: 'manual', level: 'manual', origin: 'switch' });
      }
    } else if (b.action === 'cycleScenes' && b.target?.length) {
      const total = b.target.length + (b.includeOff ? 1 : 0);
      const i = (b.cycleIndex ?? 0) % total;
      for (const id of b.target) this._removeRunsByKey('manual', 0, id);
      if (i < b.target.length) res = this._activate(this._findScene(b.target[i]).scene, { key: 'manual', level: 'manual', origin: 'switch' });
      b.cycleIndex = (i + 1) % total;
    } else if (b.action === 'resumeAutomation') this.resumeAutomation(net.id);
    else if (b.action === 'resumeAutomationGroup' && b.target) this.resumeAutomation(net.id, b.target);
    return this._done(res);
  }

  // ---- presence sensors ----
  setSensorConfig(deviceId, patch) {
    const d = this.device(deviceId);
    const cfg = d.paired && this.network(d.networkId).sensorConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg) throw new Error(`${d.name} is not a paired presence sensor`);
    const next = { ...cfg, ...patch };
    if (!['presence', 'presenceAbsence', 'absence'].includes(next.mode)) throw new Error('Invalid sensor mode');
    if (next.presenceScenes.length > 2 || next.absenceScenes.length > 2) throw new Error('A sensor activates at most two scenes per state');
    next.lingerTime = Math.max(0, Number(next.lingerTime) || 0);
    next.fadeTime = Math.max(0, Number(next.fadeTime) || 0);
    next.absenceTimeout = next.absenceTimeout === null || next.absenceTimeout === '' ? null : Math.max(1, Number(next.absenceTimeout) || 1);
    Object.assign(cfg, next);
    return this._done(cfg);
  }
  _sensor(deviceId) {
    const d = this.device(deviceId);
    const cfg = d.paired && d.type === 'sensor' && this.network(d.networkId).sensorConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg) throw new Error(`${d.name} is not a paired presence sensor`);
    return { d, cfg, key: `sensor:${d.id}` };
  }
  _sensorScenes(net, ids) {
    return ids.map((id) => net.scenes.find((s) => s.id === id)).filter(Boolean);
  }
  _removeManualFor(net, scenes) {
    const ds = scenes.flatMap((s) => (s.targets ? [...this._expand(s.targets).keys()] : [])).map((id) => this.device(id));
    for (const d of new Set(ds)) this._removeWhere(d, (e) => e.level === 'manual', 0);
  }
  // Simulate the sensor detecting movement.
  detectMotion(deviceId) {
    const { d, cfg, key } = this._sensor(deviceId);
    if (!d.inRange) return this._done(result());
    const net = this._netOf(d);
    d.state.lastMotion = this.now;
    if (d.state.phase === 'present') return this._done(result());
    if (d.state.phase === 'absent') this._removeRunsByKey(key, 0);
    d.state.phase = 'present';
    d.state.phaseSince = this.now;
    const res = result();
    if (cfg.mode !== 'absence') {
      for (const s of this._sensorScenes(net, cfg.presenceScenes)) {
        const r = this._activate(s, { key, level: 'presence', origin: 'sensor' });
        res.applied += r.applied;
        res.blocked += r.blocked;
        res.unreachable += r.unreachable;
      }
    }
    return this._done(res);
  }
  _lingerEnd(d, cfg) {
    const net = this._netOf(d);
    const key = `sensor:${d.id}`;
    const presence = this._sensorScenes(net, cfg.presenceScenes);
    if (cfg.removesManual || cfg.mode === 'absence') this._removeManualFor(net, presence);
    if (cfg.mode === 'presenceAbsence') {
      this._removeRunsByKey(key, cfg.fadeTime);
      d.state.phase = 'absent';
      d.state.phaseSince = this.now;
      for (const s of this._sensorScenes(net, cfg.absenceScenes)) this._activate(s, { key, level: 'presence', origin: 'sensor', fade: cfg.fadeTime });
    } else {
      this._removeRunsByKey(key, cfg.fadeTime);
      d.state.phase = 'idle';
      d.state.phaseSince = this.now;
    }
  }
  _absenceEnd(d, cfg) {
    this._removeRunsByKey(`sensor:${d.id}`, cfg.fadeTime);
    d.state.phase = 'idle';
    d.state.phaseSince = this.now;
  }

  // Simulate the ambient light level (lux) at a daylight sensor. Active daylight scenes follow it.
  setLux(deviceId, lux) {
    const d = this.device(deviceId);
    if (d.type !== 'sensor' || d.profile !== 'daylight') throw new Error(`${d.name} is not a daylight sensor`);
    d.state.lux = Math.max(0, Number(lux) || 0);
    this._stepRuns();
    return this._done();
  }

  // ---- gallery: pictures with luminaire controls ----
  createGalleryPage(networkId, { name, image = null }) {
    const net = this.network(networkId);
    const p = { id: this._id('gal'), name: String(name || '').trim() || `Page ${net.galleryPages.length + 1}`, image, controls: [] };
    net.galleryPages.push(p);
    return this._done(p);
  }
  updateGalleryPage(pageId, patch) {
    const { page } = this._findPage(pageId);
    if (patch.name !== undefined && patch.name.trim()) page.name = patch.name.trim();
    if (patch.image !== undefined) page.image = patch.image;
    return this._done(page);
  }
  deleteGalleryPage(pageId) {
    const { net, page } = this._findPage(pageId);
    net.galleryPages = net.galleryPages.filter((p) => p !== page);
    return this._done();
  }
  // x and y are fractions (0..1) of the picture size.
  addGalleryControl(pageId, { deviceId, x, y }) {
    const { net, page } = this._findPage(pageId);
    const d = this.device(deviceId);
    if (d.type !== 'luminaire' || d.networkId !== net.id) throw new Error('A gallery control needs a luminaire of this network');
    const c = { deviceId, x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    page.controls.push(c);
    return this._done(c);
  }
  removeGalleryControl(pageId, index) {
    this._findPage(pageId).page.controls.splice(index, 1);
    return this._done();
  }
  tapGalleryControl(pageId, index) {
    const c = this._findPage(pageId).page.controls[index];
    if (!c) throw new Error('No such control');
    return this._done(this._toggle({ deviceId: c.deviceId }, 'manual'));
  }
  // Gestures on an empty area of the picture control every luminaire that has an icon on it.
  controlGalleryArea(pageId, patch) {
    const { page } = this._findPage(pageId);
    const ds = [...new Set(page.controls.map((c) => c.deviceId))].map((id) => this.device(id));
    const p = patch ?? { on: !ds.some((d) => this._base(d).on) };
    return this._done(this._applyMany(ds, p, 'manual'));
  }
  // Scenes and groups that contain luminaires of the picture (shown under it).
  galleryRelated(pageId) {
    const { net, page } = this._findPage(pageId);
    const ids = new Set(page.controls.map((c) => c.deviceId));
    const scenes = net.scenes.filter((s) => s.type === 'basic' && [...this._expand(s.targets).keys()].some((id) => ids.has(id)));
    const groups = net.groups.filter((g) => g.deviceIds.some((id) => ids.has(id)));
    return { scenes, groups };
  }

  // ---- state export / import ----
  exportState() {
    return { format: FORMAT, version: VERSION, state: structuredClone(this.state) };
  }
  importState(obj) {
    if (!obj || obj.format !== FORMAT) throw new Error('Not a wireless-light-control-mock export');
    if (obj.version !== VERSION) throw new Error(`Unsupported export version ${obj.version}`);
    const s = obj.state;
    if (!s || !Array.isArray(s.devices) || !Array.isArray(s.networks) || !Array.isArray(s.runs) || !s.clock) {
      throw new Error('Export is missing required state');
    }
    this.state = structuredClone(s);
    this.emit();
  }
  reset() {
    this.state = createInitialState();
    this.emit();
  }
}
