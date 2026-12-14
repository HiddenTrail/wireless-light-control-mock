export const PROFILES = { onoff: 'On/off', dimmer: 'Dimmer', tw: 'Tunable white', rgb: 'RGB' };
export const CCT_MIN = 2700;
export const CCT_MAX = 6500;
export const FORMAT = 'wireless-light-control-mock';
export const VERSION = 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Reduce a luminaire state to the fields its profile supports.
export function normalizeState(profile, s) {
  const on = !!s.on;
  let level = clamp(Math.round(Number(s.level ?? 100)), 0, 100);
  if (profile === 'onoff') level = 100;
  else if (on && level === 0) level = 100;
  const out = { on, level };
  if (profile === 'tw') out.cct = clamp(Math.round(Number(s.cct ?? 4000)), CCT_MIN, CCT_MAX);
  if (profile === 'rgb') {
    const c = s.rgb || { r: 255, g: 255, b: 255 };
    out.rgb = { r: clamp(Math.round(c.r), 0, 255), g: clamp(Math.round(c.g), 0, 255), b: clamp(Math.round(c.b), 0, 255) };
  }
  return out;
}

// Refs address a luminaire or a group: {deviceId} | {groupId}.
export const refKey = (r) => (r.deviceId ? 'd:' + r.deviceId : 'g:' + r.groupId);
export function parseRefKey(k) {
  const id = k.slice(2);
  return k[0] === 'd' ? { deviceId: id } : { groupId: id };
}

// firmware: which network types a device can join. 'both' = Classic or Evolution.
function luminaire(id, name, profile, firmware = 'both') {
  return {
    id, name, type: 'luminaire', profile, firmware, paired: false, networkId: null, inRange: true, stack: [],
    state: { ...normalizeState(profile, { on: false, level: 100, cct: 4000, rgb: { r: 255, g: 255, b: 255 } }), activeSource: null, activeLevel: null },
  };
}
const switchDevice = (id, name, profile, buttonCount) => ({
  id, name, type: 'switch', profile, firmware: 'both', buttonCount, paired: false, networkId: null, inRange: true, stack: [], state: {},
});
const sensorDevice = (id, name, profile) => ({
  id, name, type: 'sensor', profile, firmware: 'both', paired: false, networkId: null, inRange: true, stack: [],
  state: { phase: 'idle', lastMotion: null, phaseSince: null, lux: 0 },
});

// Fresh simulation: all devices unpaired ("nearby"), clock at Monday 08:00.
export function createInitialState() {
  const devices = [
    luminaire('dev1', 'Ceiling A', 'tw'),
    luminaire('dev2', 'Ceiling B', 'tw'),
    luminaire('dev3', 'Spot 1', 'dimmer'),
    luminaire('dev4', 'Spot 2', 'dimmer'),
    luminaire('dev5', 'LED strip 1', 'rgb'),
    luminaire('dev6', 'Wall lamp', 'onoff', 'classic'),
    switchDevice('dev7', 'Xpress switch', 'xpress', 4),
    switchDevice('dev8', 'Panel switch', 'panel', 2),
    sensorDevice('dev9', 'Presence sensor', 'presence'),
    sensorDevice('dev10', 'Daylight sensor', 'daylight'),
    luminaire('dev11', 'LED strip 2', 'rgb'),
    luminaire('dev12', 'Wall light', 'dimmer'),
  ];
  return { format: FORMAT, version: VERSION, nextId: 1, seq: 0, clock: { t: 8 * 3600 }, devices, networks: [], runs: [] };
}
