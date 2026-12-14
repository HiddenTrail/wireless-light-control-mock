# Specs

Gherkin feature files, one per feature area. Each scenario is tagged `@test:<file>` (covered by that automated test file; tests are named after the behaviour, not scenario by scenario) or `@manual` (checked by hand in the browser UI).

Run the automated tests with `npm test`.

| Feature | Automated | Manual |
|---|---|---|
| network-and-pairing | yes | first start |
| luminaires-and-groups | yes | card gestures |
| control-hierarchy | yes | |
| scenes | yes | scene editor |
| circadian-and-daylight | yes | |
| timers | yes | timer editor |
| switches | yes | switch editor, simulator |
| presence-sensors | yes | sensor editor |
| gallery | yes | page editing |
| state-export-import | yes | persistence, reset |
| simulator-clock-and-range | advance-to only | simulator panel |
| light-adapter | yes | live sync between tabs |
| seeded-bugs | yes | bug8 timing |
| app-ui | | everything |
