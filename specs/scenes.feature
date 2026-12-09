Feature: Scenes
  Three scene types: basic (luminaire states), animation (steps of scenes and waits),
  and time-based (conditions that pick scenes by time of day).

  @test:test/scenes.test.js
  Scenario: Recalling a basic scene
    Given a scene with dev1 at 40%/2700 K and dev4 at 0%
    When the scene is recalled
    Then dev1 is at 40% and 2700 K and dev4 is off
    And the scene is active

  @test:test/scenes.test.js
  Scenario: Toggling a scene
    When an active scene is toggled
    Then it is deactivated and its luminaires turn off

  @test:test/scenes.test.js
  Scenario: Scene validation and cleanup
    Then a scene needs a name and at least one luminaire (basic) and an unsupported type is rejected
    And animation steps may only reference basic scenes
    When a scene is deleted
    Then timers and animation steps referencing it drop it

  @test:test/scenes.test.js
  Scenario: Animation plays steps and fades off at the end
    Given steps: scene Red (fade 10 s), wait 5 s, scene Blue (fade 10 s)
    When it is recalled and time passes
    Then the luminaire fades, holds, fades again, then fades off and the animation ends

  @test:test/scenes.test.js
  Scenario: Animation end behaviour
    Given an animation ending with "stay"
    Then it keeps its last step on and remains active
    Given an animation ending with "repeat"
    Then it loops from the first step

  @test:test/scenes.test.js
  Scenario: Relative dim and minimum fade
    Given an animation step at 50% dim with fade 0
    Then the fade takes about 0.2 s and the result is scene level x 50%

  @test:test/scenes.test.js
  Scenario: User commands take a luminaire out of an animation
    When a luminaire in a running animation is controlled manually
    Then that luminaire follows the user while others continue

  @test:test/scenes.test.js
  Scenario: Track interpolation
    Then fades interpolate, holds keep the value, finished tracks report done and looping tracks wrap

  @test:test/scenes.test.js
  Scenario: Time-based scene picks the condition for the current time
    Given conditions from 08:00 (Day at 50% dim) and 21:00 (Night)
    When recalled at 08:00
    Then Day applies at its relative dim
    When the clock passes 21:00
    Then Night applies
    When recalled at 03:00
    Then the last condition (Night) applies
    And fewer than two conditions is rejected

  @manual
  Scenario: Scene editor
    Given the Scenes tab
    When a scene is created with capture, animation steps or conditions
    Then the editor saves it and shows tags and active state
