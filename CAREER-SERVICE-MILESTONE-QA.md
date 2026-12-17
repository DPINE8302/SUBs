# Career first-service milestone, not a game win

Reproduce with `node --experimental-strip-types --test tests/career-service-milestone.test.mjs`. A real seeded Bangkok Career worker loads packaged mapped demand. The test pauses at 07:13:12 and restores the exact saved clock, −$2,532,925.88 balance, and pending cost accumulator in another worker without touching owner storage. At 07:23:12, the reopened session reaches 90 delivered riders, with $98,550 in actual fares and the bank still −$2,457,248.51.

The same app renderer formerly said **CHALLENGE COMPLETE** above *Commuter service achieved*. The rider milestone was genuine, but it is not a Career win, a requirement to leave debt, or a cash event. Career now shows **SERVICE MILESTONE**. The shared threshold is still 50 delivered riders in the current session, and the progress and detail remain as before. At 49, the completed label does not appear. Ordinary Sandbox keeps its existing completion label. Rush Hour and the Airport Rail Link historical replay keep their own result panels and scoring.

This commit changes only the Career copy and tests it using the actual renderer with stub DOM elements fed real simulation data. It does not change cash calculation, debt, fares, hourly report scope, objectives, saved data, hosting, or shared previews. No visual browser capture was made.

The standalone reproduction, TypeScript, all 337 tests (including Rush and historical replay cases), and the production build passed on `0a321da` plus the copy change.
