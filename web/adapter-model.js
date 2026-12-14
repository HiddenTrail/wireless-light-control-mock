import { lightRgb } from './engine/color.js';
import { bug } from './bugs.js';

// The fixtures of the adapter room and the luminaire each one is wired to.
export const FIXTURES = [
  { id: 'ceiling-1', kind: 'ceiling', label: 'Ceiling A', deviceId: 'dev1' },
  { id: 'ceiling-2', kind: 'ceiling', label: 'Ceiling B', deviceId: 'dev2' },
  { id: 'spot-1', kind: 'spot', label: 'Spot 1', deviceId: 'dev3' },
  { id: 'spot-2', kind: 'spot', label: 'Spot 2', deviceId: 'dev4' },
  { id: 'strip-1', kind: 'strip', label: 'LED strip 1', deviceId: 'dev5' },
  { id: 'strip-2', kind: 'strip', label: 'LED strip 2', deviceId: 'dev11' },
  { id: 'wall', kind: 'wall', label: 'Wall light', deviceId: 'dev12' },
];

// What the adapter shows for one fixture. status: unpaired | unreachable | off | on.
export function fixtureView(fixture, device) {
  if (!device || !device.paired) return { status: 'unpaired', level: 0, rgb: [0, 0, 0] };
  if (!device.inRange && !bug('bug6')) return { status: 'unreachable', level: 0, rgb: [0, 0, 0] };
  const s = device.state;
  if (!s.on) return { status: 'off', level: 0, rgb: [0, 0, 0] };
  return { status: 'on', level: s.level, rgb: lightRgb(bug('bug7') ? 'dimmer' : device.profile, { ...s, level: 100 }) };
}
