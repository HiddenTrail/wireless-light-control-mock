// Specs: specs/timers.feature, specs/switches.feature, specs/presence-sensors.feature, specs/gallery.feature
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, st, lvl, scene } from './helpers.js';

// ---- timers ----
test('timer: switches a scene on and off at its times', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Office', { dev3: 70 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '09:00' }, off: { kind: 'time', time: '17:00' } });
  e.advanceTo('08:59');
  assert.equal(lvl(e, 'dev3'), 0);
  e.advanceTo('09:00');
  assert.equal(lvl(e, 'dev3'), 70);
  assert.equal(st(e, 'dev3').activeSource, 'timer');
  e.advanceTo('17:00');
  assert.equal(lvl(e, 'dev3'), 0);
});

test('timer: "after" switches off a set time after switch-on', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Short', { dev3: 70 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '09:00' }, off: { kind: 'after', minutes: 30 } });
  e.advanceTo('09:00');
  e.advance(29 * 60);
  assert.equal(lvl(e, 'dev3'), 70);
  e.advance(120);
  assert.equal(lvl(e, 'dev3'), 0);
});

test('timer: weekday selection, date timers and the enabled flag', () => {
  const { e, net } = setup(); // Monday 2026-12-07 08:00
  const s = scene(e, net, 'S', { dev3: 70 });
  const t = e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '12:00' }, days: [1] }); // Tuesdays
  e.advance(4 * 3600); // Monday 12:00
  assert.equal(lvl(e, 'dev3'), 0);
  e.advance(24 * 3600); // Tuesday 12:00
  assert.equal(lvl(e, 'dev3'), 70);
  e.deleteTimer(t.id);
  assert.equal(lvl(e, 'dev3'), 0); // its scene is deactivated with it

  const d = scene(e, net, 'Dated', { dev4: 50 });
  const dated = e.createTimer(net.id, { sceneIds: [d.id], on: { kind: 'time', time: '10:00' }, date: '2026-12-09' });
  assert.equal(dated.days, null);
  e.updateTimer(dated.id, { enabled: false });
  e.advance(24 * 3600); // Wednesday 12:00
  assert.equal(lvl(e, 'dev4'), 0);
  e.updateTimer(dated.id, { enabled: true });
  e.advance(24 * 3600 - 3 * 3600); // Thursday 09:00 (not the date)
  assert.equal(lvl(e, 'dev4'), 0);
  const e2 = setup();
  const d2 = scene(e2.e, e2.net, 'Dated', { dev4: 50 });
  e2.e.createTimer(e2.net.id, { sceneIds: [d2.id], on: { kind: 'time', time: '10:00' }, date: '2026-12-09' });
  e2.e.advance(2 * 86400 + 3600); // Wednesday 09:00 + ... = Wed 09:00
  assert.equal(lvl(e2.e, 'dev4'), 0);
  e2.e.advance(3600);
  assert.equal(lvl(e2.e, 'dev4'), 50);
  assert.equal(st(e2.e, 'dev4').activeLevel, 'dateTimer');
});

test('timer: sunrise/sunset with offset, and location is required', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Dusk', { dev3: 70 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'sunset', offset: -30 } }); // 19:00
  assert.throws(() => e.updateNetwork(net.id, { locationEnabled: false }), /location/);
  e.advanceTo('18:59');
  assert.equal(lvl(e, 'dev3'), 0);
  e.advance(120);
  assert.equal(lvl(e, 'dev3'), 70);
  const other = e.createNetwork({ name: 'N2', firmwareGrade: 'classic' });
  e.updateNetwork(other.id, { locationEnabled: false });
  assert.throws(() => e.createTimer(other.id, { sceneIds: [], on: { kind: 'sunrise' } }), /location/);
});

test('timer: fade time fades the scene in over the set time', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Fade', { dev3: 100 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '08:05' }, fadeTime: 100 });
  e.advance(300 + 50);
  assert.equal(lvl(e, 'dev3'), 50);
  e.advance(60);
  assert.equal(lvl(e, 'dev3'), 100);
});

