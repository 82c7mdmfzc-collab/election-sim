# Elector 2.1 checklist

All work is local on `elector-2.1`. No push, merge, deploy, upload or remote migration until the owner authorises it.

## Decisions
- 50% call once all 51 territories are entered, one final round, hard limit 24. No minimum round.
- Losing a coalition forfeits all of its unspent reserve. Refunds return first, then forfeiture.
- **Every coalition pays its full advertised income however many a campaign controls.** No caps, no diminishing returns, no catch-up mechanics.
- Collisions in an untouched state leave each campaign one influence, so collisions cannot keep the map from filling.
- Coalition control: more than 35% of the group's votes and strictly the most.
- Attack Ads stay out. Headlines are off by default.

## Phases
- [x] Baseline checks before any change
- [x] Rules V3 in the engine
- [x] V3 bots and simulator
- [x] Rules V3 unit tests (24)
- [x] Quick difficulty spread fixed (Hard beats Medium 75%)
- [ ] Final held-out simulations and balance report. Known concern: four-player candidate spread 16-39%
- [x] Store wiring: final round goes straight to the count
- [ ] Concealment in every screen
- [ ] Design system and prototype
- [ ] Board, election night, results
- [ ] Remaining screens, onboarding
- [ ] Online V3, prepared locally
- [ ] Artwork specification
- [ ] Full regression, visual checks, second critical review
- [ ] Deliverables

## Evidence
Raw simulation output: `docs/elector-2.1/sim/`.
