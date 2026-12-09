import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../web/engine/engine.js';
import { trackState, circadianState } from '../web/engine/animation.js';

// Network with all luminaires + switches + sensors paired. Seed ids: dev1..dev6 luminaires
// (dev1,dev2 tw; dev3,dev4 dimmer; dev5 rgb; dev6 on/off), dev7/dev8 switches, dev9 presence, dev10 daylight.
function setup() {
  const e = new Engine();
  const net = e.createNetwork({ name: 'Test', deviceIds: e.state.devices.map((d) => d.id) });
  return { e, net };
}
const st = (e, id) => e.device(id).state;

test('devices start unpaired; creating a network pairs the chosen ones', () => {
  const e = new Engine();
  assert.ok(e.state.devices.every((d) => !d.paired));
  const net = e.createNetwork({ name: 'A', deviceIds: ['dev1', 'dev7'] });
  assert.equal(e.device('dev1').networkId, net.id);
  assert.equal(net.switchConfigs.length, 1);
  assert.throws(() => e.pairDevice(net.id, 'dev1'), /already paired/);
  e.unpairDevice('dev1');
  assert.equal(e.device('dev1').paired, false);
});

test('control normalises state by profile', () => {
  const { e } = setup();
  e.control({ deviceId: 'dev1' }, { on: true, level: 150, cct: 9000 });
  assert.deepEqual([st(e, 'dev1').level, st(e, 'dev1').cct], [100, 6500]);
  e.control({ deviceId: 'dev6' }, { on: true, level: 30 });
  assert.equal(st(e, 'dev6').level, 100); // on/off ignores level
  e.control({ deviceId: 'dev3' }, { on: true, level: 40, cct: 3000 });
  assert.equal(st(e, 'dev3').cct, undefined); // dimmer has no cct
  e.control({ deviceId: 'dev5' }, { on: true, rgb: { r: 255, g: 0, b: 0 } });
  assert.deepEqual(st(e, 'dev5').rgb, { r: 255, g: 0, b: 0 });
});

test('groups are controlled as one and toggle by "any on"', () => {
  const { e, net } = setup();
  const g = e.createGroup(net.id, { name: 'Spots', deviceIds: ['dev3', 'dev4', 'dev7'] });
  assert.deepEqual(g.deviceIds, ['dev3', 'dev4']); // switch filtered out
  e.control({ groupId: g.id }, { on: true, level: 60 });
  assert.deepEqual([st(e, 'dev3').level, st(e, 'dev4').level], [60, 60]);
  e.toggle({ groupId: g.id });
  assert.ok(!st(e, 'dev3').on && !st(e, 'dev4').on);
  e.toggle({ deviceId: 'dev3' });
  e.toggle({ groupId: g.id }); // one is on -> all off
  assert.ok(!st(e, 'dev3').on);
});

test('out-of-range devices ignore commands', () => {
  const { e } = setup();
  e.setInRange('dev1', false);
  const res = e.control({ deviceId: 'dev1' }, { on: true });
  assert.equal(res.unreachable, 1);
  assert.equal(st(e, 'dev1').on, false);
});

test('static scene recall', () => {
  const { e, net } = setup();
  const s = e.createScene(net.id, {
    name: 'Evening',
    targets: [{ deviceId: 'dev1', state: { on: true, level: 40, cct: 2700 } }, { deviceId: 'dev3', state: { on: false } }],
  });
  e.control({ deviceId: 'dev3' }, { on: true });
  e.recallScene(s.id);
  assert.deepEqual([st(e, 'dev1').level, st(e, 'dev1').cct, st(e, 'dev3').on], [40, 2700, false]);
  assert.equal(st(e, 'dev1').activeSource, 'scene');
});

test('control hierarchy: user > sensor > timer', () => {
  const { e, net } = setup();
  const on = e.createScene(net.id, { name: 'On', targets: [{ deviceId: 'dev3', state: { on: true, level: 80 } }] });
  const off = e.createScene(net.id, { name: 'Off', targets: [{ deviceId: 'dev3', state: { on: false } }] });
  e.createTimer(net.id, { sceneId: off.id, trigger: 'time', time: '08:10' });
  e.setSensorConfig('dev9', { targets: [{ deviceId: 'dev3' }], absenceTimeout: 600 });

  // sensor outranks timer: occupied room is not switched off by the timer
  e.detectMotion('dev9');
  assert.equal(st(e, 'dev3').on, true);
  e.advance(15 * 60);
  assert.equal(st(e, 'dev3').on, false); // vacated at 08:10 (motion 08:00 + 600 s) then timer; both off
  e.detectMotion('dev9');
  e.advanceTo('08:10'); // next day, still occupied? lastMotion + 600 s passes first
  assert.equal(st(e, 'dev3').on, false);

  // user outranks sensor: manual on is not turned off by absence
  e.control({ deviceId: 'dev3' }, { on: true, level: 50 });
  e.detectMotion('dev9');
  e.advance(700);
  assert.equal(st(e, 'dev3').on, true);
  assert.equal(st(e, 'dev3').activeSource, 'manual');

  // the user lock expires after holdSeconds, then a timer can act again
  e.advance(1900);
  e.recallScene(off.id, 'timer');
  assert.equal(st(e, 'dev3').on, false);
  assert.ok(on);
});

