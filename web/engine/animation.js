import { DAY, parseHM } from './time.js';

const eff = (s) => (s.on ? s.level : 0);
const lerpNum = (a, b, f) => Math.round(a + (b - a) * f);

// Interpolate between two luminaire states. f in [0,1].
export function lerpState(a, b, f) {
  const level = lerpNum(eff(a), eff(b), f);
  const out = { ...b, on: level > 0, level };
  if (a.cct != null && b.cct != null) out.cct = lerpNum(a.cct, b.cct, f);
  if (a.rgb && b.rgb) {
    out.rgb = { r: lerpNum(a.rgb.r, b.rgb.r, f), g: lerpNum(a.rgb.g, b.rgb.g, f), b: lerpNum(a.rgb.b, b.rgb.b, f) };
  }
  return out;
}

// A track is the list of steps for one device: [{fade, hold, state|null}].
// state null means "keep the previous state". Returns the state at `elapsed` seconds.
export function trackState(track, from, elapsed, loop) {
  const cycle = track.reduce((n, s) => n + s.fade + s.hold, 0);
  const last = track.reduce((prev, s) => s.state ?? prev, from);
  if (cycle <= 0) return { state: last, done: true };
  let e = elapsed;
  let prev = from;
  if (loop) {
    if (Math.floor(e / cycle) > 0) prev = last;
    e = e % cycle;
  } else if (e >= cycle) {
    return { state: last, done: true };
  }
  for (const step of track) {
    const target = step.state ?? prev;
    if (e < step.fade) return { state: lerpState(prev, target, e / step.fade), done: false };
    e -= step.fade;
    if (e < step.hold) return { state: target, done: false };
    e -= step.hold;
    prev = target;
  }
  return { state: last, done: !loop };
}

// Circadian scene: keyframes [{time:'HH:MM', level, cct}] interpolated over a 24 h cycle.
export function circadianState(keyframes, secondOfDay) {
  const kfs = keyframes.map((k) => ({ ...k, t: parseHM(k.time) })).sort((a, b) => a.t - b.t);
  if (!kfs.length) return null;
  const i = kfs.findLastIndex((k) => k.t <= secondOfDay);
  const prev = i >= 0 ? kfs[i] : kfs[kfs.length - 1];
  const pt = i >= 0 ? prev.t : prev.t - DAY;
  const hasNext = i + 1 < kfs.length;
  const next = hasNext ? kfs[i + 1] : kfs[0];
  const nt = hasNext ? next.t : next.t + DAY;
  const f = nt === pt ? 0 : (secondOfDay - pt) / (nt - pt);
  const toState = (k) => ({ on: true, level: k.level, ...(k.cct != null ? { cct: k.cct } : {}) });
  return lerpState(toState(prev), toState(next), f);
}
