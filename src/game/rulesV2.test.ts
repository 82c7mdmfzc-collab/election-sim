import { describe, expect, it } from 'vitest';
import { CANDIDATE_MAP, CANDIDATES } from './candidates';
import { ABILITIES, ARCHETYPES } from './abilities';
import { followNeighbours, fullCount, resolveElection, resolveTurn, rollElection, tallyElectoralVotes } from './engine';
import { headlineOn } from './headlines';
import { buildPlan, planModifiers, quoteMove } from './plan';
import { rulesFor, roundsToElection, secureAt, stampRules, type CampaignMode } from './rules';
import { ALL_STATES, STATE_MAP, createInitialGameState } from './statesData';
import { planBotTurnV2, toBotView } from './botV2';
import { mulberry32 } from './sim/runGame';
import type { GameState, PurchaseIntent } from './types';

function match(ids: string[], mode: CampaignMode = 'standard', seed = 5): GameState {
  const s = stampRules(createInitialGameState(ids.map((i) => CANDIDATE_MAP[i])), mode, seed);
  s.players.forEach((p) => { p.nationalCash = 5000; });
  return s;
}
const give = (s: GameState, id: string, states: string[], level = 4, seq = 1) => {
  for (const x of states) { s.rungs[x][id] = level; s.reachSeq[x][id] = seq; }
};
const buy = (targetId: string, rungs: number): PurchaseIntent => ({ kind: 'state', targetId, rungs });
const use = (targetId = ''): PurchaseIntent => ({ kind: 'ability', targetId, rungs: 0 });
function play(s: GameState, plans: Record<string, PurchaseIntent[]>) {
  const pending = Object.fromEntries(s.players.map((p) => {
    const b = buildPlan(s, p.id, plans[p.id] ?? [], true);
    expect(b.error, p.id).toBeUndefined();
    return [p.id, b.pending];
  }));
  return { ...resolveTurn(s, pending), pending };
}
const evOf = (states: string[]) => states.reduce((a, x) => a + STATE_MAP[x].electoralVotes, 0);

describe('Election Day', () => {
  it('is on the calendar and never before it', () => {
    const s = match(['tooley', 'trump']);
    expect(rollElection({ ...s, turn: 11 }, () => 0)).toBe(false);
    expect(rollElection({ ...s, turn: 12 }, () => 1)).toBe(true);
    expect(roundsToElection({ ...s, turn: 12 })).toBe(1);
    expect(roundsToElection(match(['tooley', 'trump'], 'quick'))).toBe(8);
  });

  it('comes early when 270 votes are secured', () => {
    const s = match(['tooley', 'trump']);
    let ev = 0;
    for (const x of [...ALL_STATES].sort((a, b) => b.electoralVotes - a.electoralVotes)) {
      if (ev >= 270) break;
      s.securedBy[x.id] = 'tooley'; s.rungs[x.id].tooley = secureAt(s, x); ev += x.electoralVotes;
    }
    expect(play(s, {}).state.electionScheduled).toBe(true);
  });
});

