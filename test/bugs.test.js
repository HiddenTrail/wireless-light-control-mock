import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../web/engine/engine.js';
import { FIXTURES, fixtureView } from '../web/adapter-model.js';

function withBugs(ids, fn) {
  globalThis.location = { search: ids ? `?bugs=${ids}` : '' };
  try {
    fn();
  } finally {
    delete globalThis.location;
  }
}

function setup() {
  const e = new Engine();
  e.createNetwork({ deviceIds: ['dev3', 'dev4', 'dev5', 'dev7'] });
  e.setSwitchButton('dev7', 0, { action: 'luminaire', target: 'dev3' });
  e.setSwitchButton('dev7', 1, { action: 'allLuminaires' });
  return e;
}
const on = (e, id) => e.device(id).state.on;

test('with no flag the switch behaves normally', () => {
  withBugs('', () => {
    const e = setup();
    e.pressSwitch('dev7', 0);
    e.pressSwitch('dev7', 0);
    assert.equal(on(e, 'dev3'), false);
    e.pressSwitch('dev7', 1);
    assert.deepEqual(['dev3', 'dev4', 'dev5'].map((id) => on(e, id)), [true, true, true]);
  });
});

test('bug1: a second press does not turn the luminaire off', () => {
  withBugs('bug1', () => {
    const e = setup();
    e.pressSwitch('dev7', 0);
    e.pressSwitch('dev7', 0);
    assert.equal(on(e, 'dev3'), true);
  });
});

test('bug2: holds do not alternate direction', () => {
  withBugs('bug2', () => {
    const e = setup();
    e.control({ deviceId: 'dev3' }, { on: true, level: 50 });
    e.pressSwitch('dev7', 0, { holdSeconds: 3 });
    e.pressSwitch('dev7', 0, { holdSeconds: 3 });
    assert.equal(e.device('dev3').state.level, 100);
  });
});

test('bug3: a 5 s hold leaves the last luminaire on', () => {
  withBugs('bug3', () => {
    const e = setup();
    e.pressSwitch('dev7', 1);
    e.pressSwitch('dev7', 0, { holdSeconds: 5 });
    assert.deepEqual(['dev3', 'dev4', 'dev5'].map((id) => on(e, id)), [false, false, true]);
  });
});

test('bug4: the all-luminaires button skips RGB luminaires', () => {
  withBugs('bug4', () => {
    const e = setup();
    e.pressSwitch('dev7', 1);
    assert.deepEqual(['dev3', 'dev4', 'dev5'].map((id) => on(e, id)), [true, true, false]);
  });
});

test('bug5: an out-of-range switch still works', () => {
  withBugs('bug5', () => {
    const e = setup();
    e.setInRange('dev7', false);
    e.pressSwitch('dev7', 0);
    assert.equal(on(e, 'dev3'), true);
  });
});

test('bug6, bug7: adapter shows an out-of-range light as lit; colour temperature ignored', () => {
  const e = new Engine();
  e.createNetwork({ deviceIds: ['dev1', 'dev2'] });
  e.control({ deviceId: 'dev1' }, { on: true, level: 100, cct: 2700 });
  e.control({ deviceId: 'dev2' }, { on: true, level: 100, cct: 6500 });
  const view = (id) => fixtureView(FIXTURES.find((f) => f.deviceId === id), e.device(id));
  withBugs('', () => assert.notDeepEqual(view('dev1').rgb, view('dev2').rgb));
  withBugs('bug7', () => assert.deepEqual(view('dev1').rgb, view('dev2').rgb));
  e.setInRange('dev1', false);
  withBugs('', () => assert.equal(view('dev1').status, 'unreachable'));
  withBugs('bug6', () => assert.equal(view('dev1').status, 'on'));
});
