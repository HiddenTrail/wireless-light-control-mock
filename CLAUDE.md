# CLAUDE.md

Project: **wireless light control mock** — a mock of a wireless light control system, built for testing purposes. The system is specified by the user in later instructions; this file only sets working rules.

## Principles

- **Basic, good-quality implementation.** Simple, readable, correct. Not everything needs to be perfect or production-grade; this is a test/mock system.
- **Minimal AI slop.** No filler comments, no speculative abstractions, no unused config options, no boilerplate "just in case", no marketing-style prose in docs or code. Prefer the smallest thing that works.
- **Don't over-build.** Implement what is asked, nothing extra. If something is ambiguous, pick the simplest reasonable reading and note it in the docs.
- **Mock means mock.** Simulated radios, devices and timing are fine. Keep simulation behaviour simple and deterministic where possible so tests are repeatable.

## Documentation (important)

Documentation records **what IS DONE**, not what is planned or missing.

- Keep `README.md` current with what actually exists and works: features implemented, how to run, how to test, how to use.
- Update docs in the same change that alters behaviour. Never describe something that isn't implemented yet.
- No roadmap, TODO lists or "future work" sections. If a known limitation matters for using the system, state it briefly as a fact ("X is not simulated"), not as a plan.
- Document key behaviours and interfaces (message formats, commands, device states, config) once, in the place a user would look.

## Feature specs (BDD)

Every time a feature is implemented or changed, write or update its spec in the same change.

- Specs live in `specs/`, one Gherkin `.feature` file per feature area (e.g. `specs/timers.feature`).
- Each feature has a short description and acceptance criteria written as `Scenario`s with Given/When/Then. Cover the normal behaviour and the important edge cases and errors.
- Specs describe behaviour that IS implemented. Do not write specs for planned or missing features.
- Each scenario carries a `@test:<file>` tag or comment pointing at the automated test that checks it, or `@manual` when it is only checked by hand. Keep `specs/README.md` honest about which is which.
- When behaviour changes, update the scenarios first or together with the code, never leave them stale.

## Code

- Pick one language/stack when the build instructions arrive and keep to it; add dependencies only when they pay for themselves.
- Include tests for core behaviour (enough to catch regressions, not exhaustive). Tests must be runnable with a single documented command.
- Comments only where the code isn't self-explanatory (the why, not the what).

## Git

- Small, focused commits with clear messages. Commit only when asked.
- Do not commit secrets, generated files or dependency folders; keep `.gitignore` appropriate to the stack.
