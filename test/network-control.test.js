// Specs: specs/network-and-pairing.feature, specs/luminaires-and-groups.feature, specs/control-hierarchy.feature,
//        specs/simulator-clock-and-range.feature, specs/state-export-import.feature
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../web/engine/engine.js';
import { setup, st, lvl, scene } from './helpers.js';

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

test('an Evolution network rejects Classic-only devices; a Classic network accepts them', () => {
  const e = new Engine();
  const evo = e.createNetwork({ deviceIds: ['dev1'] });
  assert.throws(() => e.pairDevice(evo.id, 'dev6'), /Classic/);
  const classic = e.createNetwork({ name: 'C', firmwareGrade: 'classic', deviceIds: ['dev6'] });
  assert.equal(e.device('dev6').networkId, classic.id);
});

test('firmware type is fixed after creation and sharing modes are validated', () => {
  const { e, net } = setup();
  assert.throws(() => e.updateNetwork(net.id, { firmwareGrade: 'evolution' }), /firmware type/);
  e.updateNetwork(net.id, { sharing: { mode: 'password', password: 'x' } });
  assert.deepEqual(net.sharing, { mode: 'password', password: 'x' });
  assert.throws(() => e.updateNetwork(net.id, { sharing: { mode: 'public' } }), /sharing mode/);
});

test('an out-of-range device cannot be paired and ignores commands', () => {
  const e = new Engine();
  const net = e.createNetwork({ deviceIds: ['dev3'] });
  e.setInRange('dev1', false);
  assert.throws(() => e.pairDevice(net.id, 'dev1'), /out of range/);
  e.setInRange('dev3', false);
  const res = e.control({ deviceId: 'dev3' }, { on: true });
  assert.equal(res.unreachable, 1);
  assert.equal(st(e, 'dev3').on, false);
});

test('control normalises state by profile and a luminaire remembers its level', () => {
  const { e } = setup();
  e.control({ deviceId: 'dev1' }, { on: true, level: 150, cct: 9000 });
  assert.deepEqual([st(e, 'dev1').level, st(e, 'dev1').cct], [100, 6500]);
  e.control({ deviceId: 'dev6' }, { on: true, level: 30 });
  assert.equal(st(e, 'dev6').level, 100);
  e.control({ deviceId: 'dev3' }, { on: true, level: 40, cct: 3000 });
  assert.equal(st(e, 'dev3').cct, undefined);
  e.control({ deviceId: 'dev5' }, { on: true, rgb: { r: 255, g: 0, b: 0 } });
  assert.deepEqual(st(e, 'dev5').rgb, { r: 255, g: 0, b: 0 });
  e.control({ deviceId: 'dev3' }, { on: true, level: 40 });
  e.toggle({ deviceId: 'dev3' });
  assert.equal(st(e, 'dev3').on, false);
  e.toggle({ deviceId: 'dev3' });
  assert.equal(lvl(e, 'dev3'), 40);
});

test('a luminaire can be in only one group; groups are controlled as one', () => {
  const { e, net } = setup();
  const g = e.createGroup(net.id, { name: 'Spots', deviceIds: ['dev3', 'dev4', 'dev7'] });
  assert.deepEqual(g.deviceIds, ['dev3', 'dev4']);
  assert.throws(() => e.createGroup(net.id, { name: 'Other', deviceIds: ['dev3'] }), /already in another group/);
  e.control({ groupId: g.id }, { on: true, level: 60 });
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4')], [60, 60]);
  e.toggle({ groupId: g.id });
  assert.ok(!st(e, 'dev3').on && !st(e, 'dev4').on);
  e.toggle({ deviceId: 'dev3' });
  e.toggle({ groupId: g.id });
  assert.ok(!st(e, 'dev3').on);
  e.deleteGroup(g.id);
  assert.equal(net.groups.length, 0);
});

test('unpairing removes a device from groups, configs and scenes', () => {
  const { e, net } = setup();
  const g = e.createGroup(net.id, { name: 'G', deviceIds: ['dev3', 'dev4'] });
  const s = scene(e, net, 'S', { dev3: 50, dev4: 50 });
  e.recallScene(s.id);
  e.unpairDevice('dev3');
  assert.deepEqual(e.group(g.id).deviceIds, ['dev4']);
  assert.deepEqual(net.scenes[0].targets.map((t) => t.deviceId), ['dev4']);
  e.unpairDevice('dev7');
  assert.ok(!net.switchConfigs.some((c) => c.deviceId === 'dev7'));
});

// ---- control hierarchy ----
test('hierarchy: manual outranks a timer and expiry falls through to the timer', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Warm', { dev3: 30 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '08:05' } });
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  e.advance(300);
  assert.equal(lvl(e, 'dev3'), 80);
  assert.equal(st(e, 'dev3').activeSource, 'manual');
  e.advance(7200); // manual timeout (2 h) ends at 10:00
  assert.equal(lvl(e, 'dev3'), 30);
  assert.equal(st(e, 'dev3').activeSource, 'timer');
  assert.equal(st(e, 'dev3').activeLevel, 'weekTimer');
});

test('hierarchy: with nothing underneath, expired manual control turns the luminaire off', () => {
  const { e } = setup();
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  e.advance(7199);
  assert.equal(lvl(e, 'dev3'), 80);
  e.advance(2);
  assert.equal(st(e, 'dev3').on, false);
  assert.equal(st(e, 'dev3').activeSource, null);
});

