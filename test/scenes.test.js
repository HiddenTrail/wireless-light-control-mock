// Specs: specs/scenes.feature, specs/circadian-and-daylight.feature
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackState, profileValue, graphLevel } from '../web/engine/animation.js';
import { setup, st, lvl, scene } from './helpers.js';

test('basic scene: luminaires at 0% are switched off, others take the scene state', () => {
  const { e, net } = setup();
  e.control({ deviceId: 'dev4' }, { on: true, level: 80 });
  const s = e.createScene(net.id, {
    name: 'Evening',
    targets: [{ deviceId: 'dev1', state: { on: true, level: 40, cct: 2700 } }, { deviceId: 'dev4', state: { on: false } }],
  });
  e.recallScene(s.id);
  assert.deepEqual([st(e, 'dev1').level, st(e, 'dev1').cct, st(e, 'dev4').on], [40, 2700, false]);
  assert.equal(st(e, 'dev1').activeSource, 'scene');
  assert.ok(e.isActive(s.id));
});

test('scene toggling: second tap deactivates and the luminaires turn off', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'A', { dev3: 50 });
  e.toggleScene(s.id);
  assert.equal(lvl(e, 'dev3'), 50);
  e.toggleScene(s.id);
  assert.equal(lvl(e, 'dev3'), 0);
  assert.ok(!e.isActive(s.id));
});

test('scene validation and cleanup on delete', () => {
  const { e, net } = setup();
  assert.throws(() => e.createScene(net.id, { name: '', targets: [] }), /name/);
  assert.throws(() => e.createScene(net.id, { name: 'x', targets: [] }), /no luminaires/);
  assert.throws(() => e.createScene(net.id, { name: 'x', type: 'daylight', targets: [] }), /Unsupported scene type/);
  const a = scene(e, net, 'A', { dev3: 50 });
  const anim = e.createScene(net.id, { name: 'Anim', type: 'animation', steps: [{ kind: 'scene', sceneId: a.id, fade: 1 }, { kind: 'wait', seconds: 5 }] });
  assert.throws(() => e.createScene(net.id, { name: 'Nest', type: 'animation', steps: [{ kind: 'scene', sceneId: anim.id }] }), /basic scenes/);
  const t = e.createTimer(net.id, { sceneIds: [a.id], on: { kind: 'time', time: '09:00' } });
  e.deleteScene(a.id);
  assert.deepEqual(t.sceneIds, []);
  assert.deepEqual(net.scenes.find((s) => s.id === anim.id).steps, [{ kind: 'wait', seconds: 5 }]);
});

test('animation: steps fade, wait, then fade off at the end (default)', () => {
  const { e, net } = setup();
  const r = scene(e, net, 'Red', { dev3: 100 });
  const b = scene(e, net, 'Blue', { dev3: 50 });
  const anim = e.createScene(net.id, {
    name: 'Show',
    type: 'animation',
    steps: [{ kind: 'scene', sceneId: r.id, fade: 10 }, { kind: 'wait', seconds: 5 }, { kind: 'scene', sceneId: b.id, fade: 10 }],
  });
  e.recallScene(anim.id);
  e.advance(5);
  assert.equal(lvl(e, 'dev3'), 50); // halfway through the first fade, from off
  e.advance(10);
  assert.equal(lvl(e, 'dev3'), 100); // waiting
  e.advance(10); // t=25 would be 5 s into the second fade... elapsed 25: 10+5 wait done at 15, fade 15..25 ends
  assert.equal(lvl(e, 'dev3'), 50);
  e.advance(1);
  assert.equal(lvl(e, 'dev3'), 0); // animation ended: faded off
  assert.ok(!e.isActive(anim.id));
});

test('animation end behaviour: stay on the last step, or repeat', () => {
  const { e, net } = setup();
  const r = scene(e, net, 'Red', { dev3: 100 });
  const b = scene(e, net, 'Blue', { dev3: 50 });
  const steps = [{ kind: 'scene', sceneId: r.id, fade: 10 }, { kind: 'scene', sceneId: b.id, fade: 10 }];
  const stay = e.createScene(net.id, { name: 'Stay', type: 'animation', end: 'stay', steps });
  e.recallScene(stay.id);
  e.advance(30);
  assert.equal(lvl(e, 'dev3'), 50);
  assert.ok(e.isActive(stay.id));
  e.deactivateScene(stay.id);
  const rep = e.createScene(net.id, { name: 'Rep', type: 'animation', end: 'repeat', steps });
  e.recallScene(rep.id);
  e.advance(25); // second cycle, 5 s in: fading from 50 up to 100
  assert.equal(lvl(e, 'dev3'), 75);
  assert.ok(e.isActive(rep.id));
});

