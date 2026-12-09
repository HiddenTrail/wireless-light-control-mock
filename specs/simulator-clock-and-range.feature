Feature: Simulator clock and device events
  The clock starts Monday 2026-12-07 08:00 and only moves when advanced or run.

  @test:test/network-control.test.js
  Scenario: Advance to a time of day
    Then advancing to 18:00 moves the clock to the next 18:00, a full day when it is already 18:00
    And an invalid time is rejected

  @manual
  Scenario: Simulator panel
    Given the simulator panel
    Then it runs at selectable speed, advances by fixed steps, shows luminaire state
    And triggers switch presses and holds, motion, lux and range changes
