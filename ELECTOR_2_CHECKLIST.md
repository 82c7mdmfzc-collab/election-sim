# Elector 2.0 implementation checklist

Branch `elector-2.0` (local only). No pushes, deployments, remote migrations or production changes.
Tick an item only when it has been done **and** checked. Record evidence beside it.

## Phases
- [x] 0a. Local branch and source-only checkpoint (`9e3bb2a`)
- [ ] 0b. Baseline screenshots saved to `docs/elector-2/before/`
- [ ] 1. Simulation harness extended; v1 baseline report reproducible by seed
- [ ] 2. Election methods A–D compared; each rule change measured on its own
- [ ] 3. Rules 2.0: versioning, calendar, carry, collisions, abilities, headlines, Quick Campaign, turn events
- [ ] 4. Visual slice: map, state panel, race bar, HUD (screenshots critiqued and iterated)
- [ ] 5. Bots rebuilt, blind to hidden plans; balance validated on held-out strategies and seeds
- [ ] 6. Commit, recap, election night, results, audio
- [ ] 7. Home, setup, candidates, medals, onboarding, career, daily, store, settings
- [ ] 8. Multiplayer flow and rules version gate
- [ ] 9. Performance, accessibility, dead code, docs
- [ ] 10. Second review (two fix rounds), full test run, final reports

## The ten amendments
- [ ] 1. 270 stays decisive; ties, unclaimed states and 4-player eliminations tested
- [ ] 2. Unique named and drawn ability per candidate; counterplay; all archetypes free
- [ ] 3. Attack Ads trialled; kept, redesigned or removed on evidence
- [ ] 4. Quick Campaign 5–8 minutes, measured in real play, balanced separately
- [ ] 5. Difficulty medals per candidate in candidate select and career
- [ ] 6. Board slice validated before secondary screens
- [ ] 7. War Room Table quality; `ELECTOR_2_ART_BRIEF.md` written
- [ ] 8. Incremental experiments; separate validation strategies and seeds
- [x] 9. Existing work protected; checkpoint is source only
- [ ] 10. Continue through every phase, including the second visual review

## Acceptance targets
| Target | Result |
|---|---|
| Map box ≥45% of screen at 844×390 | |
| No clipping at 568×320; targets ≥44px | |
| Every match ends; <30% of 2p matches need a runoff | |
| Last lead change ≥45% through | |
| ≥4 strategies at 40–60%, none >65% | |
| Candidates 42–58% | |
| Each bot tier beats the one below 65–85% | |
| No seat >3 points above fair share | |
| Mastery L5 vs L1 ≤60% | |
| Quick Campaign 5–8 min | |
| Recap ≤6s, election night ≤20s, skippable | |
| Initial JS no larger than v1 | |

## Decisions log
