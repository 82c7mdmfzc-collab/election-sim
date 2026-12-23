# Elector 2.1 checklist

All work is local on `elector-2.1`. No push, merge, deploy, upload or remote migration until the owner authorises it.

## Decisions
- 50% call once all 51 territories are entered, one final round, hard limit 24. No minimum round.
- Losing a coalition forfeits all of its unspent reserve. Refunds return first, then forfeiture.
- **Every coalition pays its full advertised income however many a campaign controls.** No caps, no diminishing returns, no catch-up mechanics.
- Collisions in an untouched state leave each campaign one influence, so collisions cannot keep the map from filling.
- Coalition control: more than 35% of the group's votes and the most. If a rival draws level, the holder keeps it.
- Securing 270 votes makes the next Standard round the last: nothing can change after that.
- Attack Ads stay out. Headlines are off by default.

## Phases
- [x] Baseline checks before any change
- [x] Rules V3 in the engine
- [x] V3 bots and simulator
- [x] Rules V3 unit tests (24)
- [x] Quick difficulty spread fixed (Hard beats Medium 75%)
- [x] Final held-out simulations and [balance report](docs/elector-2.1/BALANCE.md). Missed targets are listed there
- [x] Store wiring: final round goes straight to the count
- [x] Concealment in every screen (24 checks)
- [x] Design system and prototype, with critique
- [x] Board, election night, results
- [x] Remaining screens, onboarding
- [x] Online V3, prepared and tested locally. Staging not done
- [x] [Artwork specification](docs/elector-2.1/ART_SPEC.md)
- [x] Full regression, visual checks, second critical review
- [x] Native iOS build run in the simulator (iPhone 17): play, save, reopen, and resuming a 2.0 campaign
- [x] New app icon in every app
- [x] Deliverables: [changelog](docs/elector-2.1/CHANGELOG.md), [rules](docs/elector-2.1/RULES.md), [release steps](docs/elector-2.1/RELEASE.md)

## Not done, and needs the owner
- Physical devices, staging backend, and playtests with people
- Ten new portraits
- Decisions: version number, when to deploy

## Evidence
Raw simulation output: `docs/elector-2.1/sim/`.
