// Simulator panel: live device visualisation plus controls for events that happen outside the app.
import { esc, opts } from './helpers.js';
import { lightCss } from '../engine/color.js';
import { formatClock } from '../engine/time.js';
import { typeLabel } from './phone.js';

export const SPEEDS = [[1, '1x'], [60, '60x'], [600, '600x'], [3600, '3600x']];

function deviceRow(app, d) {
  const { engine } = app;
  const net = d.networkId ? engine.network(d.networkId).name : 'unpaired';
  const range = `<label class="small"><input type="checkbox" data-change="range" data-id="${d.id}"${d.inRange ? ' checked' : ''} data-testid="range-${d.id}"> in range</label>`;
  let main = '';
  if (d.type === 'luminaire') {
    const s = d.state;
    const detail = s.on ? `${s.level}%${d.profile === 'tw' ? ' · ' + s.cct + 'K' : ''}` : 'off';
    main = `<span class="swatch big" style="background:${lightCss(d.profile, s)}" data-testid="viz-${d.id}" data-on="${s.on}" data-level="${s.on ? s.level : 0}"></span>
      <span class="meta"><b>${esc(d.name)}</b><small data-testid="viz-text-${d.id}">${detail}${d.paired && s.activeSource ? ' · ' + s.activeSource : ''}</small></span>`;
  } else if (d.type === 'switch') {
    main = `<span class="meta"><b>${esc(d.name)}</b><small>${d.buttonCount} buttons</small></span>
      <span class="btns">${Array.from({ length: d.buttonCount }, (_, i) => `<button class="small" data-action="press" data-id="${d.id}" data-btn="${i}" data-testid="press-${d.id}-${i}">${i + 1}</button><button class="small" data-action="press" data-id="${d.id}" data-btn="${i}" data-hold="3" data-testid="hold-${d.id}-${i}" title="Hold 3 s">${i + 1}&#8987;</button><button class="small" data-action="press" data-id="${d.id}" data-btn="${i}" data-hold="5" data-testid="hold5-${d.id}-${i}" title="Hold 5 s">${i + 1}&#8987;&#8987;</button>`).join('')}</span>`;
  } else if (d.profile === 'presence') {
    main = `<span class="meta"><b>${esc(d.name)}</b><small data-testid="occupied-${d.id}">${d.state.phase}</small></span>
      <button class="small" data-action="motion" data-id="${d.id}" data-testid="motion-${d.id}">Detect motion</button>`;
  } else {
    main = `<span class="meta"><b>${esc(d.name)}</b><small>daylight sensor</small></span>
      <label class="small">lux <input type="number" min="0" value="${d.state.lux}" data-change="lux" data-id="${d.id}" data-testid="lux-${d.id}"></label>`;
  }
  const paired = d.paired ? '' : '<span class="badge">unpaired</span>';
  return `<div class="dev${d.paired ? '' : ' dim'}" data-testid="sim-${d.id}"><div class="rowline">${main}</div>
    <div class="rowline"><small class="muted">${esc(typeLabel(d))} · ${esc(net)}</small>${paired}${range}</div></div>`;
}

export function renderSim(app) {
  const { engine, ui } = app;
  const s = engine.state;
  return `
    <section class="panel" data-testid="clock-panel"><h3>Clock</h3>
      <div class="clock" data-testid="clock-display">${formatClock(s.clock.t)}</div>
      <div class="btns"><button data-action="runToggle" data-testid="run-toggle">${ui.running ? 'Pause' : 'Run'}</button>
        <select data-change="speed" data-testid="speed">${opts(SPEEDS, ui.speed)}</select></div>
      <div class="btns"><button class="small" data-action="adv" data-sec="10" data-testid="adv-10s">+10 s</button>
        <button class="small" data-action="adv" data-sec="60" data-testid="adv-1m">+1 min</button>
        <button class="small" data-action="adv" data-sec="3600" data-testid="adv-1h">+1 h</button></div>
      <div class="btns"><input type="time" id="advTo" value="${ui.advTo}" data-testid="adv-to-time"><button class="small" data-action="advTo" data-testid="adv-to">Advance to</button></div>
    </section>
    <section class="panel" data-testid="devices-panel"><h3>Devices</h3>${s.devices.map((d) => deviceRow(app, d)).join('')}</section>
    <section class="panel"><h3>State</h3>
      <div class="btns"><button class="small" data-action="export" data-testid="export">Export JSON</button>
        <label class="small file">Import JSON <input type="file" accept="application/json" data-change="import" data-testid="import"></label>
        <button class="small danger" data-action="reset" data-testid="reset">Reset</button></div>
    </section>`;
}
