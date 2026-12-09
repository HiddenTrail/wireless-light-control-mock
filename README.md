# wireless light control mock

A functional mock of a Casambi-style wireless lighting control system, built as a test target and demo. It has two parts side by side in the browser:

- a **phone-style app UI** (one column, bottom tab bar) that commissions and controls the network, and
- a **simulator panel** showing the virtual devices and the controls for things that happen outside the app (switch presses, motion, clock, range).

No real Bluetooth, cloud or accounts. No vendor branding or copied guide text. Structure and behaviour only, not pixel fidelity.

The mock was built from `casambi-mock-brief.md`. The vendor guides linked in that brief were not consulted, so details such as the control hierarchy are this project's own definitions (documented below), not copies of the vendor's behaviour.

## Run

Requires Node 20+. No dependencies.

```
npm start        # http://localhost:5173  (PORT env var to change)
npm test         # engine tests (node:test)
```

State is kept in `localStorage` and can be exported/imported as JSON from the simulator panel. `Reset` returns to the initial devices.

## Decisions on the brief's open questions

| Question | Choice |
|---|---|
| Purpose | Test target and demo. Stable `data-testid` attributes are on all interactive elements. |
| App only or with simulator | App plus simulator panel. |
| App generation | Structure of the original app (tabs listed below). |
| Classic vs Evolution | Stored as a network property and shown in the UI. No behaviour differs. |
| Platform | Desktop browser, phone-sized layout. Not tested on a real phone. |
| Persistence | `localStorage` plus JSON export/import. No backend. |
| Fidelity | Structure and behaviour. |

## What is implemented

### Simulated devices (10 at start, all unpaired)
6 luminaires (2 tunable white, 2 dimmer, 1 RGB, 1 on/off), 2 switches (4 and 2 buttons), 1 presence sensor, 1 daylight sensor. Each device can be set in or out of range ("island"): an out-of-range device ignores commands and cannot be paired.

Luminaire state: `on`, `level` 0–100, `cct` 2700–6500 K (tunable white), `rgb` (RGB), `activeSource`. The profile decides which fields exist; the engine normalises every state to its profile. An on/off device is always 100% when on.

### App tabs
- **First-time flow**: nearby devices are listed, you name a network and pick devices, and they are paired.
- **Luminaires**: device and group cards with gestures: tap = on/off, horizontal swipe = dim, vertical swipe = colour temperature (tunable white only), long-press = details sheet (brightness, colour temperature, colour, active source and lock). Groups are created, edited and deleted from here.
- **Gallery**: pages with a picture (uploaded; a grid placeholder if none) and controls placed on it by clicking in Edit mode. Controls can target a luminaire, group or scene; tapping toggles the device/group or recalls the scene.
- **Scenes**: three types.
  - *Static*: captured from the current state of all luminaires in the network.
  - *Animation*: steps captured the same way, each with fade and hold seconds, optional loop. Fades interpolate level, colour temperature and RGB.
  - *Circadian*: keyframes (time, level, colour temperature) interpolated over 24 h, applied to all luminaires in the network and following the simulated clock.
- **Timers**: trigger at a time, sunrise (fixed 06:30) or sunset (fixed 19:30), optional offset in minutes, day selection, fade-in seconds, enable/disable.
- **More**: network settings (name, firmware grade, sharing mode and password, manual-control hold time), multiple networks, device rename, luminaire profile change, pair/unpair, switch configuration, sensor configuration.

### Switches
Each button is configured as: *toggle* a device or group, *recall a scene*, or *cycle* through a list of scenes. A toggle button can have "hold: dim". Simulator buttons give a short press and a 3-second hold. Hold-dim ramps 10% per second and alternates up/down on successive holds.

### Sensors
- **Presence**: "Detect motion" turns the configured targets on (or recalls a chosen scene). After the absence timeout with no further motion (simulated clock) the targets are turned off. Each new motion restarts the timeout.
- **Daylight**: setting the lux value dims the configured targets to `100 × (1 − lux / target lux)`, clamped to 0–100.

### Simulated clock
Starts Monday 08:00. Run/pause at 1×, 60×, 600× or 3600×, step buttons, and "advance to HH:MM". Timers, absence timeouts, fades, animations and circadian scenes all follow this clock, and events inside one jump fire in time order.

### Control hierarchy
Every command has a source with a priority. A command is ignored (counted as "blocked") when the device holds a lock from a higher-priority source.

| Priority | Source |
|---|---|
| 3 (highest) | manual (app), scene recalled in the app, wall switch |
| 2 | sensor |
| 1 (lowest) | timer |

- Manual, scene and switch commands set a lock for the network's hold time (default 1800 simulated seconds), after which sensors and timers may act again.
- A presence sensor takes a lock while the room is occupied and releases it when it turns the targets off after absence.
- Timers take no lock. The daylight sensor takes no lock.
- User and switch actions have equal priority, so the latest one wins.
- Any command that is accepted on a device stops that device's running animation. The detail sheet shows the active source and lock.

### State export / import
The simulator panel exports all state (devices, networks, groups, scenes, timers, gallery, sensor/switch configs, running animations, clock) as JSON and imports it back. Import checks the format marker and version.

### Test hooks
`window.mock.engine` in the page is the same engine that drives the UI, so automation can call methods such as `control`, `recallScene`, `advance` and `pressSwitch` directly.

## Not implemented
Site (multi-network grouping), gateways and remote access, daylight scenes, Casambi Pro, Classic vs Evolution behavioural differences, sharing enforcement (the mode and password are stored but nothing checks them), mesh routing (range is a per-device flag).

## Limits worth knowing
- Scenes are created by capturing current light state; the per-target values cannot be edited afterwards except by recapturing. Circadian keyframes are edited directly.
- Static and animation scenes capture every luminaire in the network, including those that are off.
- Hold-dim applies only to toggle buttons.
- Local storage is used for saving, so a large uploaded gallery picture may exceed the browser quota; in that case saving silently fails (a console warning is logged) and the state is not persisted until the picture is removed.
- The UI was checked in a browser by hand (pairing, gestures, group, static and animation scenes, timer, clock). There are no automated UI tests.

## Layout
```
server.js               static file server for web/
web/engine/             simulation engine (no DOM): state, engine, animation, colour, time
web/ui/                 phone UI render + handlers, simulator panel
web/main.js             app wiring: rendering, gestures, persistence, clock runner
test/engine.test.js     engine tests
```
