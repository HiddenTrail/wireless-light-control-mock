// Phone-style app UI: render functions only (event handling lives in phone-actions.js).
import { esc, opts, hex } from './helpers.js';
import { PROFILES, refKey, parseRefKey, CCT_MIN, CCT_MAX } from '../engine/state.js';
import { lightCss } from '../engine/color.js';
import { DAY_NAMES, formatClock } from '../engine/time.js';

export const TABS = [['lum', 'Luminaires'], ['gallery', 'Gallery'], ['scenes', 'Scenes'], ['timers', 'Timers'], ['more', 'More']];

export function currentNet(app) {
  const nets = app.engine.state.networks;
  const net = nets.find((n) => n.id === app.ui.netId) || nets[0] || null;
  app.ui.netId = net ? net.id : null;
  return net;
}

const PROFILE_LABELS = { xpress: 'Xpress switch', panel: 'Push-button panel' };
export const typeLabel = (d) =>
  d.type === 'luminaire' ? PROFILES[d.profile] : d.type === 'switch' ? `${PROFILE_LABELS[d.profile] || 'Switch'}, ${d.buttonCount} buttons` : `${d.profile === 'presence' ? 'Presence' : 'Daylight'} sensor`;

const lumsOf = (app, net) => app.engine.lumsOf(net.id);
const refOptions = (app, net) => [
  ...net.groups.map((g) => [refKey({ groupId: g.id }), `Group: ${g.name}`]),
  ...lumsOf(app, net).map((d) => [refKey({ deviceId: d.id }), d.name]),
];
const basicScenes = (net) => net.scenes.filter((s) => s.type === 'basic');
const chk = (name, label, on, extra = '') => `<label class="small"><input type="checkbox" name="${name}"${on ? ' checked' : ''} ${extra}> ${label}</label>`;

// ---- luminaire / group cards (also re-rendered in place while dragging) ----
export function cardInner(engine, key) {
  const ref = parseRefKey(key);
  const ds = engine.targets(ref);
  const lit = ds.filter((d) => d.state.on);
  const first = lit[0] || ds[0];
  const lvl = lit.length ? Math.round(lit.reduce((a, d) => a + d.state.level, 0) / lit.length) : 0;
  const color = first ? lightCss(first.profile, lit.length ? first.state : { on: false }) : lightCss('dimmer', { on: false });
  let name;
  let sub;
  if (ref.deviceId) {
    const d = engine.device(ref.deviceId);
    name = d.name;
    sub = [PROFILES[d.profile], d.state.on ? `${lvl}%` : 'off'];
    if (d.state.on && d.profile === 'tw') sub.push(`${d.state.cct}K`);
    if (d.state.activeSource) sub.push(d.state.activeSource);
    if (!d.inRange) sub.push('out of range');
  } else {
    name = engine.group(ref.groupId).name;
    sub = [`${ds.length} luminaires`, `${lit.length} on`];
  }
  return `<span class="swatch" style="background:${color}"></span><span class="meta"><b>${esc(name)}</b><small>${esc(sub.join(' · '))}</small></span><span class="lvl"><i style="width:${lvl}%"></i></span>`;
}

const gestureCard = (engine, key, testid, out = false) =>
  `<div class="card lum${out ? ' out' : ''}" data-gesture data-ref="${key}" data-testid="${testid}">${cardInner(engine, key)}</div>`;

function lumTab(app, net) {
  const { engine } = app;
  const lums = lumsOf(app, net);
  const grouped = new Set(net.groups.flatMap((g) => g.deviceIds));
  return `
    <h2>Groups <span><button class="small" data-action="resume" data-testid="resume-automation" title="Resume automation">@ Resume</button>
      <button class="small" data-action="newGroup" data-testid="new-group">+ Group</button></span></h2>
    ${net.groups.map((g) => gestureCard(engine, 'g:' + g.id, 'group-' + g.id)).join('') || '<p class="muted">No groups yet.</p>'}
    <h2>Luminaires</h2>
    ${lums.map((d) => gestureCard(engine, 'd:' + d.id, 'lum-' + d.id, !d.inRange)).join('') || '<p class="muted">No luminaires in this network. Add some under More.</p>'}
    <p class="hint">Tap: on/off. Swipe left/right: dim. Swipe up/down: colour temperature (tunable white). Long-press: details. ${grouped.size ? 'Long-press a group to edit it.' : ''}</p>`;
}