test('animation: relative dim level and a zero fade still takes about 0.2 s', () => {
  const { e, net } = setup();
  const r = scene(e, net, 'Red', { dev3: 80 });
  const anim = e.createScene(net.id, { name: 'Half', type: 'animation', end: 'stay', steps: [{ kind: 'scene', sceneId: r.id, fade: 0, dim: 50 }] });
  e.recallScene(anim.id);
  assert.equal(lvl(e, 'dev3'), 0);
  e.advance(0.1);
  assert.ok(lvl(e, 'dev3') > 0 && lvl(e, 'dev3') < 40);
  e.advance(0.2);
  assert.equal(lvl(e, 'dev3'), 40); // 80% x 50%
});

test('animation: a user command on a luminaire takes it out of the animation', () => {
  const { e, net } = setup();
  const r = scene(e, net, 'Red', { dev3: 100, dev4: 100 });
  const anim = e.createScene(net.id, { name: 'A', type: 'animation', end: 'repeat', steps: [{ kind: 'scene', sceneId: r.id, fade: 10 }, { kind: 'wait', seconds: 10 }] });
  e.recallScene(anim.id);
  e.control({ deviceId: 'dev3' }, { on: true, level: 20 });
  e.advance(15);
  assert.equal(lvl(e, 'dev3'), 20);
  assert.equal(lvl(e, 'dev4'), 100);
  assert.ok(e.isActive(anim.id));
});

test('trackState interpolates, holds and loops', () => {
  const track = [{ fade: 0, hold: 10, state: { on: true, level: 100 } }, { fade: 10, hold: 10, state: { on: true, level: 0 } }];
  const from = { on: false, level: 100 };
  assert.equal(trackState(track, from, 5, false).state.level, 100);
  assert.equal(trackState(track, from, 15, false).state.level, 50);
  assert.equal(trackState(track, from, 31, false).done, true);
  assert.equal(trackState(track, from, 45, true).state.level, 50);
});

test('time-based scene: the condition for the current time applies and switches at the boundary', () => {
  const { e, net } = setup();
  e.updateNetwork(net.id, { manualBehaviour: 'never' });
  const day = scene(e, net, 'Day', { dev3: 80 });
  const night = scene(e, net, 'Night', { dev3: 30 });
  assert.throws(() => e.createScene(net.id, { name: 'One', type: 'timeBased', conditions: [{ start: { kind: 'time', time: '08:00' }, scenes: [{ sceneId: day.id }] }] }), /two conditions/);
  const tb = e.createScene(net.id, {
    name: 'Kitchen',
    type: 'timeBased',
    conditions: [
      { start: { kind: 'time', time: '08:00' }, scenes: [{ sceneId: day.id, dim: 50 }] },
      { start: { kind: 'time', time: '21:00' }, scenes: [{ sceneId: night.id }] },
    ],
  });
  e.recallScene(tb.id); // 08:00
  assert.equal(lvl(e, 'dev3'), 40); // 80% x 50%
  e.advanceTo('21:01');
  assert.equal(lvl(e, 'dev3'), 30);
  e.deactivateScene(tb.id);
  e.advanceTo('03:00');
  e.recallScene(tb.id); // before the first start: last condition applies
  assert.equal(lvl(e, 'dev3'), 30);
});

// ---- circadian profiles ----
test('profileValue: curve interpolates and wraps, steps hold', () => {
  const pts = [{ time: '06:00', value: 2700 }, { time: '12:00', value: 5000 }];
  assert.equal(Math.round(profileValue(pts, 'curve', 9 * 3600)), 3850);
  assert.equal(profileValue(pts, 'curve', 12 * 3600), 5000);
  assert.equal(Math.round(profileValue(pts, 'curve', 3 * 3600)), 3083); // 12:00 -> 06:00 next day
  assert.equal(profileValue(pts, 'steps', 9 * 3600), 2700);
  assert.equal(profileValue([], 'curve', 0), null);
  assert.equal(graphLevel([{ lux: 0, level: 100 }, { lux: 1000, level: 0 }], 250), 75);
});

