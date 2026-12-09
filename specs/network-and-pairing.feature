Feature: Networks and pairing
  A network groups paired devices. Its firmware type (Classic or Evolution) is chosen at creation and fixed.
  Devices start unpaired and nearby.

  @test:test/network-control.test.js
  Scenario: Creating a network pairs the chosen devices
    Given all seed devices are unpaired
    When a network is created with dev1 and dev7
    Then dev1 belongs to that network and the Xpress switch gets a button configuration
    And pairing dev1 again fails with "already paired"
    And unpairing dev1 makes it unpaired

  @test:test/network-control.test.js
  Scenario: Classic-only devices need a Classic network
    Given an Evolution network and a Classic network
    When the Classic-only wall lamp (dev6) is paired to the Evolution network
    Then pairing fails mentioning Classic
    And pairing it to the Classic network succeeds

  @test:test/network-control.test.js
  Scenario: Firmware type is fixed and sharing modes are validated
    Given a Classic network
    When its firmware type is changed
    Then the change is rejected
    When sharing is set to password mode with a password
    Then the setting is stored
    When sharing is set to an unknown mode
    Then the change is rejected
    # Sharing modes: admin, password, open, notShared. Sharing is stored, not enforced.

  @test:test/network-control.test.js
  Scenario: Out-of-range devices cannot be paired and ignore commands
    Given dev1 is out of range
    Then pairing dev1 fails with "out of range"
    Given paired dev3 is out of range
    When it is switched on
    Then the command reports 1 unreachable device and dev3 stays off

  @manual
  Scenario: First start offers nearby devices
    Given no network exists
    When the app opens
    Then a welcome screen lists nearby devices, a Classic/Evolution choice and a network name
    And Classic-only devices are disabled when Evolution is chosen
