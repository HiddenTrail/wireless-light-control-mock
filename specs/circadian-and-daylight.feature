Feature: Circadian profiles and daylight control
  A basic scene can follow a circadian profile and/or be controlled by daylight sensors.

  @test:test/scenes.test.js
  Scenario: Profile graphs
    Given a colour temperature graph 06:00 2700 K to 12:00 5000 K
    Then the curve mode interpolates, wraps around midnight, and steps mode holds the previous value
    And a response graph maps lux to level

  @test:test/scenes.test.js
  Scenario: Circadian scene drives tunable white
    Given a circadian scene with tunable white and dimmer luminaires
    When recalled at 08:00
    Then tunable white follows the profile and dimmers get no colour temperature
    When time passes or the profile is edited
    Then the colour temperature follows
    When the profile is deleted
    Then scenes drop the reference

  @test:test/scenes.test.js
  Scenario: Dimmer graph sets the level and excludes daylight control
    Given a profile with a dimmer graph
    Then the level follows the graph
    And combining it with daylight control is rejected
    And a profile with neither graph is rejected

  @test:test/scenes.test.js
  Scenario: Daylight basic on/off with hysteresis
    Given on below 300 lux and off above 600 lux
    Then lights are on at 200 lux, off at 700 lux, and unchanged at 450 lux
    And thresholds with on-below above off-above are rejected

  @test:test/scenes.test.js
  Scenario: Minimum level
    Given a minimum level of 10%
    When daylight is above the off threshold
    Then the luminaire is at 10% of the scene level

  @test:test/scenes.test.js
  Scenario: Open and closed loop
    Given open loop uses a lux-to-level graph
    Then 250 lux gives 75% of the scene level
    Given closed loop with a 500 lux target
    Then the level follows the shortfall and is off at 600 lux

  @test:test/scenes.test.js
  Scenario: Multiple sensors average and only active scenes react
    Given a closed-loop scene using two sensors
    Then nothing happens until the scene is active
    And the average lux is used
    And setting lux on a non-daylight sensor is rejected
