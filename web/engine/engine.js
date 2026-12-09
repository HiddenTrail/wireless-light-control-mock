import { FORMAT, VERSION, PROFILES, createInitialState, normalizeState } from './state.js';
import { trackState, circadianState } from './animation.js';
import { DAY, parseHM, secondOfDay, timerFireSecond, weekday } from './time.js';

// Control hierarchy: a command is ignored while the target holds a lock from a higher-priority source.
// User actions (app, scenes recalled in the app, wall switches) outrank sensors, which outrank timers.
export const PRIORITY = { manual: 3, scene: 3, switch: 3, sensor: 2, timer: 1 };
const DEFAULT_HOLD_SECONDS = 1800;

const stripSource = ({ activeSource, ...rest }) => structuredClone(rest);
const result = () => ({ applied: 0, blocked: 0, unreachable: 0 });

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
  // Luminaires addressed by a {deviceId} or {groupId} ref (extra fields on the ref are ignored).
  targets(ref) {
    if (ref.deviceId) {
      const d = this.state.devices.find((x) => x.id === ref.deviceId);
      return d && d.type === 'luminaire' && d.paired ? [d] : [];
    }
    if (ref.groupId) {
      for (const net of this.state.networks) {
        const g = net.groups.find((x) => x.id === ref.groupId);
        if (g) {
          return g.deviceIds
            .map((id) => this.state.devices.find((d) => d.id === id))
            .filter((d) => d && d.type === 'luminaire' && d.networkId === net.id);
        }
      }
    }
    return [];
  }
  _targetsOfRefs(refs) {
    const seen = new Map();
    for (const r of refs || []) for (const d of this.targets(r)) seen.set(d.id, d);
    return [...seen.values()];
  }

  // ---- networks and pairing ----
  createNetwork({ name = 'My network', firmwareGrade = 'evolution', sharing = { mode: 'open' }, deviceIds = [] } = {}) {
    const net = {
      id: this._id('net'), name, firmwareGrade, sharing,
      settings: { holdSeconds: DEFAULT_HOLD_SECONDS },
      groups: [], scenes: [], timers: [], galleryPages: [], switchConfigs: [], sensorConfigs: [],
    };
    this.state.networks.push(net);
    for (const id of deviceIds) this._pair(net, this.device(id));
    return this._done(net);
  }

  updateNetwork(id, patch) {
    const net = this.network(id);
    if (patch.name !== undefined) net.name = String(patch.name).trim() || net.name;
    if (patch.firmwareGrade !== undefined) {
      if (!['classic', 'evolution'].includes(patch.firmwareGrade)) throw new Error('Invalid firmware grade');
      net.firmwareGrade = patch.firmwareGrade;
    }
    if (patch.sharing !== undefined) net.sharing = { ...net.sharing, ...patch.sharing };
    if (patch.holdSeconds !== undefined) net.settings.holdSeconds = Math.max(0, Number(patch.holdSeconds) || 0);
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
    d.paired = true;
    d.networkId = net.id;
    if (d.type === 'switch') {
      net.switchConfigs.push({
        deviceId: d.id,
        buttons: Array.from({ length: d.buttonCount }, () => ({ action: 'none', target: null, holdBehaviour: 'none' })),
      });
    }
    if (d.type === 'sensor') {
      net.sensorConfigs.push({
        deviceId: d.id, kind: d.profile, targets: [], sceneOnDetect: null, absenceTimeout: 60, daylightTarget: 500,
      });
    }
  }

  pairDevice(networkId, deviceId) {
    this._pair(this.network(networkId), this.device(deviceId));
    return this._done();
  }

  _unpair(d) {
    const net = this.state.networks.find((n) => n.id === d.networkId);
    this._detach(d.id);
    if (net) {
      net.groups.forEach((g) => (g.deviceIds = g.deviceIds.filter((id) => id !== d.id)));
      net.switchConfigs = net.switchConfigs.filter((c) => c.deviceId !== d.id);
      net.sensorConfigs = net.sensorConfigs.filter((c) => c.deviceId !== d.id);
    }
    d.paired = false;
    d.networkId = null;
    d.lock = null;
    if (d.type === 'luminaire') d.state = { ...normalizeState(d.profile, { on: false, level: 100 }), activeSource: null };
    if (d.type === 'sensor') d.state = { occupied: false, lastMotion: null, lux: 0 };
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
    d.state = { ...normalizeState(profile, d.state), activeSource: d.state.activeSource };
    return this._done();
  }

  // Mesh simulation: an out-of-range device is an island and ignores commands.
  setInRange(deviceId, inRange) {
    this.device(deviceId).inRange = !!inRange;
    return this._done();
  }

  // ---- groups ----
  createGroup(networkId, { name, deviceIds = [] }) {
    const net = this.network(networkId);
    if (!String(name || '').trim()) throw new Error('Group needs a name');
    const g = { id: this._id('grp'), name: name.trim(), deviceIds: this._validLumIds(net, deviceIds) };
    net.groups.push(g);
    return this._done(g);
  }
  updateGroup(groupId, { name, deviceIds }) {
    const g = this.group(groupId);
    const net = this.state.networks.find((n) => n.groups.includes(g));
    if (name !== undefined && name.trim()) g.name = name.trim();
    if (deviceIds) g.deviceIds = this._validLumIds(net, deviceIds);
    return this._done(g);
  }
  deleteGroup(groupId) {
    const g = this.group(groupId);
    const net = this.state.networks.find((n) => n.groups.includes(g));
    net.groups = net.groups.filter((x) => x !== g);
    return this._done();
  }
  _validLumIds(net, ids) {
    return ids.filter((id) => {
      const d = this.state.devices.find((x) => x.id === id);
      return d && d.type === 'luminaire' && d.networkId === net.id;
    });
  }

  // ---- direct control ----
  _activeLock(d) {
    if (d.lock && d.lock.expiresAt != null && d.lock.expiresAt <= this.now) d.lock = null;
    return d.lock;
  }
  _canApply(d, source) {
    if (!d.paired || !d.inRange) return 'unreachable';
    const lock = this._activeLock(d);
    if (lock && PRIORITY[source] < PRIORITY[lock.source]) return 'blocked';
    return 'ok';
  }
  _setLock(d, source) {
    if (source === 'timer') d.lock = null;
    else if (source === 'sensor') d.lock = { source, expiresAt: null };
    else d.lock = { source, expiresAt: this.now + this.network(d.networkId).settings.holdSeconds };
  }
  _apply(d, patch, source, { anim = false, lock = true } = {}) {
    const status = this._canApply(d, source);
    if (status !== 'ok') return status;
    if (!anim) {
      this._detach(d.id);
      if (lock) this._setLock(d, source);
    }
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    d.state = { ...normalizeState(d.profile, { ...d.state, ...clean }), activeSource: source };
    return 'ok';
  }
  _applyMany(devices, patch, source, opts) {
    const res = result();
    for (const d of devices) {
      const status = this._apply(d, patch, source, opts);
      res[status === 'ok' ? 'applied' : status]++;
    }
    return res;
  }

  control(ref, patch, source = 'manual') {
    return this._done(this._applyMany(this.targets(ref), patch, source));
  }
  _toggle(ref, source) {
    const ds = this.targets(ref);
    return this._applyMany(ds, { on: !ds.some((d) => d.state.on) }, source);
  }
  toggle(ref, source = 'manual') {
    return this._done(this._toggle(ref, source));
  }

  // ---- animations ----
  _detach(deviceId) {
    for (const a of this.state.animations) {
      if (a.kind === 'steps') {
        delete a.tracks[deviceId];
        delete a.from[deviceId];
      } else a.deviceIds = a.deviceIds.filter((id) => id !== deviceId);
    }
    this._pruneAnims();
  }
  _pruneAnims() {
    this.state.animations = this.state.animations.filter((a) =>
      a.kind === 'steps' ? Object.keys(a.tracks).length : a.deviceIds.length,
    );
  }
  stopScene(sceneId) {
    this.state.animations = this.state.animations.filter((a) => a.sceneId !== sceneId);
    return this._done();
  }
  isRunning(sceneId) {
    return this.state.animations.some((a) => a.sceneId === sceneId);
  }

  // Map deviceId -> state for a list of scene targets (later targets win).
  _expand(targets) {
    const map = new Map();
    for (const t of targets) for (const d of this.targets(t)) map.set(d.id, t.state ?? null);
    return map;
  }

  _startSteps(steps, loop, source, sceneId) {
    const perStep = steps.map((s) => this._expand(s.targets));
    const ids = new Set(perStep.flatMap((m) => [...m.keys()]));
    const res = result();
    const tracks = {};
    const from = {};
    for (const id of ids) {
      const d = this.device(id);
      const status = this._canApply(d, source);
      if (status !== 'ok') {
        res[status]++;
        continue;
      }
      res.applied++;
      this._detach(id);
      this._setLock(d, source);
      tracks[id] = steps.map((s, i) => ({ fade: s.fade || 0, hold: s.hold || 0, state: perStep[i].get(id) ?? null }));
      from[id] = stripSource(d.state);
    }
    if (res.applied) {
      this.state.animations.push({ id: this._id('anim'), kind: 'steps', sceneId, source, start: this.now, loop: !!loop, tracks, from });
      this._stepAnims();
    }
    return res;
  }

  _startCircadian(scene, source) {
    const res = result();
    const deviceIds = [];
    for (const d of this._targetsOfRefs(scene.targets)) {
      const status = this._canApply(d, source);
      if (status !== 'ok') {
        res[status]++;
        continue;
      }
      res.applied++;
      this._detach(d.id);
      this._setLock(d, source);
      deviceIds.push(d.id);
    }
    if (deviceIds.length) {
      this.state.animations.push({ id: this._id('anim'), kind: 'circadian', sceneId: scene.id, source, keyframes: structuredClone(scene.keyframes), deviceIds });
      this._stepAnims();
    }
    return res;
  }

  _stepAnims() {
    for (const a of [...this.state.animations]) {
      if (a.kind === 'circadian') {
        const st = circadianState(a.keyframes, secondOfDay(this.now));
        for (const id of [...a.deviceIds]) {
          if (this._apply(this.device(id), st, a.source, { anim: true }) !== 'ok') a.deviceIds = a.deviceIds.filter((x) => x !== id);
        }
        continue;
      }
      const elapsed = this.now - a.start;
      let allDone = true;
      for (const id of Object.keys(a.tracks)) {
        const { state, done } = trackState(a.tracks[id], a.from[id], elapsed, a.loop);
        if (this._apply(this.device(id), state, a.source, { anim: true }) !== 'ok') {
          delete a.tracks[id];
          delete a.from[id];
        } else if (!done) allDone = false;
      }
      if (allDone) a.tracks = {};
    }
    this._pruneAnims();
  }

  // ---- scenes ----
  createScene(networkId, scene) {
    const net = this.network(networkId);
    const s = this._sceneFrom(scene);
    s.id = this._id('scn');
    net.scenes.push(s);
    return this._done(s);
  }
  updateScene(sceneId, scene) {
    const { net, scene: old } = this._findScene(sceneId);
    const s = this._sceneFrom(scene);
    s.id = old.id;
    net.scenes[net.scenes.indexOf(old)] = s;
    this.state.animations = this.state.animations.filter((a) => a.sceneId !== sceneId);
    return this._done(s);
  }
  deleteScene(sceneId) {
    const { net, scene } = this._findScene(sceneId);
    net.scenes = net.scenes.filter((s) => s !== scene);
    net.timers = net.timers.filter((t) => t.sceneId !== sceneId);
    this.state.animations = this.state.animations.filter((a) => a.sceneId !== sceneId);
    return this._done();
  }
  _sceneFrom({ name, type = 'static', targets = [], steps = [], keyframes = [], loop = false }) {
    if (!String(name || '').trim()) throw new Error('Scene needs a name');
    if (!['static', 'animation', 'circadian'].includes(type)) throw new Error(`Unsupported scene type ${type}`);
    const s = { name: name.trim(), type };
    if (type === 'static') {
      if (!targets.length) throw new Error('Scene has no targets');
      s.targets = structuredClone(targets);
    } else if (type === 'animation') {
      if (!steps.length) throw new Error('Animation needs at least one step');
      s.steps = steps.map((st) => ({ fade: Number(st.fade) || 0, hold: Number(st.hold) || 0, targets: structuredClone(st.targets) }));
      s.loop = !!loop;
    } else {
      if (!keyframes.length) throw new Error('Circadian scene needs keyframes');
      if (!targets.length) throw new Error('Scene has no targets');
      keyframes.forEach((k) => parseHM(k.time));
      s.targets = structuredClone(targets);
      s.keyframes = keyframes.map((k) => ({ time: k.time, level: Number(k.level), ...(k.cct != null && k.cct !== '' ? { cct: Number(k.cct) } : {}) }));
    }
    return s;
  }

  _recall(sceneId, source, { fadeIn = 0 } = {}) {
    const { scene } = this._findScene(sceneId);
    if (scene.type === 'animation') return this._startSteps(scene.steps, scene.loop, source, scene.id);
    if (scene.type === 'circadian') return this._startCircadian(scene, source);
    if (fadeIn > 0) return this._startSteps([{ fade: fadeIn, hold: 0, targets: scene.targets }], false, source, scene.id);
    const res = result();
    for (const [id, state] of this._expand(scene.targets)) {
      const status = this._apply(this.device(id), state || {}, source);
      res[status === 'ok' ? 'applied' : status]++;
    }
    return res;
  }
  recallScene(sceneId, source = 'scene', opts) {
    return this._done(this._recall(sceneId, source, opts));
  }

  // ---- timers ----
  createTimer(networkId, { sceneId, trigger = 'time', time = '18:00', offset = 0, days = [0, 1, 2, 3, 4, 5, 6], fadeIn = 0, enabled = true }) {
    const net = this.network(networkId);
    this._findScene(sceneId);
    if (!['time', 'sunrise', 'sunset'].includes(trigger)) throw new Error('Invalid timer trigger');
    if (trigger === 'time') parseHM(time);
    const t = { id: this._id('tmr'), sceneId, trigger, time, offset: Number(offset) || 0, days: [...days], fadeIn: Number(fadeIn) || 0, enabled: !!enabled };
    net.timers.push(t);
    return this._done(t);
  }
  updateTimer(timerId, patch) {
    for (const net of this.state.networks) {
      const t = net.timers.find((x) => x.id === timerId);
      if (t) {
        const next = { ...t, ...patch, id: t.id };
        if (next.trigger === 'time') parseHM(next.time);
        this._findScene(next.sceneId);
        Object.assign(t, next);
        return this._done(t);
      }
    }
    throw new Error(`Unknown timer ${timerId}`);
  }
  deleteTimer(timerId) {
    for (const net of this.state.networks) net.timers = net.timers.filter((t) => t.id !== timerId);
    return this._done();
  }

  // ---- clock ----
  // Move simulated time forward, firing timers and sensor absence timeouts in time order.
  advance(seconds) {
    if (!(seconds > 0)) return;
    const t0 = this.now;
    const t1 = t0 + seconds;
    const events = [];
    for (const net of this.state.networks) {
      for (const timer of net.timers) {
        if (!timer.enabled) continue;
        const fireSec = timerFireSecond(timer);
        for (let day = Math.floor(t0 / DAY) - 1; day <= Math.floor(t1 / DAY) + 1; day++) {
          const at = day * DAY + fireSec;
          if (at > t0 && at <= t1 && timer.days.includes(weekday(day * DAY))) {
            events.push({ at, run: () => this._recall(timer.sceneId, 'timer', { fadeIn: timer.fadeIn }) });
          }
        }
      }
      for (const cfg of net.sensorConfigs) {
        const d = this.device(cfg.deviceId);
        if (cfg.kind !== 'presence' || !d.state.occupied) continue;
        const at = d.state.lastMotion + cfg.absenceTimeout;
        if (at <= t1) events.push({ at: Math.max(at, t0), run: () => this._vacate(d, cfg) });
      }
    }
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      this.state.clock.t = e.at;
      this._stepAnims();
      e.run();
    }
    this.state.clock.t = t1;
    this._stepAnims();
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
    if (patch.action !== undefined && !['none', 'toggle', 'scene', 'cycle'].includes(patch.action)) throw new Error('Invalid action');
    Object.assign(b, patch);
    if (patch.action !== undefined && patch.target === undefined) b.target = patch.action === 'cycle' ? [] : null;
    return this._done(b);
  }
  _switchConfig(deviceId) {
    const d = this.device(deviceId);
    const cfg = d.paired && this.network(d.networkId).switchConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg) throw new Error(`${d.name} is not a paired switch`);
    return cfg;
  }

  // Short press runs the button action. Holding (holdSeconds >= 1) on a "toggle" button with
  // holdBehaviour "dim" ramps the level 10%/s, alternating up/down on each hold.
  pressSwitch(deviceId, index = 0, { holdSeconds = 0 } = {}) {
    const d = this.device(deviceId);
    const cfg = this._switchConfig(deviceId);
    if (!d.inRange) return this._done({ ...result(), unreachable: 1 });
    const b = cfg.buttons[index];
    if (!b) throw new Error(`Switch has no button ${index + 1}`);
    let res = result();
    if (b.action === 'toggle' && b.target) {
      if (holdSeconds >= 1 && b.holdBehaviour === 'dim') {
        const ds = this.targets(b.target);
        const dir = b.dimDir ?? 1;
        const base = ds.length ? Math.max(...ds.map((x) => (x.state.on ? x.state.level : 0))) : 0;
        const level = Math.max(1, Math.min(100, base + dir * 10 * holdSeconds));
        res = this._applyMany(ds, { on: true, level }, 'switch');
        b.dimDir = -dir;
      } else res = this._toggle(b.target, 'switch');
    } else if (b.action === 'scene' && b.target) {
      res = this._recall(b.target, 'switch');
    } else if (b.action === 'cycle' && b.target?.length) {
      const i = (b.cycleIndex ?? 0) % b.target.length;
      res = this._recall(b.target[i], 'switch');
      b.cycleIndex = (i + 1) % b.target.length;
    }
    return this._done(res);
  }

  // ---- sensors ----
  setSensorConfig(deviceId, patch) {
    const d = this.device(deviceId);
    const cfg = d.paired && this.network(d.networkId).sensorConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg) throw new Error(`${d.name} is not a paired sensor`);
    if (patch.absenceTimeout !== undefined) patch = { ...patch, absenceTimeout: Math.max(1, Number(patch.absenceTimeout) || 1) };
    if (patch.daylightTarget !== undefined) patch = { ...patch, daylightTarget: Math.max(1, Number(patch.daylightTarget) || 1) };
    Object.assign(cfg, patch);
    return this._done(cfg);
  }
  _sensor(deviceId, kind) {
    const d = this.device(deviceId);
    const cfg = d.paired && d.type === 'sensor' && this.network(d.networkId).sensorConfigs.find((c) => c.deviceId === deviceId);
    if (!cfg || cfg.kind !== kind) throw new Error(`${d.name} is not a paired ${kind} sensor`);
    return { d, cfg };
  }

  // Simulate the presence sensor detecting movement.
  detectMotion(deviceId) {
    const { d, cfg } = this._sensor(deviceId, 'presence');
    if (!d.inRange) return this._done(result());
    d.state.lastMotion = this.now;
    let res = result();
    if (!d.state.occupied) {
      d.state.occupied = true;
      res = cfg.sceneOnDetect
        ? this._recall(cfg.sceneOnDetect, 'sensor')
        : this._applyMany(this._targetsOfRefs(cfg.targets), { on: true }, 'sensor');
    }
    return this._done(res);
  }
  _vacate(d, cfg) {
    d.state.occupied = false;
    const ds = this._targetsOfRefs(cfg.targets);
    this._applyMany(ds, { on: false }, 'sensor');
    for (const l of ds) if (l.lock?.source === 'sensor') l.lock = null;
  }

  // Simulate the ambient light level (lux) seen by a daylight sensor. Targets are dimmed to
  // level = 100 * (1 - lux / daylightTarget), clamped to 0..100. Does not take a lock.
  setLux(deviceId, lux) {
    const { d, cfg } = this._sensor(deviceId, 'daylight');
    d.state.lux = Math.max(0, Number(lux) || 0);
    if (!d.inRange) return this._done(result());
    const level = Math.round(100 * Math.max(0, 1 - d.state.lux / cfg.daylightTarget));
    return this._done(this._applyMany(this._targetsOfRefs(cfg.targets), { on: level > 0, level }, 'sensor', { lock: false }));
  }

  // ---- gallery ----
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
  // x and y are fractions (0..1) of the image size.
  addGalleryControl(pageId, { ref, x, y }) {
    const { page } = this._findPage(pageId);
    if (!ref || !(ref.deviceId || ref.groupId || ref.sceneId)) throw new Error('Control needs a target');
    const c = { ref, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    page.controls.push(c);
    return this._done(c);
  }
  removeGalleryControl(pageId, index) {
    const { page } = this._findPage(pageId);
    page.controls.splice(index, 1);
    return this._done();
  }
  tapGalleryControl(pageId, index) {
    const { page } = this._findPage(pageId);
    const c = page.controls[index];
    if (!c) throw new Error('No such control');
    if (c.ref.sceneId) return this._done(this._recall(c.ref.sceneId, 'scene'));
    return this._done(this._toggle(c.ref, 'manual'));
  }

  // ---- state export / import ----
  exportState() {
    return { format: FORMAT, version: VERSION, state: structuredClone(this.state) };
  }
  importState(obj) {
    if (!obj || obj.format !== FORMAT) throw new Error('Not a wireless-light-control-mock export');
    if (obj.version !== VERSION) throw new Error(`Unsupported export version ${obj.version}`);
    const s = obj.state;
    if (!s || !Array.isArray(s.devices) || !Array.isArray(s.networks) || !Array.isArray(s.animations) || !s.clock) {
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
