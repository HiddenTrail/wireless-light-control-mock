import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../web/engine/engine.js';
import { FIXTURES, fixtureView } from '../web/adapter-model.js';

const ids = ['dev1', 'dev2', 'dev3', 'dev4', 'dev5', 'dev11', 'dev12'];
const view = (e, fixtureId) => {
  const f = FIXTURES.find((x) => x.id === fixtureId);
  return fixtureView(f, e.device(f.deviceId));
};
function setup() {
  const e = new Engine();
  e.createNetwork({ deviceIds: ids });
  return e;
}

test('every fixture is wired to a distinct seed luminaire', () => {
  const e = new Engine();
  assert.equal(FIXTURES.length, 7);
  assert.equal(new Set(FIXTURES.map((f) => f.deviceId)).size, 7);
  for (const f of FIXTURES) assert.equal(e.device(f.deviceId).type, 'luminaire');
});

test('on lights the fixture at the luminaire level; off leaves it dark', () => {
  const e = setup();
  e.control({ deviceId: 'dev3' }, { on: true, level: 80 });
  assert.deepEqual([view(e, 'spot-1').status, view(e, 'spot-1').level], ['on', 80]);
  e.control({ deviceId: 'dev3' }, { on: false });
  assert.deepEqual(view(e, 'spot-1'), { status: 'off', level: 0, rgb: [0, 0, 0] });
});

test('fixture colour follows the profile', () => {
  const e = setup();
  e.control({ deviceId: 'dev5' }, { on: true, level: 100, rgb: { r: 0, g: 0, b: 255 } });
  assert.deepEqual(view(e, 'strip-1').rgb, [0, 0, 255]);
  e.control({ deviceId: 'dev1' }, { on: true, level: 100, cct: 2700 });
  const [r, , b] = view(e, 'ceiling-1').rgb;
  assert.ok(r > b);
});

test('unpaired and out-of-range luminaires are not lit', () => {
  const e = new Engine();
  assert.equal(view(e, 'wall').status, 'unpaired');
  const n = setup();
  n.control({ deviceId: 'dev11' }, { on: true, level: 100 });
  n.setInRange('dev11', false);
  assert.equal(view(n, 'strip-2').status, 'unreachable');
  assert.equal(view(n, 'strip-2').level, 0);
});