test('circadian scene: tunable white follows the profile for as long as the scene is active', () => {
  const { e, net } = setup();
  e.updateNetwork(net.id, { manualBehaviour: 'never' });
  const p = e.createProfile(net.id, { name: 'Day', cct: [{ time: '06:00', value: 2700 }, { time: '12:00', value: 5000 }] });
  const s = e.createScene(net.id, {
    name: 'Circ',
    targets: [{ deviceId: 'dev1', state: { on: true, level: 80, cct: 4000 } }, { deviceId: 'dev3', state: { on: true, level: 80 } }],
    circadian: p.id,
  });
  e.recallScene(s.id); // 08:00
  assert.equal(st(e, 'dev1').cct, 3467);
  assert.equal(lvl(e, 'dev1'), 80); // no dimmer graph: level untouched
  e.advance(4 * 3600);
  assert.equal(st(e, 'dev1').cct, 5000);
  assert.equal(st(e, 'dev3').cct, undefined);
  e.updateProfile(p.id, { name: 'Day', mode: 'steps', cct: [{ time: '06:00', value: 3000 }] }); // editing affects the scene
  assert.equal(st(e, 'dev1').cct, 3000);
  e.deleteProfile(p.id);
  assert.equal(net.scenes[0].circadian, null);
});

test('circadian profile with a dimmer graph sets the level; it cannot be combined with daylight control', () => {
  const { e, net } = setup();
  const p = e.createProfile(net.id, { name: 'Dim', dimmer: [{ time: '06:00', value: 20 }, { time: '12:00', value: 100 }] });
  const s = e.createScene(net.id, { name: 'C', targets: [{ deviceId: 'dev3', state: { on: true, level: 100 } }], circadian: p.id });
  e.recallScene(s.id);
  assert.equal(lvl(e, 'dev3'), 47);
  assert.throws(() => e.createScene(net.id, { name: 'D', targets: [{ deviceId: 'dev3', state: { on: true, level: 50 } }], circadian: p.id, daylight: { mode: 'basic', sensorIds: ['dev10'] } }), /dimmer graph/);
  assert.throws(() => e.createProfile(net.id, { name: 'None' }), /colour temperature and\/or dimmer/);
});

// ---- daylight scenes ----
const daylight = (e, net, mode, extra = {}, level = 80) =>
  e.createScene(net.id, { name: 'Day-' + mode, targets: [{ deviceId: 'dev3', state: { on: true, level } }], daylight: { mode, sensorIds: ['dev10'], ...extra } });

test('daylight basic on/off: two lux thresholds with hysteresis', () => {
  const { e, net } = setup();
  const s = daylight(e, net, 'basic', { onBelow: 300, offAbove: 600 });
  e.recallScene(s.id);
  assert.equal(lvl(e, 'dev3'), 80);
  e.setLux('dev10', 700);
  assert.equal(lvl(e, 'dev3'), 0);
  e.setLux('dev10', 450); // between thresholds: stays as it was
  assert.equal(lvl(e, 'dev3'), 0);
  e.setLux('dev10', 200);
  assert.equal(lvl(e, 'dev3'), 80);
  assert.throws(() => daylight(e, net, 'basic', { onBelow: 900, offAbove: 100 }), /must not exceed/);
});

test('daylight minimum level is relative to the scene level', () => {
  const { e, net } = setup();
  const s = daylight(e, net, 'basic', { onBelow: 300, offAbove: 600, minLevel: 10 });
  e.recallScene(s.id);
  e.setLux('dev10', 900);
  assert.equal(lvl(e, 'dev3'), 8); // 10% of 80%
});

test('daylight open loop follows the response graph; closed loop approaches a target lux', () => {
  const { e, net } = setup();
  const open = daylight(e, net, 'open');
  e.recallScene(open.id);
  e.setLux('dev10', 250);
  assert.equal(lvl(e, 'dev3'), 60); // graph 75% x scene 80%
  e.deactivateScene(open.id);
  const closed = daylight(e, net, 'closed', { target: 500 });
  e.recallScene(closed.id);
  e.setLux('dev10', 250);
  assert.equal(lvl(e, 'dev3'), 40); // 50% x 80%
  e.setLux('dev10', 600);
  assert.equal(lvl(e, 'dev3'), 0);
});

test('daylight uses the average of several sensors and only acts while the scene is active', () => {
  const { e, net } = setup();
  e.createNetwork({ name: 'Other', firmwareGrade: 'classic' });
  const s = e.createScene(net.id, {
    name: 'Two', targets: [{ deviceId: 'dev3', state: { on: true, level: 100 } }], daylight: { mode: 'closed', sensorIds: ['dev10', 'dev9'], target: 400 },
  });
  e.setLux('dev10', 400);
  assert.equal(lvl(e, 'dev3'), 0); // not active yet
  e.recallScene(s.id);
  e.device('dev9').state.lux = 0;
  e.setLux('dev10', 200); // average (200 + 0) / 2 = 100 -> 75%
  assert.equal(lvl(e, 'dev3'), 75);
  assert.throws(() => e.setLux('dev9', 10), /not a daylight sensor/);
});