test('hierarchy: "timeout if automation waiting" keeps manual control until something waits', () => {
  const { e, net } = setup();
  e.updateNetwork(net.id, { manualBehaviour: 'ifWaiting' });
  const s = scene(e, net, 'S', { dev3: 30 });
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  e.advance(3 * 3600); // 11:00, long past the timeout, nothing waiting
  assert.equal(lvl(e, 'dev3'), 80);
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '11:30' } });
  e.advance(1800);
  assert.equal(lvl(e, 'dev3'), 30);
});

test("hierarchy: \"don't timeout\" keeps manual control indefinitely", () => {
  const { e, net } = setup();
  e.updateNetwork(net.id, { manualBehaviour: 'never' });
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  e.advance(48 * 3600);
  assert.equal(lvl(e, 'dev3'), 80);
});

test('hierarchy: resume automation drops manual control for the network or one group', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'Base', { dev3: 30, dev4: 30 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '08:01' } });
  const g = e.createGroup(net.id, { name: 'G', deviceIds: ['dev3'] });
  e.advance(120);
  e.control({ deviceId: 'dev3' }, { on: true, level: 90 });
  e.control({ deviceId: 'dev4' }, { on: true, level: 90 });
  e.resumeAutomation(net.id, g.id);
  assert.deepEqual([lvl(e, 'dev3'), lvl(e, 'dev4')], [30, 90]);
  e.resumeAutomation(net.id);
  assert.equal(lvl(e, 'dev4'), 30);
});

test('hierarchy: all ten levels rank in the documented order', () => {
  const { e } = setup();
  const ref = { deviceId: 'dev3' };
  const order = ['lowest', 'weekTimer', 'dateTimer', 'presence', 'weekTimerOverride', 'dateTimerOverride', 'higherThanAutomation', 'manual', 'higherThanManual', 'emergency'];
  order.forEach((level, i) => {
    e.setCommand(ref, { level, key: level, patch: { on: true, level: i + 1 } });
    assert.equal(lvl(e, 'dev3'), i + 1, `${level} should take over`);
  });
  e.setCommand(ref, { level: 'lowest', key: 'late', patch: { on: true, level: 99 } });
  assert.equal(lvl(e, 'dev3'), 10);
  e.clearCommand(ref, 'emergency');
  assert.equal(lvl(e, 'dev3'), 9);
  assert.throws(() => e.setCommand(ref, { level: 'bogus', patch: {} }), /Unknown hierarchy level/);
});

test('hierarchy: equal level, latest wins; presence level, brightest wins', () => {
  const { e } = setup();
  const ref = { deviceId: 'dev3' };
  e.setCommand(ref, { level: 'weekTimer', key: 'a', patch: { on: true, level: 20 } });
  e.setCommand(ref, { level: 'weekTimer', key: 'b', patch: { on: true, level: 60 } });
  e.setCommand(ref, { level: 'weekTimer', key: 'c', patch: { on: true, level: 40 } });
  assert.equal(lvl(e, 'dev3'), 40);
  e.setCommand(ref, { level: 'presence', key: 'p1', patch: { on: true, level: 70 } });
  e.setCommand(ref, { level: 'presence', key: 'p2', patch: { on: true, level: 30 } });
  assert.equal(lvl(e, 'dev3'), 70);
});

test('a higher-priority command with a lower level still wins; manual control reports blocked', () => {
  const { e } = setup();
  e.setCommand({ deviceId: 'dev3' }, { level: 'higherThanManual', key: 'bms', patch: { on: true, level: 10 } });
  const res = e.control({ deviceId: 'dev3' }, { on: true, level: 90 });
  assert.equal(res.blocked, 1);
  assert.equal(lvl(e, 'dev3'), 10);
  e.clearCommand({ deviceId: 'dev3' }, 'bms');
  assert.equal(lvl(e, 'dev3'), 90);
});

test('manual fade-out applies when manual control expires', () => {
  const { e, net } = setup();
  e.updateNetwork(net.id, { manualFadeOut: 10, manualTimeout: 60 });
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  e.advance(65); // expired at 60, 5 s into a 10 s fade
  assert.equal(lvl(e, 'dev3'), 40);
  e.advance(10);
  assert.equal(st(e, 'dev3').on, false);
});

test('export and import reproduce the full state; old versions are rejected', () => {
  const { e, net } = setup();
  const s = scene(e, net, 'S', { dev3: 20 });
  e.createTimer(net.id, { sceneIds: [s.id], on: { kind: 'time', time: '09:00' } });
  e.control({ deviceId: 'dev1' }, { on: true, level: 33 });
  e.recallScene(s.id);
  const exported = JSON.parse(JSON.stringify(e.exportState()));
  const copy = Engine.fromExport(exported);
  assert.deepEqual(copy.state, e.state);
  assert.throws(() => copy.importState({ format: 'other' }), /Not a/);
  assert.throws(() => copy.importState({ ...exported, version: 1 }), /Unsupported export version 1/);
  assert.throws(() => copy.importState({ ...exported, state: { devices: [] } }), /missing required state/);
  copy.advance(60);
  assert.notDeepEqual(copy.state.clock, e.state.clock);
});

test('the clock advances to the next HH:MM, a full day when it is exactly now', () => {
  const { e } = setup();
  e.advanceTo('18:00');
  assert.equal(e.state.clock.t, 18 * 3600);
  e.advanceTo('18:00');
  assert.equal(e.state.clock.t, 18 * 3600 + 86400);
  assert.throws(() => e.advanceTo('25:99x'), /Invalid time/);
});