test('timer fires at its time on selected days and respects fade-in', () => {
  const { e, net } = setup(); // Monday 08:00
  const s = e.createScene(net.id, { name: 'Lights', targets: [{ deviceId: 'dev3', state: { on: true, level: 100 } }] });
  e.createTimer(net.id, { sceneId: s.id, trigger: 'time', time: '18:00', days: [0], fadeIn: 100 });
  e.advanceTo('17:59');
  assert.equal(st(e, 'dev3').on, false);
  e.advance(60 + 50); // 18:00 + 50 s of a 100 s fade
  assert.equal(st(e, 'dev3').level, 50);
  assert.equal(st(e, 'dev3').activeSource, 'timer');
  e.advance(60);
  assert.equal(st(e, 'dev3').level, 100);
  assert.equal(e.state.animations.length, 0);
  // Tuesday 18:00: day not selected
  e.control({ deviceId: 'dev3' }, { on: false });
  e.advance(86400 + 3600);
  assert.equal(st(e, 'dev3').on, false);
});

test('sunset timer with offset', () => {
  const { e, net } = setup();
  const s = e.createScene(net.id, { name: 'Dusk', targets: [{ deviceId: 'dev3', state: { on: true, level: 70 } }] });
  e.createTimer(net.id, { sceneId: s.id, trigger: 'sunset', offset: -30 }); // 19:00
  e.advanceTo('18:59');
  assert.equal(st(e, 'dev3').on, false);
  e.advance(120);
  assert.equal(st(e, 'dev3').on, true);
});

test('animation steps, fades and loops', () => {
  const steps = [
    { fade: 0, hold: 10, state: { on: true, level: 100 } },
    { fade: 10, hold: 10, state: { on: true, level: 0 } },
  ];
  const from = { on: false, level: 100 };
  assert.equal(trackState(steps, from, 5, false).state.level, 100);
  assert.equal(trackState(steps, from, 15, false).state.level, 50);
  assert.equal(trackState(steps, from, 25, false).done, false);
  assert.equal(trackState(steps, from, 31, false).done, true);
  assert.equal(trackState(steps, from, 35, true).state.level, 100); // looped
  assert.equal(trackState(steps, from, 45, true).state.level, 50);

  const { e, net } = setup();
  const s = e.createScene(net.id, {
    name: 'Pulse', type: 'animation', loop: true,
    steps: [
      { fade: 0, hold: 10, targets: [{ deviceId: 'dev3', state: { on: true, level: 100 } }] },
      { fade: 10, hold: 10, targets: [{ deviceId: 'dev3', state: { on: false } }] },
    ],
  });
  e.recallScene(s.id);
  assert.equal(st(e, 'dev3').level, 100);
  e.advance(15);
  assert.equal(st(e, 'dev3').level, 50);
  e.advance(25); // t=40 -> second cycle, 0 s into cycle 3? 40 % 40 = 0 -> level 100
  assert.equal(st(e, 'dev3').level, 100);
  assert.ok(e.isRunning(s.id));
  e.control({ deviceId: 'dev3' }, { on: false }); // user action stops the animation for that device
  assert.ok(!e.isRunning(s.id));
});

test('non-looping animation ends and is removed', () => {
  const { e, net } = setup();
  const s = e.createScene(net.id, {
    name: 'Once', type: 'animation',
    steps: [{ fade: 5, hold: 0, targets: [{ deviceId: 'dev3', state: { on: true, level: 80 } }] }],
  });
  e.recallScene(s.id);
  e.advance(10);
  assert.equal(st(e, 'dev3').level, 80);
  assert.equal(e.state.animations.length, 0);
});

test('circadian scene follows time of day', () => {
  const kfs = [{ time: '06:00', level: 20, cct: 2700 }, { time: '12:00', level: 100, cct: 5000 }];
  assert.equal(circadianState(kfs, 9 * 3600).level, 60);
  assert.equal(circadianState(kfs, 12 * 3600).cct, 5000);
  assert.equal(circadianState(kfs, 3 * 3600).level, 33); // wraps: 15 h into the 18 h fade 12:00 -> 06:00

  const { e, net } = setup();
  const s = e.createScene(net.id, { name: 'Day', type: 'circadian', keyframes: kfs, targets: [{ deviceId: 'dev1' }] });
  e.recallScene(s.id); // 08:00
  assert.equal(st(e, 'dev1').level, 47); // 20 + 80 * (2/6)
  e.advance(4 * 3600); // 12:00
  assert.deepEqual([st(e, 'dev1').level, st(e, 'dev1').cct], [100, 5000]);
});

