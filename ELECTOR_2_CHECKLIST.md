# Elector 2.0 implementation checklist

Branch `elector-2.0` (local only). No pushes, deployments, remote migrations or production changes.
Tick an item only when it has been done **and** checked. Record evidence beside it.

## Phases
- [x] 0a. Local branch and source-only checkpoint (`9e3bb2a`)
- [x] 0b. Baseline screenshots saved to `docs/elector-2/before/`
- [x] 1. Simulation harness extended; v1 baseline report reproducible by seed
- [x] 2. Election methods A–D compared; each rule change measured on its own
- [x] 3. Rules 2.0: versioning, calendar, carry, collisions, abilities, headlines, Quick Campaign, turn events
- [x] 4. Visual slice: map, state panel, race bar, HUD (screenshots critiqued and iterated)
- [x] 5. Bots rebuilt, blind to hidden plans; balance validated on held-out strategies and seeds
- [x] 6. Commit, recap, election night, results, audio
- [x] 7. Home, setup, candidates, medals, onboarding, career, daily, store, settings
- [x] 8. Multiplayer flow and rules version gate
- [x] 9. Performance, accessibility, dead code, docs
- [x] 10. Second review (two fix rounds), full test run, final reports

## The ten amendments
- [x] 1. 270 stays decisive; ties, unclaimed states and 4-player eliminations tested
- [x] 2. Unique named and drawn ability per candidate; counterplay; all archetypes free
- [x] 3. Attack Ads trialled and **removed**: comebacks fell from 28% to 23%
- [x] 4. Quick Campaign 5–8 minutes, balanced separately. Measured through the real interface at an assumed pace (7:17–7:27). **Not yet timed with people**
- [x] 5. Difficulty medals per candidate in candidate select and career
- [x] 6. Board slice validated before secondary screens
- [x] 7. War Room Table quality; `ELECTOR_2_ART_BRIEF.md` written
- [x] 8. Incremental experiments; separate validation strategies and seeds
- [x] 9. Existing work protected; checkpoint is source only
- [x] 10. Continue through every phase, including the second visual review

## Acceptance targets
| Target | Result |
|---|---|
| Map box ≥45% of screen at 844×390 | **Met.** 52%. (43% at 568×320, 42% on iPad) |
| No clipping at 568×320; targets ≥44px | **Met** on the screens reviewed and in the automated checks. Coalition chips in the state panel are 26–32px; Coalitions is also a full-size button |
| Every match ends; <30% of 2p matches need a runoff | **Met.** 0% need extra rounds |
| Last lead change ≥45% through | **Met.** 53% Full, 49% Quick (held-out scripts) |
| ≥4 strategies at 40–60%, none >65% | **Missed.** Margins wins 83–85% against other scripts |
| Candidates 42–58% | **Met** in Full (43–57%). **Missed** in Quick (35–65%) |
| Each bot tier beats the one below 65–85% | **Met** in Quick (68–79%). **Missed** in Full: 75%, 90%, 87% |
| No seat >3 points above fair share | **Met** for two players (49/51) |
| Mastery L5 vs L1 ≤60% | **Met.** 58% |
| Quick Campaign 5–8 min | **Met at a simulated typical pace** (7:27). Careful pace is 9:08 |
| Recap ≤6s, election night ≤20s, skippable | **Met.** Recap 4.3–5.4s in five rounds, election night 13.8s in one |
| Initial JS no larger than v1 | **Met.** 794 KB against 1,002 KB, measured before the last small fixes |

## Decisions log

- Attack Ads removed; full count with unclaimed states following neighbours chosen over runoffs. Reasons in `docs/elector-2/BALANCE.md`.
- Quick has its own candidate incomes and starting cash; its first version ran too long.

## Final checks
| Check | Result |
|---|---|
| Unit tests | 270 passed, 1 skipped |
| Lint, types, build, edge type check | Clean |
| `test:mobile-native` | 10 of 10 sizes |
| `check-game-presentation`, `test_vsbot_smoke` | Pass |
| Online, two clients | 13 of 13. Host disappears: 8 of 8. Real edge function, **stand-in database** |
| 4× CPU slowdown (desktop Chrome) | Map drag and zoom 17ms median frame, 33ms worst |
| Reduced motion | Nothing animates during a recap |
| iPhone 17 simulator | Builds and launches. Played round 1 to its recap; force-quit mid-turn and resumed |
| 31 screens with iPhone notch insets | Reviewed; five layout faults found and fixed |
| SQL on real Postgres, physical phones, Android | **Not done** |
