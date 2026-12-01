# Ticket Press menu QA

The new course ticket, Pause sheet, and Settings sheet passed independent browser interaction checks. The review used the normal game entry point and actual keyboard, pointer, touch-emulation, and browser Gamepad API events. The development hook was used to assert scene, ticket, and pause state after those events.

| Area | Exercise | Result |
| --- | --- | --- |
| Course selection | Browse forward through the two acts and boss for each of the four zones. Wrap to the first ticket and browse backwards. Try the start lever on a fresh save's locked second act. | All twelve tickets appear. The locked ticket keeps the player in selection. |
| Settings | Use the physical switch, interact with a setting, turn the page forwards and back, close with Escape, and reload the game. | The control changes, pages stay reachable, and the stored choice survives reload. |
| Gameplay and navigation | Start an unlocked act from the welcome screen. Pause after the level loads, open Settings, return to Pause, open the hub confirmation, cancel it, and resume. | Gameplay resumes in the same act. The confirmation and Settings return to the correct parent. |
| Touch | In a 740 × 360 landscape touch viewport, drag off an arrow, tap both arrows, open and close Settings, start an act, use the touch pause control and resume. | Dragging away cancels the press. Taps activate their labelled controls. |
| Controller | Emulate a standard browser gamepad. Browse both directions on the D-pad, navigate to Settings, confirm, back out, start, pause with Start, and resume. | The course and both sheets respond to gamepad input. Physical hardware was outside the test environment. |
| Visual review | Inspect the first ticket, Pause, and Settings at desktop size and the native pixel layout. | Revised ink is legible on the paper. Footer tips sit below the machine. The shared lever, switches, and ticket frame remain visible. |

Chrome and Firefox desktop runs covered selection, settings persistence, and the pause round trip. Chrome covered emulated touch and gamepad. No uncaught browser exceptions occurred during those successful runs. This check used local play.