describe('the count', () => {
  it('sends unclaimed states to their neighbours, ring by ring', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'tooley', ['CA']);
    const r = fullCount(s);
    expect(r.winner).toBe('tooley');
    expect(r.evByPlayer.tooley).toBe(538); // one island of influence spreads to the whole map
  });

  it('leaves a state uncalled when its neighbours split evenly', () => {
    const leaders: Record<string, string | null> = Object.fromEntries(ALL_STATES.map((x) => [x.id, 'a']));
    leaders.ME = null; leaders.NH = null; leaders.MA = 'a'; leaders.VT = null;
    leaders.NY = 'b'; leaders.CT = 'a';
    const ev = { a: 0, b: 0 };
    followNeighbours(ev, leaders);
    expect(leaders.VT).toBe('b'); // NY 28 beats MA 11
    leaders.RI = null; leaders.CT = 'a'; leaders.MA = 'b';
    const even: Record<string, string | null> = { ...leaders, WA: null, OR: 'a', ID: 'b' };
    followNeighbours(ev, even);
    expect(even.WA).toBe('a'); // OR 8 beats ID 4
    const split: Record<string, string | null> = { ...leaders, SC: null, GA: 'a', NC: 'b' };
    followNeighbours(ev, split);
    expect(split.SC).toBeNull(); // GA 16 v NC 16
  });

  it('settles 269 each by states, then influence, then who got there first, then a seeded draw', () => {
    const s = match(['tooley', 'trump']);
    // Partition the map into two halves of 269.
    const target = 269;
    const order = [...ALL_STATES].sort((a, b) => b.electoralVotes - a.electoralVotes);
    const reach: (string[] | null)[] = Array(target + 1).fill(null); reach[0] = [];
    for (const x of order) for (let v = target; v >= x.electoralVotes; v--) if (!reach[v] && reach[v - x.electoralVotes]) reach[v] = [...reach[v - x.electoralVotes]!, x.id];
    const a = reach[target]!;
    const b = order.map((x) => x.id).filter((x) => !a.includes(x));
    expect(evOf(a)).toBe(269); expect(evOf(b)).toBe(269);
    give(s, 'tooley', a); give(s, 'trump', b);
    const r = fullCount(s);
    expect(r.decidedBy).toBe('tiebreak');
    expect(r.tiebreak).toBe(a.length === b.length ? 'influence' : 'states');
    expect(r.winner).toBe(a.length > b.length ? 'tooley' : 'trump');
  });

  it('breaks full ties the same way whatever the seat order', () => {
    // Two one-state campaigns, equal in everything the first two tests look at.
    const make = (ids: string[]) => {
      const s = match(ids, 'standard', 77);
      s.rulesOverride = { unclaimedFollow: false };
      give(s, 'tooley', ['PA']); give(s, 'trump', ['IL']); // 19 votes each
      return s;
    };
    const one = fullCount(make(['tooley', 'trump']));
    const two = fullCount(make(['trump', 'tooley']));
    expect(one.tiebreak).toBe('draw');
    expect(one.winner).toBe(two.winner);
    const early = make(['tooley', 'trump']);
    early.evReached = { tooley: { ev: 19, round: 9 }, trump: { ev: 19, round: 4 } };
    expect(fullCount(early)).toMatchObject({ winner: 'trump', tiebreak: 'earliest' });
  });

  it('transfers last place state by state until someone has 270 (four campaigns)', () => {
    const s = match(['tooley', 'trump', 'harris', 'lincoln']);
    give(s, 'tooley', ['CA', 'WA', 'OR', 'NV', 'AZ', 'NM', 'CO', 'UT']);
    give(s, 'trump', ['TX', 'OK', 'LA', 'AR', 'MS', 'AL', 'TN', 'KY', 'MO', 'KS']);
    give(s, 'harris', ['NY', 'NJ', 'PA', 'MA', 'CT', 'MD', 'VA', 'IL', 'MN']);
    give(s, 'lincoln', ['OH', 'IN']);
    s.rungs.OH.harris = 2; s.reachSeq.OH.harris = 1;
    s.securedBy.IN = 'lincoln'; s.rungs.IN.trump = 1; s.reachSeq.IN.trump = 1;
    const r = fullCount(s);
    expect(r.stages![0].eliminated).toBe('lincoln');
    expect(r.stages![1].stateLeaders.OH).toBe('harris');
    expect(r.stages![1].stateLeaders.IN).toBe('trump'); // a secured state passes on too
    expect(r.winner).toBeTruthy();
    expect(r.evByPlayer[r.winner!]).toBeGreaterThanOrEqual(270);
    expect(resolveElection(s).type).toBe('winner'); // never replays
  });

  it('leaves a dead heat reached in the same round to the neighbours', () => {
    const s = match(['tooley', 'trump', 'harris']);
    give(s, 'tooley', ['OH'], 2, 3); give(s, 'trump', ['OH'], 2, 3);
    expect(tallyElectoralVotes(s).stateLeaders.OH).toBeNull();
  });

  it('gives the higher total the win when a lowered line lets two campaigns qualify', () => {
    const s = match(['tooley', 'trump']);
    s.modifiers = { winThreshold: 100 };
    give(s, 'tooley', ['CA', 'TX', 'FL']); give(s, 'trump', ['NY', 'PA', 'IL', 'OH', 'GA', 'NC', 'MI', 'NJ']);
    const t = tallyElectoralVotes(s);
    expect(t.winner).toBe(t.evByPlayer.tooley > t.evByPlayer.trump ? 'tooley' : 'trump');
  });
});