function detailSheet(app, key) {
  const { engine } = app;
  const ref = parseRefKey(key);
  const ds = engine.targets(ref);
  const first = ds[0];
  const title = ref.deviceId ? engine.device(ref.deviceId).name : engine.group(ref.groupId).name;
  const dim = ds.some((d) => d.profile !== 'onoff');
  const tw = ds.find((d) => d.profile === 'tw');
  const rgb = ds.find((d) => d.profile === 'rgb');
  let info = '';
  if (ref.deviceId && first) {
    const s = first.state;
    const stack = first.stack.map((e) => `${e.level} (${e.origin})`).join(', ') || 'empty';
    info = `<p class="muted" data-testid="detail-info">Controlled by: ${s.activeSource ? `${s.activeSource} at ${s.activeLevel}` : 'nothing'}<br>Command stack: ${esc(stack)}</p>`;
  }
  const body = `
    <button class="primary" data-action="toggleRef" data-ref="${key}" data-testid="detail-toggle">Toggle on/off</button>
    ${dim ? `<label class="field">Brightness <span data-out="detail-level">${first.state.level}%</span>
      <input type="range" min="0" max="100" value="${first.state.on ? first.state.level : 0}" data-input="detail-level" data-ref="${key}" data-testid="detail-level"></label>` : ''}
    ${tw ? `<label class="field">Colour temperature <span data-out="detail-cct">${tw.state.cct}K</span>
      <input type="range" min="${CCT_MIN}" max="${CCT_MAX}" step="100" value="${tw.state.cct}" data-input="detail-cct" data-ref="${key}" data-testid="detail-cct"></label>` : ''}
    ${rgb ? `<label class="field">Colour <input type="color" value="${hex(rgb.state.rgb)}" data-input="detail-color" data-ref="${key}" data-testid="detail-color"></label>` : ''}
    ${info}
    ${ref.groupId ? `<button data-action="editGroup" data-id="${ref.groupId}" data-testid="edit-group">Edit group</button>` : ''}`;
  return sheet(title, body);
}

function groupSheet(app, net, draft) {
  const lums = lumsOf(app, net);
  const elsewhere = new Set(net.groups.filter((g) => g.id !== draft.id).flatMap((g) => g.deviceIds));
  return sheet(draft.id ? 'Edit group' : 'New group', `
    <label class="field">Name <input type="text" name="name" value="${esc(draft.name)}" data-testid="group-name"></label>
    <p class="hint">A luminaire can be in only one group.</p>
    <div class="list">${lums.map((d) => `<label class="row"><input type="checkbox" name="member" value="${d.id}"${draft.deviceIds.includes(d.id) ? ' checked' : ''}${elsewhere.has(d.id) ? ' disabled' : ''}><span>${esc(d.name)}</span><small>${elsewhere.has(d.id) ? 'in another group' : PROFILES[d.profile]}</small></label>`).join('')}</div>
    <div class="btns"><button class="primary" data-action="saveGroup" data-testid="save-group">Save</button>
    ${draft.id ? '<button class="danger" data-action="deleteGroup" data-testid="delete-group">Delete</button>' : ''}</div>`);
}

// ---- gallery ----
function galleryTab(app, net) {
  const { engine, ui } = app;
  const page = net.galleryPages.find((p) => p.id === ui.galleryPage) || net.galleryPages[0];
  ui.galleryPage = page ? page.id : null;
  const head = `<div class="btns"><select data-change="galSelect" data-testid="gallery-select">${opts(net.galleryPages.map((p) => [p.id, p.name]), page?.id)}</select>
    <button class="small" data-action="galNew" data-testid="gallery-new">+ Page</button></div>`;
  if (!page) return head + '<p class="muted">No gallery pages. A page is a picture with luminaire controls placed on it.</p>';
  const markers = page.controls.map((c, i) => {
    const d = engine.device(c.deviceId);
    return `<button class="gctl" style="left:${c.x * 100}%;top:${c.y * 100}%;background:${lightCss(d.profile, d.state)}" data-action="galTap" data-index="${i}" data-testid="gallery-control-${i}" title="${esc(d.name)}">${esc(d.name.slice(0, 2))}</button>`;
  }).join('');
  const edit = ui.galleryEdit;
  const rel = engine.galleryRelated(page.id);
  const free = lumsOf(app, net).filter((d) => !page.controls.some((c) => c.deviceId === d.id));
  return `${head}
    <div class="gallery${page.image ? '' : ' placeholder'}${edit ? ' editing' : ''}" data-action="${edit ? 'galPlace' : 'galArea'}" data-testid="gallery-image" ${page.image ? `style="background-image:url('${esc(page.image)}')"` : ''}>${markers}</div>
    <p class="hint">${edit ? 'Click the picture to place the selected luminaire.' : 'Tap a control for one luminaire; tap an empty area to control every luminaire in the picture.'}</p>
    ${rel.groups.map((g) => `<div class="card lum" data-gesture data-ref="g:${g.id}">${cardInner(engine, 'g:' + g.id)}</div>`).join('')}
    <div class="btns">${rel.scenes.map((s) => `<button class="small${engine.isActive(s.id) ? ' primary' : ''}" data-action="toggleScene" data-id="${s.id}" data-testid="gallery-scene-${s.id}">${esc(s.name)}</button>`).join('')}</div>
    <div class="btns"><label class="small"><input type="checkbox" data-change="galEdit"${edit ? ' checked' : ''} data-testid="gallery-edit"> Edit</label>
      <button class="small danger" data-action="galDelete">Delete page</button></div>
    ${edit ? `<label class="field">Luminaire to place <select id="galTarget" data-testid="gallery-target">${opts(free.map((d) => [d.id, d.name]), '')}</select></label>
      <label class="field">Picture <input type="file" accept="image/*" data-change="galUpload"></label>
      <div class="list">${page.controls.map((c, i) => `<div class="row"><span>${esc(engine.device(c.deviceId).name)}</span><small>${Math.round(c.x * 100)}%, ${Math.round(c.y * 100)}%</small><button class="small" data-action="galRemove" data-index="${i}">Remove</button></div>`).join('')}</div>` : ''}`;
}