test('timer: override presence lifts it above presence sensors', () => {
  const run = (override) => {
    const { e, net } = setup();
    const presence = scene(e, net, 'Occupied', { dev3: 40 });
    const t = scene(e, net, 'Timed', { dev3: 90 });
    e.setSensorConfig('dev9', { presenceScenes: [presence.id], lingerTime: 7200 });
    e.createTimer(net.id, { sceneIds: [t.id], on: { kind: 'time', time: '08:30' }, off: { kind: 'time', time: '09:30' }, overridePresence: override });
    e.detectMotion('dev9');
    assert.equal(lvl(e, 'dev3'), 40);
    e.advance(30 * 60);
    const during = lvl(e, 'dev3');
    e.advance(60 * 60);
    return { during, after: lvl(e, 'dev3'), level: st(e, 'dev3').activeLevel };
  };
  assert.deepEqual(run(true), { during: 90, after: 40, level: 'presence' });
  assert.equal(run(false).during, 40);
});

test('timer: removes manual control when it activates', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Reset', { dev3: 60 });
  e.control({ deviceId: 'dev3' }, { on: true, level: 20 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '08:10' }, removesManualControl: true });
  e.advance(300);
  assert.equal(lvl(e, 'dev3'), 20);
  e.advance(300);
  assert.equal(lvl(e, 'dev3'), 60);
});

test('timer validation', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'S', { dev3: 60 });
  const on = { kind: 'time', time: '09:00' };
  assert.throws(() => e.createTimer(net.id, { sceneIds: [s.id] }), /switch-on or switch-off/);
  assert.throws(() => e.createTimer(net.id, { sceneIds: [s.id], on, overridePresence: true }), /both switch-on and switch-off/);
  assert.throws(() => e.createTimer(net.id, { sceneIds: [s.id], off: { kind: 'after', minutes: 5 } }), /needs a switch-on/);
  assert.throws(() => e.createTimer(net.id, { sceneIds: ['nope'], on }), /Unknown scene/);
  assert.throws(() => e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '9am' } }), /Invalid time/);
});

// ---- switches ----
test('switch: control a luminaire with toggle, or only switch on without toggle', () => {
  const { e } = setup();
  e.setSwitchButton('dev7', 0, { action: 'luminaire', target: 'dev3' });
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 100);
  assert.equal(st(e, 'dev3').activeSource, 'switch');
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 0);
  e.setSwitchButton('dev7', 0, { useToggle: false });
  e.pressSwitch('dev7', 0);
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 100);
});

test('switch: control a group and all luminaires', () => {
  const { e, net } = setup();
  const g = e.createGroup(net.id, { name: 'Spots', deviceIds: ['dev3', 'dev4'] });
  e.setSwitchButton('dev7', 0, { action: 'group', target: g.id });
  e.setSwitchButton('dev7', 1, { action: 'allLuminaires' });
  e.pressSwitch('dev7', 0);
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4'), lvl(e, 'dev1')], [100, 100, 0]);
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3') + lvl(e, 'dev4'), 0);
  e.pressSwitch('dev7', 1); // none on: all luminaires switch on
  assert.equal(lvl(e, 'dev1'), 100);
  e.pressSwitch('dev7', 1); // some on: all switch off
  assert.equal(lvl(e, 'dev1') + lvl(e, 'dev3'), 0);
});

test('switch: holding dims 10%/s, alternating up and down; min dim level and disable dimming', () => {
  const { e } = setup();
  e.setSwitchButton('dev7', 0, { action: 'luminaire', target: 'dev3' });
  e.pressSwitch('dev7', 0);
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // up from 100: stays 100
  assert.equal(lvl(e, 'dev3'), 100);
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // down
  assert.equal(lvl(e, 'dev3'), 70);
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // up
  e.setSwitchButton('dev7', 0, { minDimLevel: 80 });
  e.pressSwitch('dev7', 0, { holdSeconds: 4 }); // down 40 to 60, held at the minimum 80
  assert.equal(lvl(e, 'dev3'), 80);
  e.setSwitchButton('dev7', 0, { disableDimming: true });
  e.pressSwitch('dev7', 0, { holdSeconds: 3 }); // behaves as a press: toggles off
  assert.equal(lvl(e, 'dev3'), 0);
});

