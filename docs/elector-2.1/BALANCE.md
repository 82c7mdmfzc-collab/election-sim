# Elector 2.1 balance report

**Everything here is bots playing bots.** It shows what the rules reward. It cannot show whether people enjoy it, how long they take, or how they play. Raw output is in [`sim/`](sim/). Each file's first line is the command that made it.

## In short

- **Coalitions and secured states now win elections.** In 2.0, every Quick winner and 19–75% of Standard winners held no coalition. Now it is 0–2%.
- **An early economic lead matters without deciding Standard.** The midpoint leader wins 43–67% of mirror games. In Quick it is 53–83%, which is too snowbally.
- **Stalling fails against bots that play to win** (0 of 24), but a table where all four refuse to finish reaches round 24.
- **Not solved:** four-player candidate balance, and how steeply Standard gets harder after Easy.

## Against the targets

| Measure | 2.0 | 2.1 | Target | |
|---|---|---|---|---|
| Winner held no coalition, Standard | 19–75% | 0–2% | ≤10% | Met |
| Winner held no coalition, Quick | 100% | 0–1% | ≤20% | Met |
| Winner secured nothing, Standard | 37% (Medium) | 0–9% | ≤10% | Met |
| Average length, Standard | 12 fixed | 13.3–15.5 rounds, Easy bots alone 19.7 | 13–19 | Met, except Easy v Easy |
| Reached round 24 | n/a | 0%, Easy v Easy 13% | ≤3% | **Missed for Easy v Easy** |
| Midpoint coalition leader wins, Standard | n/a | 2p 64–67%, 3p 53–55%, 4p 43–54% | ≤65% | **Just missed with two players** |
| The same, Quick | n/a | 53–83% | none set | High |
| Comebacks, Standard | n/a | 30–56% | ≥25% | Met |
| Comebacks, Quick | n/a | 12–38% | none set | Low on Hard |
| Lower difficulty beats the next, Standard | 10–13% | 2%, 19%, 20% | 20–35% | **Easy to Medium is steep** |
| The same, Quick | | 12%, 27%, 13% | 20–35% | **Missed twice** |
| Two-player candidates, Standard | | 41–58% | 44–56% | **Narrowly missed on Hard** |
| Two-player candidates, Quick | 35–65% | 36–57% | 44–56% | **Missed: Washington 36%** |
| Seats | | Two players within 3 points. Four players 14–31% on 120 games | ±3 | Noise at this sample size, not proven |
| Unseen scripts v Medium / Hard, Standard | | 0–4% / 0% | none set | Bots handle them |
| Best tuning script v the other scripts | 83–85% | 81% | ≤65% | **Missed**, though it wins 8% v Medium and 0% v Hard |

"Midpoint" is worked out afterwards from each game's own length. A comeback is a win by a campaign that was not ahead at that point.

## Coalition income is always paid in full

No simulation or shipped rule reduces pay for owning several coalitions. Balance came from payouts, thresholds, state prices and bot behaviour. One test lowered Quick's pay from $0.5k to $0.4k and $0.3k per vote: the midpoint leader's win rate fell only from 80% to 78% and 74%, while games reaching 270 fell from 96% to 91% and 79%. The full rate stayed.

## Reserve losses and economic attacks

| Per game | Coalitions lost | With money in reserve | Average lost |
|---|---|---|---|
| Standard, 2 players, Medium / Hard | 5.6 / 5.0 | 3.4 / 3.1 | $40k / $37k |
| Standard, 4 players, Medium / Hard | 3.9 / 3.5 | 2.8 / 2.4 | $35k / $28k |
| Standard, 2 players, Easy | 18.0 | 13.2 | $75k |
| Quick, 2 players, Medium / Hard | 2.7 / 2.0 | 1.8 / 1.3 | $47k |

Attacks on income succeed several times a game. Easy leaves far more in its reserves than the others, so breaking its coalitions pays most. First coalitions arrive around round 4 to 5 in Standard and round 2 in Quick. Networks repay in 6 to 8 rounds. They provide 9–21% of Standard income and almost none in Quick, where they are too slow.

## Election timing

- In two-player Standard the map fills around round 13 and the vote follows about two rounds later. Nine games in ten end by round 18.
- Rushing to fill the map against three Hard bots wins 4%.
- Two stallers reach round 24 in 21% of games, four stallers in 79%. Four players who only defend always do. The limit resolves it.
- **One exception to the 50% rule was added late.** In a played-through game, one side had already secured far more than 270, yet five rounds passed with nothing left to decide. Securing 270 now makes the next round the last. It does not change who wins.

## Difficulty

`src/game/sim/novice.ts` plays like someone new who does only what the screen suggests. It beat the first version of Easy 12% of the time in Standard. Easy was softened until it won about 38% in Standard and 47% in Quick. The cost is the steep step to Medium, where the same script wins about 2–7%. Weakening Medium did not close it, because small differences compound over 15 rounds. Real newcomers should beat this script, but only playtests can show it.

Bots receive no hidden information, no extra money and no private seed. Tests enforce this.

## Candidates

Four-player random tables, 600 games, where 25% is even:

| | Tooley | Trump | Harris | Lincoln | Biden | Reagan | Washington | Starmer | Farage | Kennedy |
|---|---|---|---|---|---|---|---|---|---|---|
| Standard | 19 | 25 | 33 | 15 | 20 | **39** | 14 | 29 | **37** | 22 |
| Quick | 23 | 22 | 24 | 21 | 24 | **36** | 30 | 18 | 25 | 26 |

Reagan and Farage, who share cheap southern states, do best at full tables. Income alone cannot fix both table sizes: raising Washington for four players would make Washington too strong with two. The next step is to change individual perks, which people have paid for, so that decision is the owner's.

## What was tested

Mirrors: 240 games with two players, 120 with three or four. Difficulty: 200 each. Candidates: 1,350 per difficulty, on seeds not used for tuning. Held-out scripts and stalling: 24 each, so treat those as rough. The older script-against-script files (`standard-dev.txt`, `standard-heldout-field.txt`) predate the final incomes.
