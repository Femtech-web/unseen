# Playtesting (gate F6)

The game (`apps/web`) has three ways to play:
- the guided first hunt, scripted and instant;
- practice, with the same rules in the browser;
- live hunts on Sepolia, with real waits and a guest key funded by the gas drip.

Rounds before 2026-11-29 used the plaintext prototype, which simulated Sepolia's waits.

```
pnpm --filter @blackops/web dev    # http://localhost:5178
```

## Round 2: fresh players on phones (protocol, 2026-12-11)

People who have never seen Unseen, on their own phones, with no explanation. Watch them in person or ask for a screen
recording; polite ratings matter less than what they do.

**Send only this:** "Try this little game and tell me honestly what you think: https://unseen-seven-azure.vercel.app/?playtest=1"

`?playtest=1` turns on playtest mode in that browser, which remembers it: the full feedback form, Getaway's questions
and **Copy my results** appear. Nothing about the game, the contracts or who may decrypt what changes, and every
player's browser records its turns and waits the same way. `?playtest=0` turns it off. Players without it see only a
small **Give feedback** link, which opens a prefilled GitHub issue.

**Solo Hunt (each person, about 10 minutes)**

1. Say nothing. Note the **first moment of confusion**: the first tap that did nothing, or a pause over 5 seconds.
2. Note whether they **finish the guided hunt** without help.
3. After their first live hunt, ask one question: **"What is the difference between Step and Net?"** (the in-game
   form asks it too).
4. Note whether they **start another hunt without being asked**.
5. Ask: **"Did the waiting make you want to stop?"** Note if they looked away or switched apps during a turn.
6. Ask them to tap **Copy my results** at the bottom and paste it to you. It holds every turn's thinking time, every
   network wait (where the time went), whether the guided hunt was finished, voluntary replays and the feedback form.

**Getaway (two people in different places)**

1. Send person A https://unseen-seven-azure.vercel.app/getaway?playtest=1 and: "Hide from B." Note whether A plans,
   seals and shares **without help**. A's challenge link carries playtest mode to B.
2. B gets only A's message and link. Note whether B **starts hunting without help** and finishes the chase.
3. Both answer the questions at the end and tap **Copy my answers** (the network waits come with them).

**Record one row per person**

| Person | Phone | Crypto user? | First confusion | Finished the guided hunt | Step vs Net, in their words | Played again unasked | Waiting comment | Fun (1–5) |
|---|---|---|---|---|---|---|---|---|

**Pass (round 2):** 4 of 5 finish the guided hunt unaided; 4 of 5 explain Step versus Net correctly; at least half
play again unasked; every Getaway pair creates, shares, plays and finishes a chase without help. The first live hunt
should be won 30–70% of the time. Internal testing by the team does not count.

## Human sessions (you, then anyone you can get)

*History: this protocol was written for the November plaintext prototype, whose speed profiles no longer exist.*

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
| 2026-11-22 | AI first-time player (mouse) | 2 of 3 hunts won and replayed voluntarily. First scan always COLD; dead COLD streaks slow on Sepolia; rules unclear: a turn is move then act, distance goes through buildings, the net misses diagonals; the help modal could not be closed | **Fixed:** rules v2 (four bands, 8 turns), plan while waiting, clearer intro, closable help, best-chance line, replay labels |
| 2026-11-22 | AI screen-reader player (rerun, rules v2) | Keyboard play works end to end and every result is announced in words. Gaps: (1) focus drops after Scan/Net, at hunt end, and when the feedback form opens or saves; (2) no text alternative to the fog (possible spots, dead ends); (3) turn and nets counters are not announced, and an escape is never announced; (4) keyboard keys are not explained and the wording mixes "streets" and "squares"; (5) replay cannot be paused, share text is emoji-only, rating radios unnamed | Found on the old prototype. The app has been rebuilt since: (3) the nets counter is labelled and the board has rows for screen readers, but the rest has **not been re-tested with a screen reader** (2026-12-12) |
| 2026-11-22 | Same | Frozen browser on the footer select, ~15 s turns on Instant, settings not kept after reload | Likely tool artifacts (headless select popup, background timer throttling); settings persistence to re-check |
| 2026-11-23 | **Owner playtest** (2 hunts on Hot & Cold, level 1, realistic delays; earlier sessions on the old UI) | Old UI: 56–94 s before the first move, nets thrown blindly at the start, confusion. New UI: 2–12 s per decision (the tap was understood), both hunts escaped. Hunt 2 heard **HOT three turns running and never threw a net** (2 nets unused). Grid codes ("C3", "F5") meant nothing on screen; the difference between the two actions was unclear | **Fixed:** stepping onto the square finds it (hot-and-cold's natural rule; simulated balance unchanged); the net button pulses on HOT; choices renamed "Step & listen" (get a clue, land on it to find it) and "Throw net" (5 squares, no clue); grid codes removed from the screen; the glow is a plain "can still be here" set |
| 2026-11-23 | **Owner playtest 2** (new UI, 1 complete hunt, level 1, realistic delays) | **Caught on turn 8** with a net placed correctly from a WARM clue. Turns 1–4 all read COLD. Turn 5: a net on the square that had just read COLD, where it could not be. Waiting was 61% of the hunt (100 s of 165 s). Form: fun 3, clarity 4, pace 3; "clearer now, I think, since I have played it for quite some time" | The owner has learned the game, so is no longer a fresh tester; the next signal must come from new players. Candidates, not built: grey the net preview when no glowing square is under it; pace is the main fun risk |
| 2026-11-23 | **Outside testers A–C** (first round; all on phones; no explanation given) | **A (Android):** 3 level-1 hunts over two sessions, won 2, lost the first. First hunt: 8 COLD clues walking up the left edge, never following the glow; one net thrown where it could not be. Form: fun 4/4, clarity 1/2, pace 2/1. Said "felt like solving a puzzle", understood it on the 2nd try, would "definitely" play again, and asked for a short demo. **B (iPhone):** 6 hunts in 13 minutes; level 1 won 1 of 2 (lost the first), level 2 won 1 of 3. Said "puzzle", the start was confusing, the waits uncomfortable; would not play tomorrow because "the gap between level 1 and 2 is too much". **C:** "tried 3 times, still doesn't understand". Across everyone, 3 of 6 nets were thrown where it could not be | **F6:** retention passes (3/3 played again unprompted); comprehension fails (at most 1/3 understood turn 1, 0/2 won a first hunt). Next: an interactive first hunt, a net guard, and a middle level where the courier only runs when it hears you (89% for careful play, between 100% and 73%; [`reactive-courier-experiment.ts`](../scripts/sim/reactive-courier-experiment.ts)) |
