Feature: Timers
  A timer activates scenes at a time, sunrise or sunset (fixed 06:30 / 19:30 while location is enabled),
  on chosen weekdays or one date, and may switch off at a time or after a delay.

  @test:test/automation.test.js
  Scenario: On and off times
    Given a timer 09:00 on, 17:00 off
    Then the scene is active between those times with active source timer

  @test:test/automation.test.js
  Scenario: Off after a delay
    Given a timer 09:00 on and off after 30 minutes
    Then the scene turns off 30 minutes after it started

  @test:test/automation.test.js
  Scenario: Weekdays, dates and enabled flag
    Then a timer on Tuesdays does not fire on Monday
    And a date timer fires only on its date at dateTimer level
    And a disabled timer does not fire
    And deleting a timer deactivates its scene

  @test:test/automation.test.js
  Scenario: Sunrise and sunset with offset, location required
    Given a timer at sunset minus 30 minutes
    Then it fires at 19:00
    And location cannot be disabled while a sun timer uses it
    And creating a sun timer in a network without location fails

  @test:test/automation.test.js
  Scenario: Fade time
    Given a fade time of 100 s
    Then the scene reaches full level after 100 s

  @test:test/automation.test.js
  Scenario: Override presence
    Given a timer and a presence sensor on the same luminaire
    When override presence is on
    Then the timer outranks the sensor while it is active and the sensor applies after
    When it is off
    Then the sensor scene remains

  @test:test/automation.test.js
  Scenario: Removes manual control
    Given manual control on a luminaire
    When a timer with "removes manual control" fires
    Then the timer scene applies

  @test:test/automation.test.js
  Scenario: Validation
    Then a timer needs a switch-on or switch-off, "after" needs a switch-on, override needs both
    And scene ids and times are validated

  @manual
  Scenario: Timer editor
    Given the Timers tab
    When a timer is created and edited
    Then it is listed with a summary and can be enabled, disabled or deleted