test('switch: control scene toggles it; holding dims it relative to the scene', () => {
  const { e, net } = setup();
  const a = scene(e, net, 'A', { dev3: 100 });
  e.setSwitchButton('dev7', 0, { action: 'scene', target: a.id });
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 100);
  e.pressSwitch('dev7', 0, { holdSeconds: 3 });
  e.pressSwitch('dev7', 0, { holdSeconds: 3 });
  assert.equal(lvl(e, 'dev3'), 70);
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 0);
  assert.ok(!e.isActive(a.id));
});

test('switch: cycle scenes, optionally through off', () => {
  const { e, net } = setup();
  const a = scene(e, net, 'A', { dev3: 30 });
  const b = scene(e, net, 'B', { dev3: 70 });
  e.setSwitchButton('dev7', 0, { action: 'cycleScenes', target: [a.id, b.id] });
  const seen = [1, 2, 3, 4].map(() => (e.pressSwitch('dev7', 0), lvl(e, 'dev3')));
  assert.deepEqual(seen, [30, 70, 0, 30]);
  e.setSwitchButton('dev8', 0, { action: 'cycleScenes', target: [a.id, b.id], includeOff: false });
  const seen2 = [1, 2, 3].map(() => (e.pressSwitch('dev8', 0), lvl(e, 'dev3')));
  assert.deepEqual(seen2, [30, 70, 30]);
});

test('switch: resume automation and Xpress long press all off', () => {
  const { e, net } = setup();
  e.setCommand({ deviceId: 'dev3' }, { level: 'weekTimer', key: 'auto', patch: { on: true, level: 30 } });
  e.control({ deviceId: 'dev3' }, { on: true, level: 90 });
  e.setSwitchButton('dev7', 0, { action: 'resumeAutomation' });
  e.pressSwitch('dev7', 0);
  assert.equal(lvl(e, 'dev3'), 30);
  e.control({ deviceId: 'dev1' }, { on: true });
  e.pressSwitch('dev7', 2, { holdSeconds: 5 }); // Xpress: any button held 5 s
  assert.equal(lvl(e, 'dev1'), 0);
  e.control({ deviceId: 'dev1' }, { on: true });
  e.pressSwitch('dev8', 0, { holdSeconds: 5 }); // panel switch: no all-off
  assert.equal(lvl(e, 'dev1'), 100);
  assert.throws(() => e.setSwitchButton('dev7', 9, { action: 'none' }), /no button/);
  assert.throws(() => e.setSwitchButton('dev7', 0, { action: 'fly' }), /Invalid action/);
  assert.ok(net);
});

// ---- presence sensors ----
const presenceSetup = (cfg) => {
  const ctx = setup();
  const s = scene(ctx.e, ctx.net, 'Occupied', { dev3: 60 });
  ctx.s = s;
  ctx.e.setSensorConfig('dev9', { presenceScenes: [s.id], lingerTime: 60, ...cfg });
  return ctx;
};

test('presence mode: scene on motion, off after the linger time; motion restarts the timer', () => {
  const { e } = presenceSetup();
  e.detectMotion('dev9');
  assert.equal(lvl(e, 'dev3'), 60);
  assert.equal(st(e, 'dev3').activeLevel, 'presence');
  e.advance(50);
  e.detectMotion('dev9');
  e.advance(50);
  assert.equal(lvl(e, 'dev3'), 60);
  e.advance(20);
  assert.equal(lvl(e, 'dev3'), 0);
  assert.equal(e.device('dev9').state.phase, 'idle');
});

test('presence/absence mode: absence scene after linger, off after the absence timeout, motion returns', () => {
  const { e, net } = presenceSetup();
  const a = scene(e, net, 'Absent', { dev3: 20 });
  e.setSensorConfig('dev9', { mode: 'presenceAbsence', absenceScenes: [a.id], absenceTimeout: 120 });
  e.detectMotion('dev9');
  e.advance(61);
  assert.equal(lvl(e, 'dev3'), 20);
  assert.equal(e.device('dev9').state.phase, 'absent');
  e.detectMotion('dev9');
  assert.equal(lvl(e, 'dev3'), 60);
  e.advance(61);
  e.advance(121);
  assert.equal(lvl(e, 'dev3'), 0);
  assert.equal(e.device('dev9').state.phase, 'idle');
});