// ---- scenes ----
const TYPE_LABEL = { basic: 'basic', animation: 'animation', timeBased: 'time-based' };
function scenesTab(app, net) {
  const { engine } = app;
  return `<h2>Scenes <button class="small" data-action="newScene" data-testid="new-scene">+ Scene</button></h2>
    ${net.scenes.map((s) => {
      const active = engine.isActive(s.id);
      const tags = [TYPE_LABEL[s.type], s.circadian && 'circadian', s.daylight && `daylight ${s.daylight.mode}`].filter(Boolean);
      return `<div class="card col" data-testid="scene-${s.id}"><div class="rowline"><b>${esc(s.name)}</b><span>${tags.map((t) => `<span class="badge">${t}</span>`).join(' ')}${active ? ' <span class="badge on">active</span>' : ''}</span></div>
        <div class="btns"><button class="small primary" data-action="toggleScene" data-id="${s.id}" data-testid="play-${s.id}">${active ? 'Deactivate' : 'Activate'}</button>
        <button class="small" data-action="editScene" data-id="${s.id}">Edit</button>
        <button class="small danger" data-action="deleteScene" data-id="${s.id}">Delete</button></div></div>`;
    }).join('') || '<p class="muted">No scenes. Set the lights the way you want, then create a basic scene to capture them.</p>'}`;
}

