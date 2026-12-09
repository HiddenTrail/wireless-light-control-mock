Feature: Control hierarchy
  Each luminaire holds a stack of commands. The highest level wins; at equal level the latest wins,
  except at presence level where the brightest wins. An empty stack means off.
  Levels, low to high: lowest, weekTimer, dateTimer, presence, weekTimerOverride, dateTimerOverride,
  higherThanAutomation, manual, higherThanManual, emergency.

  @test:test/network-control.test.js
  Scenario: All levels rank in the documented order
    When commands are added at each level in ascending order
    Then each takes over from the one below
    And a late command at the lowest level does not take over
    And clearing the emergency command exposes the next one
    And an unknown level is rejected

  @test:test/network-control.test.js
  Scenario: Equal level, latest wins; presence level, brightest wins
    Given three weekTimer commands at 20, 60 and 40 added in that order
    Then the luminaire is at 40
    Given two presence commands at 70 and 30
    Then the luminaire is at 70

  @test:test/network-control.test.js
  Scenario: Manual control outranks a timer and expires
    Given a timer scene at 30% starting 08:05 and manual control at 80%
    When the timer starts
    Then the luminaire stays at 80% with active source manual
    When the manual timeout (default 2 h) passes
    Then the luminaire falls back to 30% with active source timer

  @test:test/network-control.test.js
  Scenario: Expired manual control with nothing underneath turns the light off
    Given manual control at 80% and no automation
    When 7200 s pass
    Then the luminaire is off

  @test:test/network-control.test.js
  Scenario: Timeout only if automation is waiting
    Given manual behaviour "ifWaiting"
    When the timeout passes with nothing waiting
    Then manual control stays
    When a timer scene becomes active
    Then manual control ends and the timer scene applies

  @test:test/network-control.test.js
  Scenario: Do not time out
    Given manual behaviour "never"
    When 48 hours pass
    Then manual control still applies

  @test:test/network-control.test.js
  Scenario: Resume automation
    Given manual control on two luminaires, one in a group
    When automation is resumed for the group
    Then only the luminaire in the group returns to automation
    When automation is resumed for the network
    Then all return to automation

  @test:test/network-control.test.js
  Scenario: Higher-priority commands block manual control
    Given a higherThanManual command at 10%
    When the user sets the luminaire to 90%
    Then the result reports 1 blocked and the luminaire stays at 10%
    When the command is cleared
    Then the manual 90% applies

  @test:test/network-control.test.js
  Scenario: Manual fade-out
    Given manual fade-out 10 s and timeout 60 s
    When 65 s pass
    Then the luminaire is halfway through fading out
    And it is off after 10 more seconds
