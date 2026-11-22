# Playtesting (gate F6)

The prototype (`apps/prototype`) plays the exact rules from `packages/rules`. The courier lives in browser memory, and turns wait with Sepolia-shaped delays. It is the cheapest honest way to learn whether the game is fun before the onchain client exists.

```
pnpm --filter @blackops/prototype dev    # http://localhost:5178
```

## Human sessions (you, then anyone you can get)

1. Give no explanation. Let the first screen do the work, and note the first moment of hesitation.
2. Three hunts on **Sepolia, optimized**, then one on **Instant**. Pacing feedback is only valid on the realistic profile.
3. Watch for:
   - Did they scan before netting?
   - Did they use the fog?
   - Did they react to the replay?
   - Did they press **Hunt again** without being asked?
4. After the session: **Export playtest data** (bottom of the page) saves a JSON file with every turn's thinking time, waits, outcomes, voluntary replays and the 30-second feedback form. Put the file in `research/playtests/` (git-ignored).

**Pass (F6):** across 6+ hunts by different people:
- turn 1 played without help;
- 5/6 finish a hunt;
- 4/6 start another unprompted;
- a first-hunt capture rate between 30 and 70%.

## AI sessions (they find friction, not fun)

Two AI playtesters run with no design knowledge and no source access:

| Tester | Plays with | Finds |
|---|---|---|
| First-time player | Mouse and screenshots, fog on, one hunt on realistic delays | Misunderstood rules, confusing moments, pacing, end-screen pull |
| Screen-reader player | Accessibility tree and keyboard only, fog off | Unreachable controls, missing announcements, colour-only meaning |

They cannot tell us whether a human finds the game fun. They reliably find rule misunderstandings, dead ends, bugs and accessibility gaps, which is what costs real testers' patience.

`window.blackops` (view, play, newHunt, rules) lets scripted or LLM players run many hunts. It exposes only what a player sees, and the courier's trail only once a hunt is over.

## Findings log

| Date | Source | Finding | Status |
|---|---|---|---|
| 2026-11-22 | AI screen-reader tester (stopped early by an API session limit) | "Space auto-scans." Cause: `agent-browser press Space` sends an `s` key event (verified with a key-event log), and `s` is the scan shortcut. A real Space only selects. Shortcuts fire only while focus is inside the board (WCAG 2.1.4) | Tool artifact; not a game bug |
| 2026-11-22 | Same, reproduced by hand | After "Start the hunt", focus lands on the page body. The first Tab reaches "How to play", and activating it reopens the intro | **Bug:** move focus to the hunter's cell on start and on every new hunt |
| 2026-11-22 | AI first-time player (3 hunts: 2 caught, 1 escaped) | Every first scan read COLD; 7 COLD answers in a row "felt like a slog" on Sepolia waits | **Fixed (rules v2):** four bands (COOL 4–5), 8 turns. Simulated COLD share dropped from 71% to 43% of scans |
| 2026-11-22 | Same | The board was frozen during waits | **Fixed:** plan your next street while the turn confirms; it opens preselected |
| 2026-11-22 | Same | It misread the turn structure, the distance metric and the net shape (no diagonals); the herding tip appeared only after a loss | **Fixed:** numbered 1 · Move / 2 · Scan or Net cards, "straight through buildings", a "+ shape" net, the herding tip during play |
| 2026-11-22 | Same | "How to play" could not be closed and its button was mislabeled | **Fixed:** ×, Esc and click-outside; "Back to the hunt" mid-game |
| 2026-11-22 | Same | The scan circle misled; labels hid each other; "0% chance" places were counted | **Fixed:** circle removed; latest stamp per cell; all trail visits shown; "under 1%" |
| 2026-11-22 | Same | The replay was ambiguous and ranks were unexplained | **Fixed:** "Start" and "After turn N" labels, "(held still)" and "(netted)"; a rank legend; "Your best chance: turn 9, a net at G4" |
| 2026-11-22 | Same | It hunted again after quick wins on Instant, but not after the slow loss | Signal to watch in human sessions |