describe('collisions', () => {
  it('stops both at a tie for the lead and returns half to the wallets that paid', () => {
    const s = match(['tooley', 'trump']);
    s.players[0].groupWallets['Swing States'] = 20;
    const { state, report, pending } = play(s, { tooley: [buy('OH', 2)], trump: [buy('OH', 2)] });
    expect(state.rungs.OH).toMatchObject({ tooley: 0, trump: 0 });
    const paid = pending.tooley[0].walletDraw.find((d) => d.wallet === 'Swing States')!.amount;
    expect(paid).toBe(20);
    expect(state.players[0].groupWallets['Swing States']).toBe(10);
    expect(report.events!.some((e) => e.type === 'clash' && e.targetId === 'OH')).toBe(true);
  });

  it('does not punish a tie behind someone else', () => {
    const s = match(['tooley', 'trump', 'harris']);
    give(s, 'harris', ['OH'], 5);
    const { state } = play(s, { tooley: [buy('OH', 2)], trump: [buy('OH', 2)] });
    expect(state.rungs.OH).toMatchObject({ tooley: 2, trump: 2, harris: 5 });
  });
});

describe('signature abilities', () => {
  it('gives all ten candidates a unique name, and the free five every archetype', () => {
    expect(new Set(CANDIDATES.map((c) => ABILITIES[c.id].name)).size).toBe(CANDIDATES.length);
    const free = CANDIDATES.filter((c) => c.unlockCost === 0).map((c) => ABILITIES[c.id].archetype);
    expect(new Set(free)).toEqual(new Set(Object.keys(ARCHETYPES)));
  });

  it('Rally discounts only its own state, only this round', () => {
    const s = match(['trump', 'tooley']);
    const price = (i: PurchaseIntent[]) => buildPlan(s, 'trump', i, true).pending.filter((p) => p.kind === 'state').map((p) => p.cost);
    const [plain] = price([buy('GA', 2)]);
    const [rallied, other] = price([use('GA'), buy('GA', 2), buy('NC', 1)]);
    expect(rallied).toBeLessThan(plain * 0.65);
    expect(other).toBe(price([buy('NC', 1)])[0]);
    const after = play(s, { trump: [use('GA')] }).state;
    expect(quoteMove({ ...after, turn: 2 }, after.players[0], [], use('GA')).ok).toBe(false);
  });

  it('Safe Passage survives a collision but not a second Safe Passage or a higher bid', () => {
    const s = match(['lincoln', 'trump']);
    expect(play(s, { lincoln: [use('OH'), buy('OH', 2)], trump: [buy('OH', 2)] }).state.rungs.OH).toMatchObject({ lincoln: 2, trump: 0 });
    const both = match(['lincoln', 'washington']);
    expect(play(both, { lincoln: [use('OH'), buy('OH', 2)], washington: [use('OH'), buy('OH', 2)] }).state.rungs.OH).toMatchObject({ lincoln: 0, washington: 0 });
    expect(tallyElectoralVotes(play(s, { lincoln: [use('OH'), buy('OH', 1)], trump: [buy('OH', 2)] }).state).stateLeaders.OH).toBe('trump');
  });

  it('Hold the Line stops rivals in a state you lead and refunds half', () => {
    const s = match(['joe_biden', 'trump']);
    give(s, 'joe_biden', ['PA'], 3); give(s, 'trump', ['PA'], 2);
    const cash = s.players[1].nationalCash;
    const { state, pending } = play(s, { joe_biden: [use('PA')], trump: [buy('PA', 3)] });
    expect(state.rungs.PA).toMatchObject({ joe_biden: 3, trump: 2 });
    const cost = pending.trump[0].cost;
    const income = Math.round(250 * rulesFor(s).incomeMult);
    expect(state.players[1].nationalCash).toBe(cash - cost + Math.floor(cost / 2) + income);
    expect(quoteMove(s, s.players[0], [], use('OH')).ok).toBe(false); // must lead it
  });

  it('Machine Politics turns reserves and held coalitions into cash you can spend now', () => {
    const s = match(['harris', 'trump']);
    s.players[0].nationalCash = 0;
    s.players[0].groupWallets['High Tech'] = 120;
    s.stateGroupDominance['High Tech'] = 'harris';
    const { working, pending } = buildPlan(s, 'harris', [use(), buy('OH', 2)], true);
    expect(pending).toHaveLength(2);
    expect(working!.groupWallets['High Tech']).toBe(0);
    expect(working!.nationalCash).toBe(230 - pending[1].cost);
  });

  it('Ground Game lifts the first-visit limit in three new states only', () => {
    const s = match(['tooley', 'trump']);
    const { pending, error } = buildPlan(s, 'tooley', [use(), buy('OH', 5), buy('GA', 5), buy('NC', 5)], true);
    expect(error).toBeUndefined();
    expect(planModifiers(s, 'tooley', pending, 'VA')?.openStates).toBeUndefined();
    expect(buildPlan(s, 'tooley', [use(), buy('OH', 5), buy('GA', 5), buy('NC', 5), buy('VA', 5)], true).error).toMatch(/gatekeeper/i);
    expect(buildPlan(s, 'tooley', [buy('OH', 5)], true).error).toMatch(/gatekeeper/i);
  });
});