test('presence/absence mode without an absence timeout leaves the absence scene on', () => {
  const { e, net } = presenceSetup();
  const a = scene(e, net, 'Absent', { dev3: 20 });
  e.setSensorConfig('dev9', { mode: 'presenceAbsence', absenceScenes: [a.id], absenceTimeout: null });
  e.detectMotion('dev9');
  e.advance(3600);
  assert.equal(lvl(e, 'dev3'), 20);
});

test('absence mode removes manual control once presence has ended', () => {
  const { e } = presenceSetup({ mode: 'absence' });
  e.control({ deviceId: 'dev3' }, { on: true, level: 90 });
  e.detectMotion('dev9');
  assert.equal(lvl(e, 'dev3'), 90);
  e.advance(61);
  assert.equal(lvl(e, 'dev3'), 0);
});

test('presence "removes manual control" lets the sensor take over after absence', () => {
  const { e } = presenceSetup({ removesManual: true });
  e.control({ deviceId: 'dev3' }, { on: true, level: 90 });
  e.detectMotion('dev9');
  assert.equal(lvl(e, 'dev3'), 90); // manual still outranks the sensor
  e.advance(61);
  assert.equal(lvl(e, 'dev3'), 0);
});

test('presence fade time fades the luminaires out', () => {
  const { e } = presenceSetup({ fadeTime: 10 });
  e.detectMotion('dev9');
  e.advance(65); // linger ended at 60, 5 s into a 10 s fade
  assert.equal(lvl(e, 'dev3'), 30);
  e.advance(10);
  assert.equal(lvl(e, 'dev3'), 0);
});

test('presence sensor configuration limits', () => {
  const { e, net } = presenceSetup();
  const ids = [1, 2, 3].map((n) => scene(e, net, 'S' + n, { dev4: n * 10 }).id);
  assert.throws(() => e.setSensorConfig('dev9', { presenceScenes: ids }), /at most two/);
  assert.throws(() => e.setSensorConfig('dev9', { mode: 'sleepy' }), /Invalid sensor mode/);
  assert.throws(() => e.setSensorConfig('dev10', {}), /not a paired presence sensor/);
  e.setInRange('dev9', false);
  e.detectMotion('dev9');
  assert.equal(e.device('dev9').state.phase, 'idle');
});

// ---- gallery ----
test('gallery: controls toggle their luminaire; gestures on empty area control all of them', () => {
  const { e, net } = setup();
  const p = e.createGalleryPage(net.id, { name: 'Room' });
  e.addGalleryControl(p.id, { deviceId: 'dev3', x: 0.25, y: 0.5 });
  e.addGalleryControl(p.id, { deviceId: 'dev4', x: 2, y: -1 });
  assert.deepEqual([p.controls[1].x, p.controls[1].y], [1, 0]);
  assert.throws(() => e.addGalleryControl(p.id, { deviceId: 'dev7', x: 0, y: 0 }), /luminaire/);
  e.tapGalleryControl(p.id, 0);
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4')], [100, 0]);
  e.controlGalleryArea(p.id); // any on -> all off
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4')], [0, 0]);
  e.controlGalleryArea(p.id, { on: true, level: 40 });
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4')], [40, 40]);
  assert.equal(lvl(e, 'dev1'), 0);
  e.removeGalleryControl(p.id, 1);
  assert.equal(p.controls.length, 1);
});

test('gallery: scenes and groups with luminaires in the picture are listed under it', () => {
  const { e, net } = setup();
  const p = e.createGalleryPage(net.id, { name: 'Room' });
  e.addGalleryControl(p.id, { deviceId: 'dev3', x: 0.5, y: 0.5 });
  const inScene = scene(e, net, 'In', { dev3: 50, dev1: 50 });
  scene(e, net, 'Out', { dev1: 50 });
  const g = e.createGroup(net.id, { name: 'G', deviceIds: ['dev3'] });
  const rel = e.galleryRelated(p.id);
  assert.deepEqual(rel.scenes.map((s) => s.id), [inScene.id]);
  assert.deepEqual(rel.groups.map((x) => x.id), [g.id]);
  e.unpairDevice('dev3');
  assert.equal(p.controls.length, 0);
});
