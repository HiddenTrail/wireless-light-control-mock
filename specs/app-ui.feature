Feature: Phone app UI
  Phone-style UI with Luminaires, Gallery, Scenes, Timers and More tabs and a detail sheet.

  @manual
  Scenario: Tabs and sheets
    Given a network exists
    Then each tab renders and editor sheets (group, scene, timer, circadian profile) open, save and close
    And errors show as a toast

  @manual
  Scenario: Network settings
    Given the More tab
    Then name, sharing mode, location, manual control behaviour, timeout and fade-out can be edited
    And devices can be renamed, unpaired and paired
