// Simulated clock helpers. Time is absolute seconds since Monday 00:00 of the simulation.
export const DAY = 86400;
export const EPOCH_DATE = '2026-12-07'; // a Monday; used for date timers
export const SUNRISE = 6 * 3600 + 30 * 60; // fixed 06:30
export const SUNSET = 19 * 3600 + 30 * 60; // fixed 19:30
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  if (!m) throw new Error(`Invalid time "${s}", expected HH:MM`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60;
}

export const weekday = (t) => Math.floor(t / DAY) % 7;
export const secondOfDay = (t) => ((t % DAY) + DAY) % DAY;

// Calendar date (YYYY-MM-DD) of the day containing simulated time t.
export function dateOf(t) {
  const d = new Date(Date.parse(EPOCH_DATE + 'T00:00:00Z') + Math.floor(t / DAY) * DAY * 1000);
  return d.toISOString().slice(0, 10);
}

export function formatClock(t) {
  const s = Math.floor(secondOfDay(t));
  const p = (n) => String(n).padStart(2, '0');
  return `${DAY_NAMES[weekday(t)]} ${dateOf(t)} ${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

// Second of day for a time spec {kind:'time'|'sunrise'|'sunset', time?, offset? (minutes)}.
export function specSecond(spec) {
  const base = spec.kind === 'sunrise' ? SUNRISE : spec.kind === 'sunset' ? SUNSET : parseHM(spec.time || '00:00');
  return base + (spec.offset || 0) * 60;
}
