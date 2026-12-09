import { Engine } from '../web/engine/engine.js';

// Seed devices: dev1,dev2 tunable white; dev3,dev4 dimmer; dev5 RGB; dev6 on/off (Classic only);
// dev7 Xpress (4 buttons); dev8 panel switch (2); dev9 presence sensor; dev10 daylight sensor.
// Clock starts Monday 2026-12-07 08:00. Returns a Classic network holding every device.
export function setup() {
  const e = new Engine();
  const net = e.createNetwork({ name: 'Test', firmwareGrade: 'classic', deviceIds: e.state.devices.map((d) => d.id) });
  return { e, net };
}
export const st = (e, id) => e.device(id).state;
export const lvl = (e, id) => (st(e, id).on ? st(e, id).level : 0);
// Basic scene setting luminaires to a level (0 = off).
export function scene(e, net, name, levels, extra = {}) {
  return e.createScene(net.id, {
    name,
    targets: Object.entries(levels).map(([deviceId, level]) => ({ deviceId, state: level ? { on: true, level } : { on: false } })),
    ...extra,
  });
}
