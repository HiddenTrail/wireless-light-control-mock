# wireless light control mock

A functional mock of a Casambi-style wireless lighting control system, built as a test target and demo. Two parts side by side in the browser:

- a **phone-style app UI** (one column, bottom tab bar) that commissions and controls the network, and
- a **simulator panel** showing the virtual devices and the controls for things that happen outside the app (switch presses, motion, lux, clock, range).

No real Bluetooth, cloud or accounts. No vendor branding or copied manual text. Structure and behaviour only, not pixel fidelity.

Built from `casambi-mock-brief.md` and aligned with the Casambi App User Manual (2-2026 edition), which was read in full. The vendor web guides were not reachable. Where the manual is silent, behaviour is this project's simplest reasonable reading.

## Run

Requires Node 20+. No dependencies.

```
npm start        # http://localhost:5173  (PORT env var to change)
npm test         # engine tests (node:test)
```

State is kept in `localStorage` and can be exported/imported as JSON from the simulator panel (format `wireless-light-control-mock`, version 2; older versions are rejected). `Reset` returns to the initial devices.

Knowledge documents for test tooling (help, engine API, light adapter, architecture, testability notes) are in `knowledge/<version>/`. They describe the state at the commit named in the version and are not regenerated automatically.

Feature specs in Gherkin are in [`specs/`](specs/README.md); each scenario names the test that checks it or is marked `@manual`.

## What is implemented

### Devices (12 at start, all unpaired)
8 luminaires (2 tunable white, 3 dimmer, 2 RGB, 1 on/off), an Xpress switch (4 buttons), a push-button panel (2 buttons), a presence sensor and a daylight sensor. The on/off wall lamp is Classic-only and cannot join an Evolution network. Each device can be set in or out of range: an out-of-range device ignores commands and cannot be paired.

Luminaire state: `on`, `level` 0-100, `cct` 2700-6500 K (tunable white), `rgb` (RGB), `activeSource`, `activeLevel`. States are normalised to the profile; an on/off device is always 100% when on.

### Networks
Created with a firmware type (Classic or Evolution, fixed afterwards), a name and devices. Limits: 127 devices (Classic) / 250 (Evolution), 255 scenes. Sharing mode (administrator only, password protected, open, not shared) and password are stored, not enforced. Location can be enabled for sunrise/sunset (fixed 06:30 / 19:30). A luminaire can be in only one group. Several networks can exist.

### Control hierarchy
Each luminaire has a stack of commands, each with a level. The highest level wins; at equal level the latest wins, except at presence level where the brightest wins. An empty stack means off. Levels, low to high:

`lowest`, `weekTimer`, `dateTimer`, `presence`, `weekTimerOverride`, `dateTimerOverride`, `higherThanAutomation`, `manual`, `higherThanManual`, `emergency`.

- App, scene-recall and switch commands enter at `manual`. They expire after the network manual timeout (default 7200 s). Behaviour per network: always time out, time out only if automation is waiting, or never. An optional manual fade-out applies on expiry. When a manual command expires and nothing is underneath, the luminaire turns off.
- "Resume automation" (app button and switch actions) removes manual commands for the network or a group.
- `higherThanManual` and `emergency` are reachable through the engine API (`setCommand`, `clearCommand`), not the UI. A command blocked by a higher level is counted as "blocked" in the result.
- The detail sheet shows the active source, level and the command stack.

### App tabs
- **First-time flow**: nearby devices, network type and name; Classic-only devices are disabled for Evolution.
- **Luminaires**: device and group cards. Tap = on/off, horizontal swipe = dim, vertical swipe = colour temperature (tunable white), long-press = details. Groups are created, edited and deleted here. "@ Resume" resumes automation.
- **Gallery**: pages with a picture (uploaded, or a placeholder) and luminaire controls placed by clicking in Edit mode. Tapping a control toggles its luminaire; tapping empty area controls every luminaire in the picture. Scenes and groups containing luminaires in the picture are listed below.
- **Scenes**: three types.
  - *Basic*: luminaire states captured from the current state (a luminaire at 0% is switched off). Optional circadian profile and optional daylight control.
  - *Animation*: steps of scene (fade seconds, relative dim %) or wait; ends by fading off, staying, or repeating. Minimum fade is 0.2 s.
  - *Time-based*: at least two conditions, each with a start (time, sunrise or sunset with offset), fade and scene with relative dim. The condition for the current time applies and changes at the boundary.
- **Timers**: scenes, switch-on (time/sunrise/sunset with offset), switch-off (same, or "after N minutes"), weekdays or one date, fade time, override presence, removes manual control, enabled. Week timers act at `weekTimer` level, date timers at `dateTimer`; override presence uses the `...Override` levels.
- **More**: network settings, circadian profiles, devices (rename, profile, pair/unpair), switch button editor, presence sensor editor.

### Circadian profiles and daylight
- A circadian profile has a colour temperature graph and/or a dimmer graph (24 h, curve or steps). A basic scene using it drives tunable white (and the level, with a dimmer graph) by the clock. A dimmer graph cannot be combined with daylight control.
- Daylight control on a basic scene uses daylight sensors (average if several): *basic* (on below / off above lux, with hysteresis), *open loop* (lux-to-level graph) or *closed loop* (target lux), with a minimum level relative to the scene level. Lux is set in the simulator.

