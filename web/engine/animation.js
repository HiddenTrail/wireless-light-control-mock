import { DAY, parseHM } from './time.js';

const eff = (s) => (s.on ? s.level : 0);
const lerpNum = (a, b, f) => Math.round(a + (b - a) * f);

// Interpolate between two luminaire states. f in [0,1].
export function lerpState(a, b, f) {
  if (f >= 1) return { ...b };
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

// Circadian profile graph: points [{time:'HH:MM', value}] over 24 h. mode 'curve' interpolates
// linearly (wrapping past midnight), 'steps' holds each value until the next point.
export function profileValue(points, mode, secondOfDay) {
  const ps = points.map((p) => ({ t: parseHM(p.time), v: Number(p.value) })).sort((a, b) => a.t - b.t);
  if (!ps.length) return null;
  const i = ps.findLastIndex((p) => p.t <= secondOfDay);
  const prev = i >= 0 ? ps[i] : ps[ps.length - 1];
  if (mode === 'steps') return prev.v;
  const pt = i >= 0 ? prev.t : prev.t - DAY;
  const hasNext = i + 1 < ps.length;
  const next = hasNext ? ps[i + 1] : ps[0];
  const nt = hasNext ? next.t : next.t + DAY;
  return nt === pt ? prev.v : prev.v + ((next.v - prev.v) * (secondOfDay - pt)) / (nt - pt);
}

// Piecewise-linear lookup in [{lux, level}] (open loop daylight graph), clamped at both ends.
export function graphLevel(graph, lux) {
  const g = [...graph].sort((a, b) => a.lux - b.lux);
  if (!g.length) return 100;
  if (lux <= g[0].lux) return g[0].level;
  for (let i = 1; i < g.length; i++) {
    if (lux <= g[i].lux) {
      const f = (lux - g[i - 1].lux) / (g[i].lux - g[i - 1].lux || 1);
      return g[i - 1].level + (g[i].level - g[i - 1].level) * f;
    }
  }
  return g[g.length - 1].level;
}