function sceneSheet(app, net, d) {
  const { engine } = app;
  const name = (id) => engine.state.devices.find((x) => x.id === id)?.name ?? '?';
  const targetList = (targets) => targets.map((t) => `${name(t.deviceId)}: ${t.state.on ? t.state.level + '%' : 'off'}`).join(', ');
  const sceneOpts = basicScenes(net).filter((s) => s.id !== d.id).map((s) => [s.id, s.name]);
  const daylightSensors = engine.devicesOf(net.id).filter((x) => x.type === 'sensor' && x.profile === 'daylight');
  let body = '';
  if (d.type === 'basic') {
    const dl = d.daylight;
    body = `<p class="muted">${d.targets.length ? esc(targetList(d.targets)) : 'Nothing captured yet.'}</p>
      <button data-action="sceneCapture" data-testid="scene-capture">Capture current state of all luminaires</button>
      <label class="field">Circadian profile <select name="circadian" data-testid="scene-circadian">${opts([['', 'None'], ...net.circadianProfiles.map((p) => [p.id, p.name])], d.circadian)}</select></label>
      <label class="field">Daylight control <select name="dl-mode" data-change="sceneSync" data-testid="scene-daylight">${opts([['', 'None'], ['basic', 'Basic (on/off)'], ['open', 'Open loop'], ['closed', 'Closed loop']], dl?.mode || '')}</select></label>
      ${dl ? `<div class="btns">${daylightSensors.map((x) => chk(`dl-sensor-${x.id}`, esc(x.name), dl.sensorIds.includes(x.id))).join('') || '<small class="muted">No daylight sensors paired</small>'}</div>
        ${dl.mode === 'basic' ? `<label class="field">Switch on below (lux) <input type="number" name="dl-onBelow" value="${dl.onBelow}"></label><label class="field">Switch off above (lux) <input type="number" name="dl-offAbove" value="${dl.offAbove}"></label>` : ''}
        ${dl.mode === 'closed' ? `<label class="field">Target (lux) <input type="number" name="dl-target" value="${dl.target}"></label>` : ''}
        <label class="field">Minimum level (% of scene) <input type="number" min="0" max="100" name="dl-min" value="${dl.minLevel}"></label>` : ''}`;
  } else if (d.type === 'animation') {
    body = `<label class="field">When finished <select name="end" data-testid="anim-end">${opts([['off', 'Fade off'], ['stay', 'Stay on last step'], ['repeat', 'Repeat']], d.end)}</select></label>
      ${d.steps.map((s, i) => `<div class="card col"><div class="rowline"><b>${s.kind === 'wait' ? 'Wait' : 'Scene'}</b><button class="small danger" data-action="sceneRemoveItem" data-kind="steps" data-index="${i}">Remove</button></div>
        ${s.kind === 'wait' ? `<label class="small">Seconds <input type="number" min="0" name="step-wait-${i}" value="${s.seconds}" data-testid="step-wait-${i}"></label>`
          : `<select name="step-scene-${i}" data-testid="step-scene-${i}">${opts(sceneOpts, s.sceneId)}</select>
        <div class="btns"><label class="small">Fade s <input type="number" min="0" name="step-fade-${i}" value="${s.fade}" data-testid="step-fade-${i}"></label>
        <label class="small">Dim % <input type="number" min="0" max="100" name="step-dim-${i}" value="${s.dim}" data-testid="step-dim-${i}"></label></div>`}</div>`).join('')}
      <div class="btns"><button data-action="sceneAddStep" data-testid="anim-add-scene">Add scene step</button><button data-action="sceneAddWait" data-testid="anim-add-wait">Add wait</button></div>`;
  } else {
    body = `<p class="muted">Needs at least two conditions. Each applies from its start until the next one starts.</p>
      ${d.conditions.map((c, i) => `<div class="card col"><div class="rowline"><b>Condition ${i + 1}</b><button class="small danger" data-action="sceneRemoveItem" data-kind="conditions" data-index="${i}">Remove</button></div>
        <div class="btns"><select name="cond-kind-${i}" data-change="sceneSync">${opts([['time', 'Time'], ['sunrise', 'Sunrise'], ['sunset', 'Sunset']], c.start.kind)}</select>
        ${c.start.kind === 'time' ? `<input type="time" name="cond-time-${i}" value="${esc(c.start.time || '08:00')}" data-testid="cond-time-${i}">` : ''}
        <label class="small">Offset min <input type="number" name="cond-offset-${i}" value="${c.start.offset}"></label></div>
        <select name="cond-scene-${i}" data-testid="cond-scene-${i}">${opts(sceneOpts, c.scenes[0]?.sceneId)}</select>
        <div class="btns"><label class="small">Fade s <input type="number" min="0" name="cond-fade-${i}" value="${c.fade}"></label>
        <label class="small">Dim % <input type="number" min="0" max="100" name="cond-dim-${i}" value="${c.scenes[0]?.dim ?? 100}" data-testid="cond-dim-${i}"></label></div></div>`).join('')}
      <button data-action="sceneAddCond" data-testid="add-condition">Add condition</button>`;
  }
  return sheet(d.id ? 'Edit scene' : 'New scene', `
    <label class="field">Name <input type="text" name="name" value="${esc(d.name)}" data-testid="scene-name"></label>
    <label class="field">Type <select name="type" data-change="sceneSync" data-testid="scene-type"${d.id ? ' disabled' : ''}>${opts([['basic', 'Basic scene'], ['animation', 'Animation'], ['timeBased', 'Time-based scene']], d.type)}</select></label>
    ${body}
    <div class="btns"><button class="primary" data-action="saveScene" data-testid="save-scene">Save</button></div>`);
}

