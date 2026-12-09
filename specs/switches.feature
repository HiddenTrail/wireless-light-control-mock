Feature: Switches
  Switch buttons are configured per button: none, luminaire, group, all luminaires, scene,
  cycle scenes, resume automation, resume automation (group). Holding dims at 10%/s, alternating direction.

  @test:test/automation.test.js
  Scenario: Control a luminaire
    Given button 1 controls dev3
    When pressed twice
    Then dev3 is on then off with active source switch
    And without "use toggle" a press only switches on

  @test:test/automation.test.js
  Scenario: Control a group and all luminaires
    Then a group button toggles that group
    And an all-luminaires button switches all on when none are on and all off otherwise

  @test:test/automation.test.js
  Scenario: Hold to dim
    Then holding alternates up and down by 10% per second
    And a minimum dim level stops the dimming
    And disabling dimming makes a hold behave as a press

  @test:test/automation.test.js
  Scenario: Control a scene
    Then a press toggles the scene and a hold dims it relative to the scene

  @test:test/automation.test.js
  Scenario: Cycle scenes
    Then presses cycle through the scenes and off
    And with "include off" disabled, off is skipped

  @test:test/automation.test.js
  Scenario: Resume automation and Xpress all off
    Then a resume button removes manual control
    And holding any Xpress button for 5 s turns all lights off, which a panel switch does not
    And invalid buttons or actions are rejected

  @manual
  Scenario: Switch editor and simulator
    Given the More tab and the simulator
    When a button action is chosen and the simulator button pressed or held
    Then the configured behaviour happens