test('switch actions: toggle, scene, cycle, hold-to-dim', () => {
  const { e, net } = setup();
  const a = e.createScene(net.id, { name: 'A', targets: [{ deviceId: 'dev3', state: { on: true, level: 30 } }] });
  const b = e.createScene(net.id, { name: 'B', targets: [{ deviceId: 'dev3', state: { on: true, level: 90 } }] });
  e.setSwitchButton('dev7', 0, { action: 'toggle', target: { deviceId: 'dev4' }, holdBehaviour: 'dim' });
  e.setSwitchButton('dev7', 1, { action: 'scene', target: a.id });
  e.setSwitchButton('dev7', 2, { action: 'cycle', target: [a.id, b.id] });

  e.pressSwitch('dev7', 0);
  assert.equal(st(e, 'dev4').on, true);
  assert.equal(st(e, 'dev4').activeSource, 'switch');
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // up from 100 stays clamped at 100
  assert.equal(st(e, 'dev4').level, 100);
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // direction flipped: down by 30
  assert.equal(st(e, 'dev4').level, 70);

  e.pressSwitch('dev7', 1);
  assert.equal(st(e, 'dev3').level, 30);
  e.pressSwitch('dev7', 2);
  assert.equal(st(e, 'dev3').level, 30);
  e.pressSwitch('dev7', 2);
  assert.equal(st(e, 'dev3').level, 90);
  e.pressSwitch('dev7', 2);
  assert.equal(st(e, 'dev3').level, 30); // wrapped around
});

test('presence sensor turns on targets and off after the absence timeout', () => {
  const { e, net } = setup();
  const s = e.createScene(net.id, { name: 'Occupied', targets: [{ deviceId: 'dev3', state: { on: true, level: 60 } }] });
  e.setSensorConfig('dev9', { targets: [{ deviceId: 'dev3' }, { deviceId: 'dev4' }], sceneOnDetect: s.id, absenceTimeout: 120 });
  e.detectMotion('dev9');
  assert.equal(st(e, 'dev3').level, 60);
  e.advance(100);
  e.detectMotion('dev9'); // resets the timeout
  e.advance(100);
  assert.equal(st(e, 'dev3').on, true);
  e.advance(30);
  assert.equal(st(e, 'dev3').on, false);
  assert.equal(e.device('dev9').state.occupied, false);
  assert.equal(e.device('dev3').lock, null);
});

test('daylight sensor dims targets as ambient light rises', () => {
  const { e } = setup();
  e.setSensorConfig('dev10', { targets: [{ deviceId: 'dev3' }], daylightTarget: 500 });
  e.setLux('dev10', 0);
  assert.equal(st(e, 'dev3').level, 100);
  e.setLux('dev10', 250);
  assert.equal(st(e, 'dev3').level, 50);
  e.setLux('dev10', 800);
  assert.equal(st(e, 'dev3').on, false);
  assert.throws(() => e.detectMotion('dev10'), /presence/);
});

test('gallery controls toggle devices and recall scenes', () => {
  const { e, net } = setup();
  const p = e.createGalleryPage(net.id, { name: 'Room', image: null });
  e.addGalleryControl(p.id, { ref: { deviceId: 'dev3' }, x: 0.25, y: 0.5 });
  const s = e.createScene(net.id, { name: 'S', targets: [{ deviceId: 'dev4', state: { on: true, level: 20 } }] });
  e.addGalleryControl(p.id, { ref: { sceneId: s.id }, x: 2, y: -1 });
  assert.deepEqual([p.controls[1].x, p.controls[1].y], [1, 0]); // clamped
  e.tapGalleryControl(p.id, 0);
  assert.equal(st(e, 'dev3').on, true);
  e.tapGalleryControl(p.id, 1);
  assert.equal(st(e, 'dev4').level, 20);
});

test('unpairing removes a device from groups, configs and animations', () => {
  const { e, net } = setup();
  const g = e.createGroup(net.id, { name: 'G', deviceIds: ['dev3', 'dev4'] });
  e.unpairDevice('dev3');
  assert.deepEqual(e.group(g.id).deviceIds, ['dev4']);
  e.unpairDevice('dev7');
  assert.ok(!net.switchConfigs.some((c) => c.deviceId === 'dev7'));
});

test('export and import reproduce the full state', () => {
  const { e, net } = setup();
  const s = e.createScene(net.id, { name: 'S', targets: [{ deviceId: 'dev3', state: { on: true, level: 20 } }] });
  e.createTimer(net.id, { sceneId: s.id });
  e.control({ deviceId: 'dev1' }, { on: true, level: 33 });
  const exported = JSON.parse(JSON.stringify(e.exportState()));
  const copy = Engine.fromExport(exported);
  assert.deepEqual(copy.state, e.state);
  assert.throws(() => copy.importState({ format: 'other' }), /Not a/);
  copy.advance(60);
  assert.notDeepEqual(copy.state.clock, e.state.clock); // independent copy
});

test('validation errors', () => {
  const { e, net } = setup();
  assert.throws(() => e.createScene(net.id, { name: '', targets: [] }), /name/);
  assert.throws(() => e.createScene(net.id, { name: 'x', targets: [] }), /no targets/);
  assert.throws(() => e.createTimer(net.id, { sceneId: 'nope' }), /Unknown scene/);
  assert.throws(() => e.setProfile('dev7', 'dimmer'), /luminaires/);
});
