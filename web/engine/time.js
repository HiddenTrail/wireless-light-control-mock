// Simulated clock helpers. Time is absolute seconds since Monday 00:00 of the simulation.
export const DAY = 86400;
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

export function formatClock(t) {
  const s = Math.floor(secondOfDay(t));
  const p = (n) => String(n).padStart(2, '0');
  return `${DAY_NAMES[weekday(t)]} ${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

// Seconds after midnight at which a timer fires (before the day offset is applied).
export function timerFireSecond(timer) {
  const base =
    timer.trigger === 'sunrise' ? SUNRISE : timer.trigger === 'sunset' ? SUNSET : parseHM(timer.time || '00:00');
  return base + (timer.offset || 0) * 60;
}
