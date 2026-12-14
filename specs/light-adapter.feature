Feature: Light adapter
  A separate page (adapter.html) shows a room with two ceiling lights, two spots,
  two LED strips and a wall light. It mirrors the luminaires of the main app's
  saved state, so a fixture is visibly lit or dark depending on the signals it gets.
  Fixtures are wired to luminaires: dev1, dev2 (ceiling), dev3, dev4 (spots),
  dev5, dev11 (strips), dev12 (wall light).

  Background:
    Given a network containing dev1-dev5, dev11 and dev12

  # @test:test/adapter.test.js
  Scenario: A luminaire that is on lights its fixture
    When dev3 is set to on at level 80
    Then the Spot 1 fixture is lit with level 80

  # @test:test/adapter.test.js
  Scenario: A luminaire that is off leaves its fixture dark
    When dev3 is off
    Then the Spot 1 fixture has status "off" and level 0

  # @test:test/adapter.test.js
  Scenario: Fixture colour follows the luminaire profile
    When dev5 is set to blue
    Then the LED strip 1 fixture colour is blue
    And dev1 set to 2700 K gives the Ceiling A fixture a warm colour

  # @test:test/adapter.test.js
  Scenario: An unpaired luminaire is shown as unpaired
    Given dev12 is unpaired
    Then the Wall light fixture has status "unpaired" and is not lit

  # @test:test/adapter.test.js
  Scenario: An out-of-range luminaire is shown as unreachable
    When dev11 is set out of range
    Then the LED strip 2 fixture has status "unreachable" and is not lit

  # @manual
  Scenario: The adapter follows the main app live
    Given the main app and adapter.html are open in two tabs of the same browser
    When a luminaire is changed in the main app
    Then the adapter updates within about half a second

  # @manual
  Scenario: A switch press is visible in the adapter
    Given dev7 button 1 is set to the luminaire dev3 and dev3 is off
    When button 1 is pressed in the simulator panel
    Then the Spot 1 fixture lights up in the adapter
    When button 1 is pressed again
    Then the Spot 1 fixture goes dark

  # @manual
  Scenario: No saved state
    Given the main app has never saved state in this browser
    Then the adapter shows all fixtures as unpaired and says no state is saved yet
