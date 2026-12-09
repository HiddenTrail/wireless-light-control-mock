export const PROFILES = { onoff: 'On/off', dimmer: 'Dimmer', tw: 'Tunable white', rgb: 'RGB' };
export const CCT_MIN = 2700;
export const CCT_MAX = 6500;
export const FORMAT = 'wireless-light-control-mock';
export const VERSION = 1;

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

// Refs address a luminaire, a group or a scene: {deviceId} | {groupId} | {sceneId}.
export const refKey = (r) => (r.deviceId ? 'd:' + r.deviceId : r.groupId ? 'g:' + r.groupId : 's:' + r.sceneId);
export function parseRefKey(k) {
  const id = k.slice(2);
  return k[0] === 'd' ? { deviceId: id } : k[0] === 'g' ? { groupId: id } : { sceneId: id };
}

function luminaire(id, name, profile) {
  return {
    id, name, type: 'luminaire', profile, paired: false, networkId: null, inRange: true, lock: null,
    state: { ...normalizeState(profile, { on: false, level: 100, cct: 4000, rgb: { r: 255, g: 255, b: 255 } }), activeSource: null },
  };
}
const switchDevice = (id, name, buttonCount) => ({
  id, name, type: 'switch', profile: 'switch', buttonCount, paired: false, networkId: null, inRange: true, lock: null, state: {},
});
const sensorDevice = (id, name, profile) => ({
  id, name, type: 'sensor', profile, paired: false, networkId: null, inRange: true, lock: null,
  state: { occupied: false, lastMotion: null, lux: 0 },
});

// Fresh simulation: all devices unpaired ("nearby"), clock at Monday 08:00.
export function createInitialState() {
  const devices = [
    luminaire('dev1', 'Ceiling A', 'tw'),
    luminaire('dev2', 'Ceiling B', 'tw'),
    luminaire('dev3', 'Spot 1', 'dimmer'),
    luminaire('dev4', 'Spot 2', 'dimmer'),
    luminaire('dev5', 'LED strip', 'rgb'),
    luminaire('dev6', 'Wall lamp', 'onoff'),
    switchDevice('dev7', 'Wall switch', 4),
    switchDevice('dev8', 'Bedside switch', 2),
    sensorDevice('dev9', 'Presence sensor', 'presence'),
    sensorDevice('dev10', 'Daylight sensor', 'daylight'),
  ];
  return { format: FORMAT, version: VERSION, nextId: 1, clock: { t: 8 * 3600 }, devices, networks: [], animations: [] };
}
