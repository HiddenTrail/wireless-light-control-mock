Feature: Gallery
  A gallery page is a picture with luminaire controls placed on it.

  @test:test/automation.test.js
  Scenario: Controls and area gestures
    Then a control toggles its luminaire and positions are clamped to the picture
    And only luminaires can be placed
    And tapping an empty area turns all luminaires in the picture off when any is on, otherwise on, or sets a given level
    And controls can be removed

  @test:test/automation.test.js
  Scenario: Related scenes and groups
    Then scenes and groups containing a luminaire in the picture are listed below it
    And unpairing a luminaire removes its control

  @manual
  Scenario: Editing a page
    Given the Gallery tab in edit mode
    When a picture is uploaded and controls are placed
    Then they appear on the picture
