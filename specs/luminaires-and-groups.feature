Feature: Luminaires and groups
  Luminaires have a profile (on/off, dimmer, tunable white, RGB). A luminaire can be in only one group.

  @test:test/network-control.test.js
  Scenario: Control values are normalised by profile
    Given a tunable white luminaire
    When it is set to level 150 and 9000 K
    Then it is at level 100 and 6500 K
    And an on/off luminaire always goes to level 100
    And a dimmer ignores colour temperature
    And an RGB luminaire stores the given colour

  @test:test/network-control.test.js
  Scenario: A luminaire remembers its level across off/on
    Given a dimmer at 40%
    When it is toggled twice
    Then it is back at 40%

  @test:test/network-control.test.js
  Scenario: A luminaire is in at most one group
    Given a group containing dev3 and dev4
    When another group is created containing dev3
    Then creation fails with "already in another group"
    And only luminaires (not switches) are accepted as members

  @test:test/network-control.test.js
  Scenario: Groups are controlled as one
    Given a group of two dimmers
    When the group is set to 60%
    Then both are at 60%
    When the group is toggled
    Then both are off

  @test:test/network-control.test.js
  Scenario: Unpairing cleans up references
    Given dev3 is in a group and a scene, and dev7 has a button configuration
    When dev3 and dev7 are unpaired
    Then the group and scene no longer contain dev3
    And the dev7 configuration is removed

  @manual
  Scenario: Card gestures
    Given the Luminaires tab
    When a card is tapped, swiped horizontally, swiped vertically or long-pressed
    Then it toggles, dims, changes colour temperature, or opens the detail sheet respectively
