# Elector 2.0 balance report

All figures come from `src/game/sim` (never shipped), run with `node scripts/e2/lab.mjs <experiment> [games]`.
Matches are bot or script against bot or script. They show how the rules behave, not how people will play.
At n=600 the margin of error is about ±4 points; at n=150 about ±8.

## Before and after

| Measure | 1.2.1 | 2.0 Standard | 2.0 Quick | Target |
|---|---|---|---|---|
| Rounds, even two-player match | median 27 | 12, fixed | 8, fixed | visible end |
| Elections that decided nothing, per match | 7.5 average (Hard v Hard) | 0 | 0 | never loops |
| Two-player matches won at 270 on the first count | 48% | 99% | 99% | most |
| Last change of lead, share of match (held-out scripts) | 25% | 53% | 49% | 45%+ |
| Winner was behind two thirds through (held-out scripts) | not measured | 36% | 38% | – |
| Candidate win rates, standard stats | 11–74% | 43–57% | 35–65% | 42–58% |
| Mastery level 5 against level 1 | 72–82% | 58% | same bonuses | 60% or less |
| Seat advantage, two players | – | 49/51 | 49/51 | within 3 |
| Impossible against Hard | 67% | 87% | 68% | 65–85% |

"Held-out" means scripts and seeds that were written separately and never used for tuning.

## Targets missed
- **Quick candidates.** 35–65% rather than 42–58%. Averaged over Medium and Hard bots every candidate is 46–54%,
  but the two bots disagree about who is strong, so income alone cannot close it. Before tuning it was 14–86%.
- **Standard, Hard against Medium: 90%** (target ceiling 85%). **Impossible against Hard: 87%.**
- **One held-out script, "margins", wins 83% (85% in Quick)** against the other scripts; "surge" wins 79% in Quick.
  Margins attacks and defends close states. It loses 70/30 to the Medium bot and 98/2 to Hard, so it is the best simple
  habit rather than a strategy that beats good play. Worth watching with real players.
- **Three or more players rarely reach 270 on the first count** (Hard bots: 71% with three, 8% with four, Standard).
  The last-placed campaign's states then pass to the next-strongest campaign there until someone has 270.

## Election method
Two players, n=400 per method.

| Method | Won at 270 first time | Needed extra rounds |
|---|---|---|
| 1.2.1 dice | 48% | 52% |
| A. Plurality runoff | 42% | 59% |
| B. Full count | 42% | 0% |
| C. Battleground runoff | – | 100% |
| A with carry needed for votes | – | 91% end on plurality |
| **E. Full count, unclaimed states follow their neighbours** | **99%** | **0%** |

Unclaimed states were the reason 270 was missed. Under E an unclaimed state goes with the neighbours around it.
With three or four players the last-placed campaign is eliminated and its states pass on, then the count repeats.
A tie in a state goes to whoever got there first; a tied election goes to states led, then influence, then who reached
the total first. Seat order never decides.

## One rule at a time
n=600 each, on top of the chosen election. Baseline: last lead change 39%, comebacks 22%, margin 174.

| Change | Result | Verdict |
|---|---|---|
| Count coalitions by lead alone | Leader snowballs | Rejected |
| Half refund on collisions | Neutral | Kept, for fairness |
| Shorter tracks (6/8/12) | Last lead 45%, comebacks 29%, margin 136 | Kept |
| Signature abilities | Neutral overall | Kept |
| Headlines | Neutral overall | Kept, for variety |
| **Attack Ads** | **Comebacks fell 28% to 23%, spreading wide rose to 72%** | **Removed** |

## Bots
Win rate of the stronger bot. n=800 per pairing (Standard), 600 (Quick).

| Pairing | Standard | Quick |
|---|---|---|
| Easy v aimless play | 70% | 71% (n=150) |
| Medium v Easy | 75% | 71% |
| Hard v Medium | 90% | 79% |
| Impossible v Hard | 87% | 68% |

Bots receive a view of the game with hidden plans removed. A type and a test enforce it.

## Candidates
Fresh seeds, everyone at standard stats. Standard n=4,500 (Medium) and 3,600 (Hard); Quick n=2,700 each.

| Candidate | Std Medium | Std Hard | Quick Medium | Quick Hard |
|---|---|---|---|---|
| Tooley | 51 | 52 | 58 | 49 |
| Trump | 48 | 49 | 57 | 43 |
| Harris | 43 | 55 | 40 | 61 |
| Lincoln | 53 | 47 | 59 | 38 |
| Biden | 46 | 57 | 43 | 48 |
| Reagan | 49 | 46 | 35 | 64 |
| Washington | 53 | 43 | 65 | 38 |
| Starmer | 46 | 57 | 49 | 41 |
| Farage | 57 | 45 | 42 | 65 |
| Kennedy | 53 | 50 | 51 | 53 |

Using an ability against the same Hard bot that never uses its own (n=100 each, so ±10): 40–62%. Bots use Safe Passage
(Washington 40%, Lincoln 45%) poorly.

## Quick Campaign
Its first version (8 rounds, cash ×1.6, income ×1.8) took **9:50** at a typical pace, too long. The cost was about 14
places to weigh each round. Seven-round versions were shorter but settled early (last lead change 30–48%). The version
that ships keeps 8 rounds with cash ×1.2 and income ×1.0, about 9 places a round, with its own candidate incomes.

### Measured time
`node scripts/e2/playtime.mjs` plays whole campaigns through the real interface with every recap and election night
unskipped. It clicks at a stated reading pace, so **these are simulated players, not people.** No human has been timed yet.

| Mode | Pace | Rivals | Time |
|---|---|---|---|
| Quick | Brisk (4 s a round, 1.6 s a state) | 1 | 4:32 |
| Quick | Typical (9 s, 3 s) | 1 | **7:27** |
| Quick | Typical | 3 | **7:17** |
| Quick | Careful (16 s, 4.5 s) | 1 | 9:08 |
| Full | Typical | 1 | 9:42 |

Quick meets the 5–8 minute target at a typical pace. A careful player will run about a minute over. Full is only about
two minutes longer at the same pace, because its rounds hold fewer decisions.
