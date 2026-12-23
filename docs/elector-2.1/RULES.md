# Elector 2.1 rules (version 3)

The values live in `src/game/rules.ts`. The in-game wording is in `src/game/tips.ts`.

| | Standard | Quick |
|---|---|---|
| Length | Ends by the election call, round 24 at the latest | 8 rounds |
| Start / income a round | $400k–450k / $220k–300k by candidate | $500k / $220k–340k by candidate |
| Hold (small / medium / largest states) | 2 / 3 / 5 influence | 2 / 2 / 3 |
| Secure | 6 / 8 / 13 | 4 / 5 / 7 |
| First influence in a state | 3× price, until round 12 | 2× price |
| First visit | At most 2 influence, 3 in the largest | Same |
| Coalition pay a round | $0.4k per electoral vote in the group | $0.5k |
| Networks | Listed bonus × 1.5, with 4 influence and the lead | Same |

**The election call (Standard).** All 51 territories need influence from any campaign. After that, each round starts with a 50% chance that the election is called. That round is announced as final, then the vote follows. There is no minimum round. The call is certain at round 24, and also once one campaign's *secured* states are worth 270, because nothing can then change the result. Online, the server draws it. On one device it comes from a private seed, so reloading cannot redraw it. The Daily Race uses the date.

**Coalitions.** Held states only. You need more than 35% of the votes and more than anyone else. If a rival draws level, the current holder keeps it. Every coalition pays in full. There is no cap, no reduction for owning several, and no help for whoever is behind.

**Reserves.** Coalition pay can only be spent in that coalition's states, and is spent first. Lose the coalition and the whole unspent reserve is gone. Influence already bought stays.

**Order each round.** 1. Purchases are paid. 2. Collisions are settled and half the money returns to the wallet it came from. 3. Influence, holds and secures. 4. Coalition control. 5. Reserves of lost coalitions are forfeited. 6. Income.

**Collisions.** Finish level in a state and neither side moves. In a state nobody had entered, each keeps one influence.

**Undecided states.** On the night, a state nobody holds goes to the most influence there. Controlling a coalition it belongs to adds one, never more, and only if you have influence there. Ties go to more influence, then more votes held across that state's coalitions. Still level, nobody gets it. Seat order never matters.

**Three or four players.** If nobody reaches 270, last place drops out and their states pass on. When two remain, the most votes wins, even below 270.