// ---- timers ----
function timersTab(app, net) {
  const name = (id) => net.scenes.find((s) => s.id === id)?.name ?? '?';
  return `<h2>Timers <button class="small" data-action="newTimer" data-testid="new-timer">+ Timer</button></h2>
    ${net.timers.map((t) => `<div class="card col" data-testid="timer-${t.id}">
      <div class="rowline"><b>${esc(t.sceneIds.map(name).join(', ') || 'No scene')}</b>
        <label class="small"><input type="checkbox" data-change="timerEnabled" data-id="${t.id}"${t.enabled ? ' checked' : ''}> on</label></div>
      <small class="muted">${esc(timerText(t))}</small>
      <div class="btns"><button class="small" data-action="editTimer" data-id="${t.id}">Edit</button>
      <button class="small danger" data-action="deleteTimer" data-id="${t.id}">Delete</button></div></div>`).join('') || '<p class="muted">No timers.</p>'}`;
}
const specText = (s) => (s.kind === 'time' ? s.time : s.kind) + (s.offset ? ` ${s.offset > 0 ? '+' : ''}${s.offset} min` : '');
function timerText(t) {
  const parts = [];
  if (t.on) parts.push('on ' + specText(t.on));
  if (t.off) parts.push(t.off.kind === 'after' ? `off after ${t.off.minutes} min` : 'off ' + specText(t.off));
  parts.push(t.date ? t.date : t.days.length === 7 ? 'every day' : t.days.map((d) => DAY_NAMES[d]).join(', '));
  if (t.fadeTime) parts.push(`fade ${t.fadeTime}s`);
  if (t.overridePresence) parts.push('overrides presence');
  if (t.removesManualControl) parts.push('removes manual control');
  return parts.join(' · ');
}
function timerSheet(app, net, d) {
  const spec = (p, allowAfter) => `<select name="${p}-kind" data-change="timerSync" data-testid="timer-${p}-kind">${opts([['none', 'Not set'], ['time', 'Time'], ['sunrise', 'Sunrise'], ['sunset', 'Sunset'], ...(allowAfter ? [['after', 'After']] : [])], d[p + 'Kind'])}</select>
    ${d[p + 'Kind'] === 'time' ? `<input type="time" name="${p}-time" value="${esc(d[p + 'Time'])}" data-testid="timer-${p}-time">` : ''}
    ${['time', 'sunrise', 'sunset'].includes(d[p + 'Kind']) ? `<label class="small">Offset min <input type="number" name="${p}-offset" value="${d[p + 'Offset']}"></label>` : ''}
    ${d[p + 'Kind'] === 'after' ? `<label class="small">Minutes <input type="number" min="1" name="${p}-minutes" value="${d.offMinutes}" data-testid="timer-off-minutes"></label>` : ''}`;
  return sheet(d.id ? 'Edit timer' : 'New timer', `
    <div class="list">${net.scenes.map((s) => `<label class="row"><input type="checkbox" name="scene" value="${s.id}"${d.sceneIds.includes(s.id) ? ' checked' : ''}><span>${esc(s.name)}</span></label>`).join('') || '<p class="muted">No scenes</p>'}</div>
    <b>Switches on</b><div class="btns">${spec('on', false)}</div>
    <b>Switches off</b><div class="btns">${spec('off', true)}</div>
    <label class="field">Repeats <select name="mode" data-change="timerSync" data-testid="timer-mode">${opts([['week', 'On weekdays'], ['date', 'On a date']], d.mode)}</select></label>
    ${d.mode === 'date' ? `<input type="date" name="date" value="${esc(d.date)}" data-testid="timer-date">`
      : `<div class="btns">${DAY_NAMES.map((n, i) => chk(`day-${i}`, n, d.days.includes(i))).join('')}</div>`}
    <label class="field">Fade time (seconds) <input type="number" min="0" name="fadeTime" value="${d.fadeTime}" data-testid="timer-fade"></label>
    ${chk('overridePresence', 'Override presence', d.overridePresence, 'data-testid="timer-override"')}
    ${chk('removesManualControl', 'Removes manual control', d.removesManualControl)}
    ${chk('enabled', 'Enabled', d.enabled)}
    <div class="btns"><button class="primary" data-action="saveTimer" data-testid="save-timer">Save</button></div>`);
}

// ---- circadian profiles ----
function profileSheet(app, net, d) {
  const graph = (key, label, unit, min, max) => `<b>${label}</b>
    ${d[key + 'On'] ? d[key].map((p, i) => `<div class="btns"><input type="time" name="${key}-time-${i}" value="${esc(p.time)}"><label class="small">${unit} <input type="number" min="${min}" max="${max}" name="${key}-val-${i}" value="${p.value}"></label>
      <button class="small danger" data-action="profRemovePoint" data-key="${key}" data-index="${i}">x</button></div>`).join('') + `<button class="small" data-action="profAddPoint" data-key="${key}">Add point</button>` : '<small class="muted">Graph not enabled</small>'}`;
  return sheet(d.id ? 'Edit circadian profile' : 'New circadian profile', `
    <label class="field">Name <input type="text" name="name" value="${esc(d.name)}" data-testid="profile-name"></label>
    <label class="field">Graph shape <select name="mode">${opts([['curve', 'Curve'], ['steps', 'Steps']], d.mode)}</select></label>
    ${chk('cctOn', 'Colour temperature graph', d.cctOn, 'data-change="profSync" data-testid="profile-cct-on"')}
    ${graph('cct', 'Colour temperature', 'K', CCT_MIN, CCT_MAX)}
    ${chk('dimmerOn', 'Dimmer graph', d.dimmerOn, 'data-change="profSync" data-testid="profile-dimmer-on"')}
    ${graph('dimmer', 'Dimming', '%', 0, 100)}
    <div class="btns"><button class="primary" data-action="saveProfile" data-testid="save-profile">Save</button>
    ${d.id ? '<button class="danger" data-action="deleteProfile">Delete</button>' : ''}</div>`);
}