describe('headlines', () => {
  it('are fixed by the match seed and change prices or payouts for everyone', () => {
    for (let seed = 1; seed < 30; seed++) {
      const s = match(['tooley', 'trump'], 'standard', seed);
      const all = [4, 7, 10].map((r) => headlineOn(s, r)!);
      expect(new Set(all.map((h) => h.kind)).size).toBe(3);
      expect(all).toEqual([4, 7, 10].map((r) => headlineOn({ ...s, turn: 9 }, r)));
      expect(headlineOn(s, 5)).toBeNull();
    }
  });
});

describe('bots', () => {
  it('plan the same whether or not hidden plans are in the state they are handed', () => {
    const s = match(['tooley', 'trump', 'harris']);
    give(s, 'tooley', ['PA', 'OH'], 3); give(s, 'trump', ['GA'], 3);
    const loud = { ...s, pendingByPlayer: { tooley: [{ kind: 'state', targetId: 'GA', rungs: 4, cost: 1, walletDraw: [] }] }, workingCash: { tooley: { nationalCash: 0, groupWallets: {} } }, pendingSubmissions: { tooley: [] } };
    for (const d of ['easy', 'medium', 'hard', 'impossible'] as const) {
      expect(planBotTurnV2(toBotView(loud), 'trump', d, mulberry32(9))).toEqual(planBotTurnV2(toBotView(s), 'trump', d, mulberry32(9)));
    }
    expect(Object.keys(toBotView(loud))).not.toEqual(expect.arrayContaining(['pendingByPlayer']));
  });

  it('only ever submit legal plans, and always finish a match', () => {
    for (let seed = 1; seed <= 6; seed++) {
      let s = match(['tooley', 'trump', 'harris', 'joe_biden'].slice(0, 2 + (seed % 3)), seed % 2 ? 'quick' : 'standard', seed);
      s.players.forEach((p) => { p.nationalCash = 300; });
      const rng = mulberry32(seed);
      for (let turn = 1; turn <= 12; turn++) {
        s = { ...s, turn };
        const plans = Object.fromEntries(s.players.map((p) => [p.id, planBotTurnV2(toBotView(s), p.id, 'hard', rng)]));
        s = play(s, plans).state;
        for (const p of s.players) {
          expect(p.nationalCash).toBeGreaterThanOrEqual(0);
          expect(Math.min(...Object.values(p.groupWallets))).toBeGreaterThanOrEqual(0);
        }
        if (rollElection(s)) break;
      }
      expect(fullCount(s).winner).toBeTruthy();
    }
  });
});

it('resolves a round identically whichever order plans arrive in', () => {
  const s = match(['tooley', 'trump', 'harris']);
  const plans = Object.fromEntries(s.players.map((p, i) => [p.id, buildPlan(s, p.id, [buy('OH', 2), buy('GA', 1 + (i % 2)), buy('CA', i + 1)]).pending]));
  const flipped = Object.fromEntries(Object.entries(plans).reverse());
  expect(resolveTurn(s, plans)).toEqual(resolveTurn(s, flipped));
});
