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

export const typeLabel = (d) =>
  d.type === 'luminaire' ? PROFILES[d.profile] : d.type === 'switch' ? `Switch, ${d.buttonCount} buttons` : `${d.profile === 'presence' ? 'Presence' : 'Daylight'} sensor`;

const lumsOf = (app, net) => app.engine.devicesOf(net.id).filter((d) => d.type === 'luminaire');
const refOptions = (app, net) => [
  ...net.groups.map((g) => [refKey({ groupId: g.id }), `Group: ${g.name}`]),
  ...lumsOf(app, net).map((d) => [refKey({ deviceId: d.id }), d.name]),
];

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
  return `
    <h2>Groups <button class="small" data-action="newGroup" data-testid="new-group">+ Group</button></h2>
    ${net.groups.map((g) => gestureCard(engine, 'g:' + g.id, 'group-' + g.id)).join('') || '<p class="muted">No groups yet.</p>'}
    <h2>Luminaires</h2>
    ${lums.map((d) => gestureCard(engine, 'd:' + d.id, 'lum-' + d.id, !d.inRange)).join('') || '<p class="muted">No luminaires in this network. Add some under More.</p>'}
    <p class="hint">Tap: on/off. Swipe left/right: dim. Swipe up/down: colour temperature (tunable white). Long-press: details.</p>`;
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
    const lock = first.lock && (first.lock.expiresAt == null || first.lock.expiresAt > engine.now)
      ? `${first.lock.source}${first.lock.expiresAt != null ? ' until ' + formatClock(first.lock.expiresAt) : ''}`
      : 'none';
    info = `<p class="muted" data-testid="detail-info">Active source: ${first.state.activeSource || '-'} · Lock: ${lock}</p>`;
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
  return sheet(draft.id ? 'Edit group' : 'New group', `
    <label class="field">Name <input type="text" name="name" value="${esc(draft.name)}" data-testid="group-name"></label>
    <div class="list">${lums.map((d) => `<label class="row"><input type="checkbox" name="member" value="${d.id}"${draft.deviceIds.includes(d.id) ? ' checked' : ''}><span>${esc(d.name)}</span><small>${PROFILES[d.profile]}</small></label>`).join('')}</div>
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
  if (!page) return head + '<p class="muted">No gallery pages. A page is a picture of a room with controls placed on it.</p>';
  const markers = page.controls.map((c, i) => {
    const key = refKey(c.ref);
    let label;
    let color = '#5b8def';
    if (c.ref.sceneId) {
      label = engine.state.networks.flatMap((n) => n.scenes).find((s) => s.id === c.ref.sceneId)?.name ?? '?';
    } else {
      const ds = engine.targets(c.ref);
      label = c.ref.groupId ? engine.group(c.ref.groupId).name : ds[0]?.name ?? '?';
      const lit = ds.find((d) => d.state.on);
      color = lit ? lightCss(lit.profile, lit.state) : lightCss('dimmer', { on: false });
    }
    return `<button class="gctl" style="left:${c.x * 100}%;top:${c.y * 100}%;background:${color}" data-action="galTap" data-index="${i}" data-testid="gallery-control-${i}" title="${esc(label)}">${esc(label.slice(0, 2))}</button>`;
  }).join('');
  const edit = ui.galleryEdit;
  const targets = [...refOptions(app, net), ...net.scenes.map((s) => [refKey({ sceneId: s.id }), `Scene: ${s.name}`])];
  return `${head}
    <div class="gallery${page.image ? '' : ' placeholder'}${edit ? ' editing' : ''}" ${edit ? 'data-action="galPlace"' : ''} data-testid="gallery-image" ${page.image ? `style="background-image:url('${esc(page.image)}')"` : ''}>${markers}</div>
    <div class="btns"><label class="small"><input type="checkbox" data-change="galEdit"${edit ? ' checked' : ''} data-testid="gallery-edit"> Edit</label>
      <button class="small danger" data-action="galDelete">Delete page</button></div>
    ${edit ? `<label class="field">Place control for <select id="galTarget" data-testid="gallery-target">${opts(targets, '')}</select></label>
      <p class="hint">Click the picture to place the control.</p>
      <label class="field">Picture <input type="file" accept="image/*" data-change="galUpload"></label>
      <div class="list">${page.controls.map((c, i) => `<div class="row"><span>${esc(refKey(c.ref))}</span><small>${Math.round(c.x * 100)}%, ${Math.round(c.y * 100)}%</small><button class="small" data-action="galRemove" data-index="${i}">Remove</button></div>`).join('')}</div>` : ''}`;
}

// ---- scenes ----
function scenesTab(app, net) {
  const { engine } = app;
  return `<h2>Scenes <button class="small" data-action="newScene" data-testid="new-scene">+ Scene</button></h2>
    ${net.scenes.map((s) => {
      const running = engine.isRunning(s.id);
      return `<div class="card col" data-testid="scene-${s.id}"><div class="rowline"><b>${esc(s.name)}</b><span class="badge">${s.type}</span></div>
        <div class="btns"><button class="small primary" data-action="playScene" data-id="${s.id}" data-testid="play-${s.id}">Play</button>
        ${running ? `<button class="small" data-action="stopScene" data-id="${s.id}">Stop</button><span class="badge on">running</span>` : ''}
        <button class="small" data-action="editScene" data-id="${s.id}">Edit</button>
        <button class="small danger" data-action="deleteScene" data-id="${s.id}">Delete</button></div></div>`;
    }).join('') || '<p class="muted">No scenes. Set the lights the way you want, then create a scene to capture them.</p>'}`;
}

function sceneSheet(app, net, d) {
  const typeSel = `<select name="type" data-change="sceneSync" data-testid="scene-type">${opts([['static', 'Static'], ['animation', 'Animation'], ['circadian', 'Circadian']], d.type)}</select>`;
  const name = (id) => app.engine.state.devices.find((x) => x.id === id)?.name ?? '?';
  const targetList = (targets) => targets.map((t) => `${name(t.deviceId)}: ${t.state.on ? t.state.level + '%' : 'off'}`).join(', ');
  let body = '';
  if (d.type === 'static') {
    body = `<p class="muted">${d.targets.length ? esc(targetList(d.targets)) : 'Nothing captured yet.'}</p>
      <button data-action="sceneCapture" data-testid="scene-capture">Capture current light state</button>`;
  } else if (d.type === 'animation') {
    body = `<label class="row"><input type="checkbox" name="loop"${d.loop ? ' checked' : ''}> Loop</label>
      ${d.steps.map((s, i) => `<div class="card col"><div class="rowline"><b>Step ${i + 1}</b><button class="small danger" data-action="sceneRemoveItem" data-kind="steps" data-index="${i}">Remove</button></div>
        <small class="muted">${esc(targetList(s.targets))}</small>
        <div class="btns"><label class="small">Fade s <input type="number" min="0" name="step-fade-${i}" value="${s.fade}" data-testid="step-fade-${i}"></label>
        <label class="small">Hold s <input type="number" min="0" name="step-hold-${i}" value="${s.hold}" data-testid="step-hold-${i}"></label></div></div>`).join('')}
      <button data-action="sceneCapture" data-testid="scene-capture">Add step from current light state</button>`;
  } else {
    body = `<p class="muted">Applies to all luminaires in the network. Level and colour temperature are interpolated between keyframes over 24 h.</p>
      ${d.keyframes.map((k, i) => `<div class="btns"><input type="time" name="kf-time-${i}" value="${esc(k.time)}">
        <label class="small">% <input type="number" min="0" max="100" name="kf-level-${i}" value="${k.level}"></label>
        <label class="small">K <input type="number" min="${CCT_MIN}" max="${CCT_MAX}" step="100" name="kf-cct-${i}" value="${k.cct ?? ''}"></label>
        <button class="small danger" data-action="sceneRemoveItem" data-kind="keyframes" data-index="${i}">x</button></div>`).join('')}
      <button data-action="sceneAddKf" data-testid="scene-add-keyframe">Add keyframe</button>`;
  }
  return sheet(d.id ? 'Edit scene' : 'New scene', `
    <label class="field">Name <input type="text" name="name" value="${esc(d.name)}" data-testid="scene-name"></label>
    <label class="field">Type ${typeSel}</label>
    ${body}
    <div class="btns"><button class="primary" data-action="saveScene" data-testid="save-scene">Save</button></div>`);
}

// ---- timers ----
function timersTab(app, net) {
  const sceneName = (id) => net.scenes.find((s) => s.id === id)?.name ?? '?';
  return `<h2>Timers <button class="small" data-action="newTimer" data-testid="new-timer">+ Timer</button></h2>
    ${net.timers.map((t) => `<div class="card col" data-testid="timer-${t.id}">
      <div class="rowline"><b>${esc(sceneName(t.sceneId))}</b>
        <label class="small"><input type="checkbox" data-change="timerEnabled" data-id="${t.id}"${t.enabled ? ' checked' : ''}> on</label></div>
      <small class="muted">${timerText(t)}</small>
      <div class="btns"><button class="small" data-action="editTimer" data-id="${t.id}">Edit</button>
      <button class="small danger" data-action="deleteTimer" data-id="${t.id}">Delete</button></div></div>`).join('') || '<p class="muted">No timers.</p>'}`;
}
function timerText(t) {
  const when = t.trigger === 'time' ? t.time : t.trigger + (t.offset ? ` ${t.offset > 0 ? '+' : ''}${t.offset} min` : '');
  const days = t.days.length === 7 ? 'every day' : t.days.map((d) => DAY_NAMES[d]).join(', ');
  return `${when} · ${days}${t.fadeIn ? ` · fade-in ${t.fadeIn}s` : ''}`;
}
function timerSheet(app, net, d) {
  return sheet(d.id ? 'Edit timer' : 'New timer', `
    <label class="field">Scene <select name="scene" data-testid="timer-scene">${opts(net.scenes.map((s) => [s.id, s.name]), d.sceneId)}</select></label>
    <label class="field">Trigger <select name="trigger" data-change="timerSync" data-testid="timer-trigger">${opts([['time', 'Time'], ['sunrise', 'Sunrise (06:30)'], ['sunset', 'Sunset (19:30)']], d.trigger)}</select></label>
    ${d.trigger === 'time' ? `<label class="field">Time <input type="time" name="time" value="${esc(d.time)}" data-testid="timer-time"></label>` : ''}
    <label class="field">Offset (minutes) <input type="number" name="offset" value="${d.offset}"></label>
    <label class="field">Fade-in (seconds) <input type="number" min="0" name="fadeIn" value="${d.fadeIn}" data-testid="timer-fade"></label>
    <div class="btns">${DAY_NAMES.map((n, i) => `<label class="small"><input type="checkbox" name="day-${i}"${d.days.includes(i) ? ' checked' : ''}> ${n}</label>`).join('')}</div>
    <label class="row"><input type="checkbox" name="enabled"${d.enabled ? ' checked' : ''}> Enabled</label>
    <div class="btns"><button class="primary" data-action="saveTimer" data-testid="save-timer">Save</button></div>`);
}

// ---- more: network setup, switches, sensors ----
function moreTab(app, net) {
  const { engine } = app;
  const nets = engine.state.networks;
  const devs = engine.devicesOf(net.id);
  const nearby = engine.state.devices.filter((d) => !d.paired);
  const switches = devs.filter((d) => d.type === 'switch');
  const sensors = devs.filter((d) => d.type === 'sensor');
  return `
    <h2>Network <button class="small" data-action="newNetwork" data-testid="new-network">+ Network</button></h2>
    <div class="card col" data-testid="network-settings">
      ${nets.length > 1 ? `<label class="field">Active network <select data-change="netSelect">${opts(nets.map((n) => [n.id, n.name]), net.id)}</select></label>` : ''}
      <label class="field">Name <input type="text" value="${esc(net.name)}" data-change="netField" data-field="name" data-testid="net-name"></label>
      <label class="field">Firmware grade <select data-change="netField" data-field="firmwareGrade">${opts([['evolution', 'Evolution'], ['classic', 'Classic']], net.firmwareGrade)}</select></label>
      <label class="field">Sharing <select data-change="netField" data-field="sharingMode">${opts([['open', 'Open'], ['password', 'Password protected']], net.sharing.mode)}</select></label>
      ${net.sharing.mode === 'password' ? `<label class="field">Password <input type="text" value="${esc(net.sharing.password || '')}" data-change="netField" data-field="sharingPassword"></label>` : ''}
      <label class="field">Manual control hold (seconds) <input type="number" min="0" value="${net.settings.holdSeconds}" data-change="netField" data-field="holdSeconds" data-testid="net-hold"></label>
      <button class="small danger" data-action="deleteNetwork">Delete network</button>
    </div>
    <h2>Devices</h2>
    ${devs.map((d) => `<div class="card col" data-testid="device-${d.id}"><div class="rowline"><input type="text" value="${esc(d.name)}" data-change="devName" data-id="${d.id}"><small class="muted">${typeLabel(d)}</small></div>
      <div class="btns">${d.type === 'luminaire' ? `<select data-change="devProfile" data-id="${d.id}">${opts(Object.entries(PROFILES), d.profile)}</select>` : ''}
      <button class="small danger" data-action="unpair" data-id="${d.id}" data-testid="unpair-${d.id}">Unpair</button></div></div>`).join('') || '<p class="muted">No devices.</p>'}
    <h2>Nearby devices</h2>
    ${nearby.map((d) => `<div class="card"><span class="meta"><b>${esc(d.name)}</b><small>${typeLabel(d)}${d.inRange ? '' : ' · out of range'}</small></span>
      <button class="small primary" data-action="pair" data-id="${d.id}" data-testid="pair-${d.id}">Pair</button></div>`).join('') || '<p class="muted">None nearby.</p>'}
    <h2>Switches</h2>
    ${switches.map((d) => switchEditor(app, net, d)).join('') || '<p class="muted">No switches paired.</p>'}
    <h2>Sensors</h2>
    ${sensors.map((d) => sensorEditor(app, net, d)).join('') || '<p class="muted">No sensors paired.</p>'}`;
}

function switchEditor(app, net, d) {
  const cfg = net.switchConfigs.find((c) => c.deviceId === d.id);
  const refs = refOptions(app, net);
  return `<div class="card col" data-testid="switch-${d.id}"><b>${esc(d.name)}</b>
    ${cfg.buttons.map((b, i) => {
      const at = `data-dev="${d.id}" data-btn="${i}"`;
      let target = '';
      if (b.action === 'toggle') target = `<select data-change="swField" ${at} data-field="target" data-testid="sw-${d.id}-${i}-target">${opts([['', '- target -'], ...refs], b.target ? refKey(b.target) : '')}</select>
        <select data-change="swField" ${at} data-field="holdBehaviour">${opts([['none', 'Hold: nothing'], ['dim', 'Hold: dim']], b.holdBehaviour)}</select>`;
      if (b.action === 'scene') target = `<select data-change="swField" ${at} data-field="target" data-testid="sw-${d.id}-${i}-target">${opts([['', '- scene -'], ...net.scenes.map((s) => [s.id, s.name])], b.target || '')}</select>`;
      if (b.action === 'cycle') target = net.scenes.map((s) => `<label class="small"><input type="checkbox" data-change="swCycle" ${at} value="${s.id}"${b.target.includes(s.id) ? ' checked' : ''}> ${esc(s.name)}</label>`).join('') || '<small class="muted">No scenes</small>';
      return `<div class="btnrow"><small>Button ${i + 1}</small>
        <select data-change="swField" ${at} data-field="action" data-testid="sw-${d.id}-${i}-action">${opts([['none', 'No action'], ['toggle', 'Toggle'], ['scene', 'Recall scene'], ['cycle', 'Cycle scenes']], b.action)}</select>${target}</div>`;
    }).join('')}</div>`;
}

function sensorEditor(app, net, d) {
  const cfg = net.sensorConfigs.find((c) => c.deviceId === d.id);
  const keys = cfg.targets.map(refKey);
  return `<div class="card col" data-testid="sensor-${d.id}"><b>${esc(d.name)}</b> <small class="muted">${typeLabel(d)}</small>
    <small>Controls:</small>
    <div class="btns">${refOptions(app, net).map(([k, l]) => `<label class="small"><input type="checkbox" data-change="senTarget" data-dev="${d.id}" value="${k}"${keys.includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>
    ${cfg.kind === 'presence' ? `
      <label class="field">Scene on detection <select data-change="senField" data-dev="${d.id}" data-field="sceneOnDetect">${opts([['', 'Turn on'], ...net.scenes.map((s) => [s.id, s.name])], cfg.sceneOnDetect || '')}</select></label>
      <label class="field">Absence timeout (seconds) <input type="number" min="1" value="${cfg.absenceTimeout}" data-change="senField" data-dev="${d.id}" data-field="absenceTimeout" data-testid="sen-${d.id}-timeout"></label>`
    : `<label class="field">Target illuminance (lux) <input type="number" min="1" value="${cfg.daylightTarget}" data-change="senField" data-dev="${d.id}" data-field="daylightTarget" data-testid="sen-${d.id}-lux"></label>`}
  </div>`;
}

// ---- first-time flow ----
function welcome(app) {
  const nearby = app.engine.state.devices.filter((d) => !d.paired);
  return `<div class="screen" data-testid="screen-welcome"><h1>Welcome</h1>
    <p>Devices found nearby. Select the ones to add to a new network.</p>
    <div class="list">${nearby.map((d) => `<label class="row"><input type="checkbox" name="pair" value="${d.id}"${d.inRange ? ' checked' : ' disabled'}><span>${esc(d.name)}</span><small>${typeLabel(d)}</small></label>`).join('') || '<p class="muted">No devices nearby.</p>'}</div>
    <label class="field">Network name <input type="text" id="newNetName" value="My network" data-testid="new-network-name"></label>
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
  let sh = '';
  const s = ui.sheet;
  if (s?.type === 'detail') sh = detailSheet(app, s.ref);
  else if (s?.type === 'group') sh = groupSheet(app, net, s.draft);
  else if (s?.type === 'scene') sh = sceneSheet(app, net, s.draft);
  else if (s?.type === 'timer') sh = timerSheet(app, net, s.draft);
  return `<header class="appbar"><b data-testid="network-name">${esc(net.name)}</b><small>${net.firmwareGrade}</small></header>
    <div class="screen" data-testid="screen-${ui.tab}">${tabs[ui.tab](app, net)}</div>
    <nav class="tabbar">${TABS.map(([id, label]) => `<button class="${ui.tab === id ? 'active' : ''}" data-action="tab" data-tab="${id}" data-testid="tab-${id}">${label}</button>`).join('')}</nav>
    ${sh}`;
}
