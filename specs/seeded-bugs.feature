Feature: Seeded bugs
  For bug-finding exercises the mock can switch on known defects with a URL flag,
  for example http://localhost:5173/?bugs=bug1 or adapter.html?bugs=bug6,bug7.
  Without the flag nothing changes. bug1-bug5 are read by the engine (flag on the
  main app URL), bug6-bug8 by the adapter (flag on the adapter URL).

  # @test:test/bugs.test.js
  Scenario: No flag means normal behaviour
    Given the URL has no bugs parameter
    When a switch button controlling Spot 1 is pressed twice
    Then Spot 1 is on, then off

  # @test:test/bugs.test.js
  Scenario: bug1 - a second press does not turn the luminaire off
    Given ?bugs=bug1
    When a switch button controlling Spot 1 is pressed twice
    Then Spot 1 is still on

  # @test:test/bugs.test.js
  Scenario: bug2 - holds do not alternate direction
    Given ?bugs=bug2 and Spot 1 is on at 50%
    When the button is held for 3 s twice
    Then Spot 1 is at 100% and not back at 50%

  # @test:test/bugs.test.js
  Scenario: bug3 - a 5 s Xpress hold leaves the last luminaire on
    Given ?bugs=bug3 and all luminaires are on
    When a 5 s hold is made on an Xpress button
    Then the last luminaire of the network stays on

  # @test:test/bugs.test.js
  Scenario: bug4 - the all-luminaires button skips RGB luminaires
    Given ?bugs=bug4
    When the all-luminaires button is pressed
    Then RGB luminaires stay off

  # @test:test/bugs.test.js
  Scenario: bug5 - an out-of-range switch still works
    Given ?bugs=bug5 and the switch is out of range
    When a button is pressed
    Then its target changes

  # @test:test/bugs.test.js
  Scenario: bug6 and bug7 - adapter output defects
    Given adapter.html?bugs=bug6,bug7
    Then an out-of-range luminaire is shown as on
    And tunable white luminaires at 2700 K and 6500 K get the same colour

  # @manual
  Scenario: bug8 - adapter updates arrive late
    Given adapter.html?bugs=bug8 and the main app in another tab
    When a luminaire is changed in the main app
    Then the adapter updates about 3 s later instead of within 0.5 s