// ---- more: network setup, devices, switches, sensors ----
const SHARING = [['admin', 'Administrator only'], ['password', 'Password protected'], ['open', 'Open'], ['notShared', 'Not shared']];
function moreTab(app, net) {
  const { engine } = app;
  const nets = engine.state.networks;
  const devs = engine.devicesOf(net.id);
  const nearby = engine.state.devices.filter((d) => !d.paired);
  const switches = devs.filter((d) => d.type === 'switch');
  const presence = devs.filter((d) => d.type === 'sensor' && d.profile === 'presence');
  const daylight = devs.filter((d) => d.type === 'sensor' && d.profile === 'daylight');
  const s = net.settings;
  return `
    <h2>Network <button class="small" data-action="newNetwork" data-testid="new-network">+ Network</button></h2>
    <div class="card col" data-testid="network-settings">
      ${nets.length > 1 ? `<label class="field">Active network <select data-change="netSelect">${opts(nets.map((n) => [n.id, `${n.name} (${n.firmwareGrade})`]), net.id)}</select></label>` : ''}
      <label class="field">Name <input type="text" value="${esc(net.name)}" data-change="netField" data-field="name" data-testid="net-name"></label>
      <small class="muted">Firmware type: ${net.firmwareGrade} (fixed when the network is created)</small>
      <label class="field">Sharing <select data-change="netField" data-field="sharingMode" data-testid="net-sharing">${opts(SHARING, net.sharing.mode)}</select></label>
      ${net.sharing.mode === 'password' ? `<label class="field">Password <input type="text" value="${esc(net.sharing.password || '')}" data-change="netField" data-field="sharingPassword"></label>` : ''}
      <label class="row"><input type="checkbox" data-change="netField" data-field="locationEnabled"${net.locationEnabled ? ' checked' : ''} data-testid="net-location"> Location enabled (needed for sunrise/sunset)</label>
      <b>Control options</b>
      <label class="field">Manual control behaviour <select data-change="netField" data-field="manualBehaviour" data-testid="net-manual-behaviour">${opts([['always', 'Always timeout'], ['ifWaiting', 'Timeout if automation waiting'], ['never', "Don't timeout"]], s.manualBehaviour)}</select></label>
      <label class="field">Manual control timeout (seconds) <input type="number" min="1" value="${s.manualTimeout}" data-change="netField" data-field="manualTimeout" data-testid="net-manual-timeout"></label>
      <label class="field">Manual control fade out (seconds) <input type="number" min="0" value="${s.manualFadeOut}" data-change="netField" data-field="manualFadeOut"></label>
      <button class="small danger" data-action="deleteNetwork">Delete network</button>
    </div>
    <h2>Circadian profiles <button class="small" data-action="newProfile" data-testid="new-profile">+ Profile</button></h2>
    ${net.circadianProfiles.map((p) => `<div class="card"><span class="meta"><b>${esc(p.name)}</b><small>${[p.cct && 'colour temperature', p.dimmer && 'dimmer'].filter(Boolean).join(' + ')} · ${p.mode}</small></span>
      <button class="small" data-action="editProfile" data-id="${p.id}">Edit</button></div>`).join('') || '<p class="muted">No profiles.</p>'}
    <h2>Devices</h2>
    ${devs.map((d) => `<div class="card col" data-testid="device-${d.id}"><div class="rowline"><input type="text" value="${esc(d.name)}" data-change="devName" data-id="${d.id}"><small class="muted">${typeLabel(d)}</small></div>
      <div class="btns">${d.type === 'luminaire' ? `<select data-change="devProfile" data-id="${d.id}">${opts(Object.entries(PROFILES), d.profile)}</select>` : ''}
      <button class="small danger" data-action="unpair" data-id="${d.id}" data-testid="unpair-${d.id}">Unpair</button></div></div>`).join('') || '<p class="muted">No devices.</p>'}
    <h2>Nearby devices</h2>
    ${nearby.map((d) => `<div class="card"><span class="meta"><b>${esc(d.name)}</b><small>${typeLabel(d)}${d.firmware === 'classic' ? ' · Classic only' : ''}${d.inRange ? '' : ' · out of range'}</small></span>
      <button class="small primary" data-action="pair" data-id="${d.id}" data-testid="pair-${d.id}">Pair</button></div>`).join('') || '<p class="muted">None nearby.</p>'}
    <h2>Switches</h2>
    ${switches.map((d) => switchEditor(app, net, d)).join('') || '<p class="muted">No switches paired.</p>'}
    <h2>Sensors</h2>
    ${presence.map((d) => sensorEditor(app, net, d)).join('')}
    ${daylight.map((d) => `<div class="card col"><b>${esc(d.name)}</b><small class="muted">Daylight sensor: select it in a basic scene's daylight control.</small></div>`).join('')}
    ${presence.length + daylight.length ? '' : '<p class="muted">No sensors paired.</p>'}`;
}

const SW_ACTIONS = [['none', 'Not in use'], ['luminaire', 'Controls a luminaire'], ['group', 'Controls a group'], ['allLuminaires', 'Controls all luminaires'], ['scene', 'Control scene'], ['cycleScenes', 'Cycle scenes'], ['resumeAutomation', 'Resume automation'], ['resumeAutomationGroup', 'Resume automation (group)']];
function switchEditor(app, net, d) {
  const cfg = net.switchConfigs.find((c) => c.deviceId === d.id);
  const scenes = net.scenes.map((s) => [s.id, s.name]);
  return `<div class="card col" data-testid="switch-${d.id}"><b>${esc(d.name)}</b> <small class="muted">${typeLabel(d)}</small>
    ${cfg.buttons.map((b, i) => {
      const at = `data-dev="${d.id}" data-btn="${i}"`;
      const t = `data-testid="sw-${d.id}-${i}-target"`;
      let target = '';
      if (b.action === 'luminaire') target = `<select data-change="swField" ${at} data-field="target" ${t}>${opts([['', '- luminaire -'], ...lumsOf(app, net).map((x) => [x.id, x.name])], b.target || '')}</select>`;
      if (b.action === 'group' || b.action === 'resumeAutomationGroup') target = `<select data-change="swField" ${at} data-field="target" ${t}>${opts([['', '- group -'], ...net.groups.map((g) => [g.id, g.name])], b.target || '')}</select>`;
      if (b.action === 'scene') target = `<select data-change="swField" ${at} data-field="target" ${t}>${opts([['', '- scene -'], ...scenes], b.target || '')}</select>`;
      if (b.action === 'cycleScenes') target = scenes.map(([id, n]) => `<label class="small"><input type="checkbox" data-change="swCycle" ${at} value="${id}"${b.target.includes(id) ? ' checked' : ''}> ${esc(n)}</label>`).join('') || '<small class="muted">No scenes</small>';
      const extras = b.action === 'none' ? '' : `
        ${['luminaire', 'group', 'allLuminaires', 'scene'].includes(b.action) ? `<label class="small"><input type="checkbox" data-change="swField" ${at} data-field="useToggle"${b.useToggle ? ' checked' : ''}> toggle</label>` : ''}
        ${['luminaire', 'group', 'allLuminaires', 'scene', 'cycleScenes'].includes(b.action) ? `<label class="small"><input type="checkbox" data-change="swField" ${at} data-field="disableDimming"${b.disableDimming ? ' checked' : ''}> disable dimming</label>
        <label class="small">min dim % <input type="number" min="0" max="100" value="${b.minDimLevel}" data-change="swField" ${at} data-field="minDimLevel"></label>` : ''}
        ${b.action === 'cycleScenes' ? `<label class="small"><input type="checkbox" data-change="swField" ${at} data-field="includeOff"${b.includeOff ? ' checked' : ''}> include off</label>` : ''}`;
      return `<div class="btnrow"><small>Button ${i + 1}</small>
        <select data-change="swField" ${at} data-field="action" data-testid="sw-${d.id}-${i}-action">${opts(SW_ACTIONS, b.action)}</select>${target}${extras}</div>`;
    }).join('')}</div>`;
}

function sensorEditor(app, net, d) {
  const cfg = net.sensorConfigs.find((c) => c.deviceId === d.id);
  const scenes = basicScenes(net);
  const list = (kind, ids) => scenes.map((s) => `<label class="small"><input type="checkbox" data-change="senScenes" data-dev="${d.id}" data-kind="${kind}" value="${s.id}"${ids.includes(s.id) ? ' checked' : ''}> ${esc(s.name)}</label>`).join('') || '<small class="muted">No basic scenes</small>';
  const f = (field, extra = '') => `data-change="senField" data-dev="${d.id}" data-field="${field}" ${extra}`;
  return `<div class="card col" data-testid="sensor-${d.id}"><b>${esc(d.name)}</b> <small class="muted">${typeLabel(d)}</small>
    <label class="field">Mode <select ${f('mode')} data-testid="sen-${d.id}-mode">${opts([['presence', 'Presence'], ['presenceAbsence', 'Presence/Absence'], ['absence', 'Absence']], cfg.mode)}</select></label>
    <small>${cfg.mode === 'absence' ? 'Scenes whose manual control is removed after absence (max 2):' : 'Presence scenes (max 2):'}</small>
    <div class="btns" data-testid="sen-${d.id}-presence">${list('presenceScenes', cfg.presenceScenes)}</div>
    ${cfg.mode === 'presenceAbsence' ? `<small>Absence scenes (max 2):</small><div class="btns">${list('absenceScenes', cfg.absenceScenes)}</div>
      <label class="field">Absence timeout (seconds, empty = disabled) <input type="number" min="1" value="${cfg.absenceTimeout ?? ''}" ${f('absenceTimeout')} data-testid="sen-${d.id}-absence-timeout"></label>` : ''}
    <label class="field">Linger time (seconds) <input type="number" min="0" value="${cfg.lingerTime}" ${f('lingerTime')} data-testid="sen-${d.id}-linger"></label>
    <label class="field">Fade time (seconds) <input type="number" min="0" value="${cfg.fadeTime}" ${f('fadeTime')}></label>
    <label class="row"><input type="checkbox" ${f('removesManual')}${cfg.removesManual ? ' checked' : ''}> Removes manual control</label></div>`;
}

// ---- first-time flow ----
function welcome(app) {
  const { ui } = app;
  const nearby = app.engine.state.devices.filter((d) => !d.paired);
  const grade = ui.newNetType || 'evolution';
  const ok = (d) => d.inRange && !(grade === 'evolution' && d.firmware === 'classic');
  return `<div class="screen" data-testid="screen-welcome"><h1>Welcome</h1>
    <p>Devices found nearby. Select the ones to add to a new network.</p>
    <label class="field">Network type <select id="newNetType" data-change="welcomeType" data-testid="new-network-type">${opts([['evolution', 'Evolution'], ['classic', 'Classic']], grade)}</select></label>
    <div class="list">${nearby.map((d) => `<label class="row"><input type="checkbox" name="pair" value="${d.id}"${ok(d) ? ' checked' : ' disabled'}><span>${esc(d.name)}</span><small>${typeLabel(d)}${!ok(d) && d.inRange ? ' · Classic only' : ''}</small></label>`).join('') || '<p class="muted">No devices nearby.</p>'}</div>
    <label class="field">Network name <input type="text" id="newNetName" value="${esc(ui.newNetName || 'My network')}" data-testid="new-network-name"></label>
    <button class="primary" data-action="firstCreate" data-testid="create-network">Create network</button></div>`;
}

function sheet(title, body) {
  return `<div class="sheet" data-testid="sheet"><div class="sheet-head"><b>${esc(title)}</b><button class="small" data-action="closeSheet" data-testid="close-sheet">Close</button></div><div class="sheet-body">${body}</div></div>`;
}

export function renderPhone(app) {
  const { ui } = app;
  const net = currentNet(app);
  if (!net) return welcome(app);
  const tabs = { lum: lumTab, gallery: galleryTab, scenes: scenesTab, timers: timersTab, more: moreTab };
  const s = ui.sheet;
  let sh = '';
  if (s?.type === 'detail') sh = detailSheet(app, s.ref);
  else if (s?.type === 'group') sh = groupSheet(app, net, s.draft);
  else if (s?.type === 'scene') sh = sceneSheet(app, net, s.draft);
  else if (s?.type === 'timer') sh = timerSheet(app, net, s.draft);
  else if (s?.type === 'profile') sh = profileSheet(app, net, s.draft);
  return `<header class="appbar"><b data-testid="network-name">${esc(net.name)}</b><small>${net.firmwareGrade} · ${net.sharing.mode}</small></header>
    <div class="screen" data-testid="screen-${ui.tab}">${tabs[ui.tab](app, net)}</div>
    <nav class="tabbar">${TABS.map(([id, label]) => `<button class="${ui.tab === id ? 'active' : ''}" data-action="tab" data-tab="${id}" data-testid="tab-${id}">${label}</button>`).join('')}</nav>
    ${sh}`;
}
