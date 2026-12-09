Feature: State export, import and persistence
  The full state exports as JSON (format wireless-light-control-mock, version 2) and is persisted in localStorage.

  @test:test/network-control.test.js
  Scenario: Round trip and rejection
    Then export then import reproduces the state
    And other formats, version 1 and incomplete state are rejected

  @manual
  Scenario: Persistence and reset
    Given the page is reloaded
    Then the state is restored
    And Reset clears all state after confirmation
