Feature: Presence sensors
  Modes: presence (scenes on motion, off after linger), presence/absence (absence scenes after linger, off after
  absence timeout), absence (manual control is removed after presence ends). Max two scenes per list.

  @test:test/automation.test.js
  Scenario: Presence mode
    Given a presence scene and 60 s linger
    When motion is detected
    Then the scene applies at presence level and motion restarts the linger timer
    And after the linger time the lights go off

  @test:test/automation.test.js
  Scenario: Presence/absence mode
    Then the absence scene applies after linger and motion returns to the presence scene
    And the lights go off after the absence timeout

  @test:test/automation.test.js
  Scenario: No absence timeout
    Then the absence scene stays on indefinitely

  @test:test/automation.test.js
  Scenario: Absence mode
    Then after presence ends manual control is removed and the lights go off

  @test:test/automation.test.js
  Scenario: Removes manual control
    Then manual control still outranks the sensor while present and the lights go off after absence

  @test:test/automation.test.js
  Scenario: Fade time
    Then lights fade out over the fade time when presence ends

  @test:test/automation.test.js
  Scenario: Configuration limits
    Then more than two scenes, an unknown mode and a non-presence device are rejected
    And an out-of-range sensor detects nothing

  @manual
  Scenario: Sensor editor and motion button
    Given the More tab and the simulator
    Then the mode, scenes, times and options can be edited and motion triggered