### Switches
Per-button action: none, luminaire, group, all luminaires, scene, cycle scenes, resume automation, resume automation (group). Options: use toggle, disable dimming, minimum dim level, include off (cycle). A hold dims 10%/s and alternates direction on successive holds. Holding any Xpress button 5 s turns everything off. Simulator buttons give a press, a 3 s hold and a 5 s hold.

### Presence sensors
Modes: *presence* (scenes on motion, off after linger time), *presence/absence* (absence scenes after linger, off after an optional absence timeout), *absence* (after presence ends, manual control is removed). Up to two scenes per list, fade time, optional removes-manual-control. Phase (`idle`, `present`, `absent`) shown in the simulator.

### Simulated clock
Starts Monday 2026-12-07 08:00 (the date matters for date timers). Run/pause at 1x, 60x, 600x or 3600x, step buttons and "advance to HH:MM". Timers, linger/absence timeouts, manual expiry, fades, animations, circadian values and time-based boundaries follow this clock; events inside one jump fire in time order.

### Light adapter
`/adapter.html` is a separate page showing a room with two ceiling lights, two spots, two LED strips and a wall light. It reads the main app's saved state and repaints when the main app saves (the `storage` event), so both must be open in the same browser. Fixtures: Ceiling A/B = dev1/dev2, Spot 1/2 = dev3/dev4, LED strip 1/2 = dev5/dev11, Wall light = dev12. A fixture glows in the luminaire's colour and level; an off, unpaired (hatched) or out-of-range fixture is dark. Each fixture has `data-testid="fixture-<id>"` with `data-status` (`on`, `off`, `unpaired`, `unreachable`), `data-lit` and `data-level`. The adapter does not run the clock; time advances in the main tab. State is saved about 0.4 s after a change.

#### Checking the adapter with a remote control (switch)
The simulator's Xpress switch (`dev7`, 4 buttons) and panel switch (`dev8`, 2 buttons) act as the remote controls. Their buttons do nothing until configured, and the switch must be in the same network as the lights.

1. Open the main app and `/adapter.html` in two tabs of the same browser. In the main app, create a network containing the lights (`dev1`-`dev5`, `dev11`, `dev12`) and the switch you want to use.
2. In the main app go to the More tab, find the switch's editor and set an action for each button, for example button 1 = luminaire Spot 1, button 2 = all luminaires, button 3 = a scene.
3. In the simulator panel, find the switch under Devices. Each button has three controls: a press (`1`), a 3 s hold (`1` with one hourglass) and a 5 s hold (`1` with two hourglasses).
4. Press a button, then look at the adapter tab. Expected:
   - **Press** on a luminaire, group, all-luminaires or scene button toggles or recalls it: the matching fixtures light up or go dark.
   - **Hold** dims the target at 10 %/s, so a 3 s hold changes the level by about 30 points. The next hold goes in the opposite direction. The fixture's brightness and its % label change accordingly.
   - **5 s hold** on any Xpress button turns every luminaire off: all fixtures go dark.
   - A button set to *Resume automation* removes manual control, so fixtures return to what timers or presence sensors set.
5. Allow about half a second for the adapter to refresh. For an automated check, read `data-status`, `data-lit` and `data-level` on `[data-testid="fixture-<id>"]`, or call `window.mock.engine.pressSwitch('dev7', 0)` in the main tab.

If a fixture does not react: check that the switch and the light are in the same network, that the light is in range, and that the button has an action other than *none*.

### Seeded bugs
For bug-finding exercises, known defects can be switched on with a `bugs` URL parameter, for example `/?bugs=bug1` or `/adapter.html?bugs=bug6,bug7`. They are off by default and change nothing without the flag. Ids `bug1`-`bug8`; the engine ones are read from the main app URL and the adapter ones from the adapter URL. The answer key is the comment at the top of `web/bugs.js`; the Light adapter ticket's criteria are the intended way to find them.

### Test hooks
`window.mock.engine` is the engine that drives the UI, so automation can call `control`, `recallScene`, `pressSwitch`, `detectMotion`, `setLux`, `advance` and so on. Interactive elements carry stable `data-testid` attributes.

## Not implemented
Site (multi-network grouping), gateways and remote access, External daylight mode, Casambi Pro, user roles and sharing enforcement, emergency and higher-than-manual levels in the UI, the "controls priority" switch action, refresh timers, per-weekday manual timeouts, daylight sensor sensitivity/calibration, sensor "activated by trigger", luminaire modes (min/max dim, startup state), mesh routing (range is a per-device flag).

## Limits worth knowing
- Scene target values are captured from current state; they are not edited numerically afterwards. Circadian points, animation steps and conditions are edited directly.
- Local storage holds the state, so a large uploaded gallery picture may exceed the quota; saving then fails with a console warning.
- The UI was checked by hand in a browser; there are no automated UI tests.

## Layout
```
server.js               static file server for web/
web/engine/             simulation engine (no DOM): state, engine, animation, colour, time
web/ui/                 phone UI render + handlers, simulator panel
web/main.js             app wiring: rendering, gestures, persistence, clock runner
web/adapter.*           light adapter page (room view of the saved state)
test/                   engine tests (node:test)
specs/                  Gherkin feature specs
knowledge/              knowledge documents (heuristics, pages, index, templates, manifest) for test tooling
```
