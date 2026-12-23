import { describe, expect, it } from 'vitest';
import { CANDIDATE_MAP, CANDIDATES } from './candidates';
import { NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUP_MAP } from './config';
import { advanceLobbyPhase } from './advanceLobbyPhase';
import { SKILL_V3, planBotTurnV3 } from './botV3';
import { toBotView } from './botV2';
import { planBot } from './campaign';
import { candidateForRules } from './candidateRules';
import { fullCount, resolveTurn, rollElection, undecidedState } from './engine';
import { buildLobbyGameStateFromWaiting } from './lobbySecurity';
import { buildPlan } from './plan';
import { resolveLobbyTurn } from './resolveLobbyTurn';
import {
  RULES_QUICK_V3, RULES_STANDARD_V3, coalitionIncomeOf, electionOutlook, holdAt, rulesFor, secureAt, stampRules, supportsRules, votesToControl,
  type CampaignMode,
} from './rules';
import { mulberry32 } from './sim/runGame';
import { ALL_STATES, STATE_MAP, createInitialGameState } from './statesData';
import type { GameState, LobbyGameState, PurchaseIntent, TurnEvent, WaitingLobbyState } from './types';

function match(ids: string[], mode: CampaignMode = 'standard', cash = 9000): GameState {
  const s = stampRules(createInitialGameState(ids.map((i) => candidateForRules(CANDIDATE_MAP[i], 3, mode))), mode, 5, 3);
  s.players.forEach((p) => { p.nationalCash = cash; });
  return s;
}
const give = (s: GameState, id: string, states: string[], level?: number, seq = 1) => {
  for (const x of states) { s.rungs[x][id] = level ?? holdAt(s, STATE_MAP[x]); s.reachSeq[x][id] = seq; }
};
/** Put one influence from `id` everywhere nobody has any. */
const fill = (s: GameState, id: string) => { for (const x of electionOutlook(s)!.untouched) give(s, id, [x], 1); };
const buy = (targetId: string, rungs: number): PurchaseIntent => ({ kind: 'state', targetId, rungs });
function play(s: GameState, plans: Record<string, PurchaseIntent[]>) {
  const pending = Object.fromEntries(s.players.map((p) => {
    const b = buildPlan(s, p.id, plans[p.id] ?? [], true);
    expect(b.error, p.id).toBeUndefined();
    return [p.id, b.pending];
  }));
  return { ...resolveTurn(s, pending), pending };
}
type CoalitionEvent = Extract<TurnEvent, { type: 'coalition' }>;
const changes = (r: ReturnType<typeof play>) => (r.report.events ?? []).filter((e): e is CoalitionEvent => e.type === 'coalition');
/** Tooley controls Manufacturing with Pennsylvania, Ohio and Illinois; trump sits one short in Pennsylvania. */
function factory(): GameState {
  const s = match(['tooley', 'trump']);
  give(s, 'tooley', ['PA', 'OH', 'IL']);
  give(s, 'trump', ['PA'], holdAt(s, STATE_MAP.PA) - 1);
  s.stateGroupDominance['Manufacturing Base'] = 'tooley';
  return s;
}

describe('levels', () => {
  it('uses hold and secure levels by size', () => {
    const s = match(['tooley', 'trump']);
    expect(['WY', 'PA', 'CA'].map((x) => holdAt(s, STATE_MAP[x]))).toEqual([...RULES_STANDARD_V3.ladder!.hold]);
    expect(['WY', 'PA', 'CA'].map((x) => secureAt(s, STATE_MAP[x]))).toEqual([...RULES_STANDARD_V3.ladder!.secure]);
    const q = match(['tooley', 'trump'], 'quick');
    expect(['WY', 'PA', 'CA'].map((x) => secureAt(q, STATE_MAP[x]))).toEqual([...RULES_QUICK_V3.ladder!.secure]);
  });

  it('charges extra to open a state until the relief round', () => {
    const cost = (turn: number) => buildPlan({ ...match(['tooley', 'trump']), turn }, 'tooley', [buy('PA', 1)], true).pending[0].cost;
    expect(cost(11)).toBeGreaterThan(cost(12) * 2);
  });
});

describe('coalition income', () => {
  it('pays every coalition in full however many a campaign controls', () => {
    const s = match(['tooley', 'trump']);
    const alone = Object.fromEntries(STATE_GROUPS.map((g) => [g.id, coalitionIncomeOf({ ...s, stateGroupDominance: { [g.id]: 'tooley' } }, 'tooley')[g.id]]));
    const all = coalitionIncomeOf({ ...s, stateGroupDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, 'tooley'])) }, 'tooley');
    expect(all).toEqual(alone);
    expect(Object.values(all).every((n) => n > 0)).toBe(true);
  });

  it('pays exactly the advertised amounts into the matching reserves, whoever is winning', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'tooley', ALL_STATES.map((x) => x.id)); // every state, every coalition
    const r = play(s, {});
    const me = r.state.players[0];
    const pays = coalitionIncomeOf(r.state, 'tooley');
    expect(Object.keys(pays)).toHaveLength(STATE_GROUPS.length);
    expect(me.groupWallets).toMatchObject(pays);
    expect(me.nationalCash - s.players[0].nationalCash).toBe(me.baseIncome!); // no cut for leading
  });
});

describe('coalition control', () => {
  it('needs the vote line, in states held rather than visited', () => {
    const s = match(['tooley', 'trump']);
    const need = votesToControl(rulesFor(s), STATE_GROUP_MAP['Manufacturing Base']);
    give(s, 'tooley', ['PA', 'OH', 'IL'], 1);
    expect(play(s, {}).state.stateGroupDominance['Manufacturing Base']).toBeNull();
    give(s, 'tooley', ['PA', 'OH', 'IL']);
    expect(['PA', 'OH', 'IL'].reduce((a, x) => a + STATE_MAP[x].electoralVotes, 0)).toBeGreaterThanOrEqual(need);
    expect(play(s, {}).state.stateGroupDominance['Manufacturing Base']).toBe('tooley');
  });
});

describe('losing a coalition', () => {
  it('forfeits all of that reserve, no other money, and reports the real amounts', () => {
    const s = factory();
    s.players[0].groupWallets = { 'Manufacturing Base': 120, 'High Tech': 70 };
    s.stateGroupDominance['High Tech'] = 'tooley';
    give(s, 'tooley', ['CA', 'WA', 'MA', 'NJ']);
    const cash = s.players[0].nationalCash;
    const pay = coalitionIncomeOf(s, 'tooley')['Manufacturing Base'];
    const r = play(s, { trump: [buy('PA', 3)] });
    const me = r.state.players[0];
    expect(me.groupWallets['Manufacturing Base'] ?? 0).toBe(0);
    expect(me.groupWallets['High Tech']).toBe(70 + coalitionIncomeOf(r.state, 'tooley')['High Tech']);
    expect(me.nationalCash).toBe(cash + me.baseIncome!);
    expect(changes(r).find((e) => e.groupId === 'Manufacturing Base')).toMatchObject({ from: 'tooley', forfeited: 120, lostPay: pay });
    expect(r.state.rungs.OH.tooley).toBe(s.rungs.OH.tooley); // influence stays
    expect(r.state.history![0].books!.tooley.forfeited).toBe(120);
  });

  it('returns collision refunds to the reserve first, then forfeits them too', () => {
    const s = factory();
    s.players[0].groupWallets = { 'Manufacturing Base': 400 };
    give(s, 'tooley', ['KY'], 1); give(s, 'trump', ['KY'], 1);
    // Both reach the same level in Kentucky, paid from Tooley's reserve; Pennsylvania falls.
    const r = play(s, { tooley: [buy('KY', 2)], trump: [buy('KY', 2), buy('PA', 3)] });
    const spent = r.pending.tooley[0].walletDraw.find((d) => d.wallet === 'Manufacturing Base')!.amount;
    expect(spent).toBeGreaterThan(0);
    expect(r.report.clashedStates).toContain('KY');
    expect(changes(r).find((e) => e.groupId === 'Manufacturing Base')!.forfeited).toBe(400 - spent + Math.floor(spent / 2));
    expect(r.state.players[0].groupWallets['Manufacturing Base'] ?? 0).toBe(0);
    expect(r.state.players[0].nationalCash).toBe(s.players[0].nationalCash + s.players[0].baseIncome!); // no laundering
  });

  it('gives nothing back when control is regained', () => {
    const s = factory();
    s.players[0].groupWallets = { 'Manufacturing Base': 120 };
    const lost = play(s, { trump: [buy('PA', 3)] }).state;
    const back = play({ ...lost, turn: 2 }, { tooley: [buy('PA', 3)] }).state;
    expect(back.stateGroupDominance['Manufacturing Base']).toBe('tooley');
    expect(back.players[0].groupWallets['Manufacturing Base']).toBe(coalitionIncomeOf(back, 'tooley')['Manufacturing Base']);
  });

  it('never turns restricted money into cash through an ability', () => {
    const s = match(['harris', 'trump']);
    give(s, 'harris', ['PA', 'OH', 'IL']); s.stateGroupDominance['Manufacturing Base'] = 'harris';
    s.players[0].groupWallets = { 'Manufacturing Base': 50 };
    const r = play(s, { harris: [{ kind: 'ability', targetId: '', rungs: 0 }] });
    const pay = coalitionIncomeOf(r.state, 'harris')['Manufacturing Base'];
    expect(r.state.players[0].groupWallets['Manufacturing Base']).toBe(50 + pay * 2);
    expect(r.state.players[0].nationalCash).toBe(s.players[0].nationalCash + s.players[0].baseIncome!);
  });
});

describe('collisions', () => {
  it('leave one influence each in an untouched state, and nothing extra elsewhere', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'jfk', ['OH'], 0);
    give(s, 'tooley', ['OH'], 1); give(s, 'trump', ['OH'], 1);
    const { state } = play(s, { tooley: [buy('WY', 2), buy('OH', 1)], trump: [buy('WY', 2), buy('OH', 1)] });
    expect(state.rungs.WY).toMatchObject({ tooley: 1, trump: 1 });
    expect(state.rungs.OH).toMatchObject({ tooley: 1, trump: 1 });
  });
});

describe('the election call', () => {
  it('is impossible while any state is untouched and certain at the limit', () => {
    const s = match(['tooley', 'trump']);
    expect(rollElection({ ...s, turn: 23 }, () => 0)).toBe(false);
    fill(s, 'tooley'); s.rungs.DC = {};
    expect(electionOutlook(s)).toMatchObject({ entered: 50, untouched: ['DC'], live: false });
    expect(rollElection({ ...s, turn: 23 }, () => 0)).toBe(false);
    expect(rollElection({ ...s, turn: 24 }, () => 1)).toBe(true);
  });

  it('is an even chance each round once every state is entered', () => {
    const s = match(['tooley', 'trump']); fill(s, 'tooley');
    expect(electionOutlook(s)).toMatchObject({ live: true, chance: 0.5 });
    expect(rollElection(s, () => 0.49)).toBe(true);
    expect(rollElection(s, () => 0.5)).toBe(false);
    let called = 0;
    for (let seed = 0; seed < 4000; seed++) if (rollElection({ ...s, turn: 9, electionSeed: seed * 7919 })) called++;
    expect(called / 4000).toBeGreaterThan(0.47); expect(called / 4000).toBeLessThan(0.53);
  });

  it('is certain once secured states alone win it, and not a vote sooner', () => {
    const s = match(['tooley', 'trump', 'harris']);
    let votes = 0; const most = [...ALL_STATES].sort((a, b) => b.electoralVotes - a.electoralVotes);
    for (const st of most) {
      if (votes + st.electoralVotes >= 270) break;
      s.securedBy[st.id] = 'trump'; votes += st.electoralVotes;
    }
    expect(rollElection(s, () => 0)).toBe(false);
    const last = most.find((st) => !s.securedBy[st.id] && votes + st.electoralVotes >= 270)!;
    expect(rollElection({ ...s, securedBy: { ...s.securedBy, [last.id]: 'tooley' } }, () => 0)).toBe(false);
    expect(rollElection({ ...s, securedBy: { ...s.securedBy, [last.id]: 'trump' } }, () => 1)).toBe(true);
  });

  it('cannot be redrawn by asking again, and Snap Election removes the wait', () => {
    const s = { ...match(['tooley', 'trump']), electionSeed: 12345, turn: 9 }; fill(s, 'trump');
    expect(new Set(Array.from({ length: 20 }, () => rollElection(s, Math.random))).size).toBe(1);
    expect(rollElection({ ...s, electionSeed: undefined, modifiers: { electionStartTurn: 6 } }, () => 0.99)).toBe(true);
  });

  it('gives Quick a fixed final round', () => {
    const q = match(['tooley', 'trump'], 'quick');
    expect(electionOutlook(q)).toBeNull();
    expect(rollElection({ ...q, turn: 7 }, () => 0)).toBe(false);
    expect(rollElection({ ...q, turn: 8 }, () => 1)).toBe(true);
  });
});

describe('undecided states', () => {
  const winner = (s: GameState, id: string) => undecidedState(s, id, s.players).to;
  it('go to the most influence, never to a campaign that ignored them', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'tooley', ['PA'], 2); give(s, 'trump', ['PA'], 1);
    expect(winner(s, 'PA')).toBe('tooley');
    s.stateGroupDominance['Manufacturing Base'] = 'trump'; s.rungs.IN = { tooley: 1 };
    expect(undecidedState(s, 'IN', s.players).rows.map((r) => r.id)).toEqual(['tooley']);
    expect(winner(s, 'WY')).toBeNull();
  });

  it('cap coalition support at one, however many coalitions overlap', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'tooley', ['PA'], 2); give(s, 'trump', ['PA'], 1);
    for (const g of STATE_GROUPS) s.stateGroupDominance[g.id] = 'trump';
    const { rows, to } = undecidedState(s, 'PA', s.players);
    expect(rows.find((r) => r.id === 'trump')).toMatchObject({ influence: 1, support: 1, total: 2 });
    expect(to).toBe('tooley'); // level on total: real influence wins
  });

  it('stay uncalled on a dead heat, whatever the seat or arrival order', () => {
    const s = match(['tooley', 'trump']);
    give(s, 'tooley', ['PA'], 1, 1); give(s, 'trump', ['PA'], 1, 9);
    expect(winner(s, 'PA')).toBeNull();
    expect(winner({ ...s, players: [...s.players].reverse() }, 'PA')).toBeNull();
  });
});

describe('fairness', () => {
  it('does not depend on seat order', () => {
    const ids = ['tooley', 'trump', 'harris'];
    const a = match(ids); const b = { ...match(ids), players: [...match(ids).players].reverse() };
    for (let t = 1; t <= 12; t++) {
      const plan = (s: GameState) => Object.fromEntries(s.players.map((p) => [p.id, planBotTurnV3(toBotView({ ...s, turn: t }), p.id, 'medium', mulberry32(t * 31 + p.id.length))]));
      const pa = plan(a);
      const ra = play({ ...a, turn: t }, pa).state; const rb = play({ ...b, turn: t }, pa).state;
      expect(rb.rungs).toEqual(ra.rungs);
      expect(rb.stateGroupDominance).toEqual(ra.stateGroupDominance);
      Object.assign(a, ra); Object.assign(b, rb);
    }
    expect(fullCount(b).winner).toBe(fullCount(a).winner);
  });

  it('never shows a bot plans, the election draw or the match seed', () => {
    const s = { ...match(['tooley', 'trump']), electionSeed: 77, pendingByPlayer: { tooley: [1] } } as unknown as GameState;
    const view = toBotView(s) as unknown as Record<string, unknown>;
    for (const key of ['electionSeed', 'matchSeed', 'pendingByPlayer', 'pendingSubmissions']) expect(view[key]).toBeUndefined();
    const plan = (x: GameState) => JSON.stringify(planBot({ ...x, players: x.players.map((p) => ({ ...p, isBot: true, botDifficulty: 'hard' as const })) }, { ...x.players[1], isBot: true, botDifficulty: 'hard' }));
    expect(plan({ ...s, electionSeed: 1 })).toBe(plan({ ...s, electionSeed: 2 }));
  });

  it('gives every difficulty the same money', () => {
    for (const d of Object.keys(SKILL_V3) as (keyof typeof SKILL_V3)[]) {
      const s = match(['tooley', 'trump'], 'standard', 400);
      s.players[1] = { ...s.players[1], isBot: true, botDifficulty: d };
      const built = buildPlan(s, 'trump', planBotTurnV3(toBotView(s), 'trump', d, mulberry32(4)), true);
      expect(built.error).toBeUndefined();
      expect(built.pending.reduce((a, p) => a + p.cost, 0)).toBeLessThanOrEqual(400);
    }
  });

  it('lets every candidate and network settle without error', () => {
    for (const c of CANDIDATES) {
      const s = match([c.id, c.id === 'trump' ? 'harris' : 'trump']);
      const { state } = play(s, { [c.id]: [{ kind: 'national', targetId: NATIONAL_GROUPS[0].id, rungs: 2 }] });
      expect(state.players[0].nationalCash).toBeGreaterThan(0);
    }
  });
});

describe('versions', () => {
  it('refuses rules it does not know instead of guessing', () => {
    expect(supportsRules(4)).toBe(false);
    expect(() => rulesFor({ ...match(['tooley', 'trump']), rulesVersion: 9 as never })).toThrow(/cannot play/);
    const room = (rulesVersion: number) => ({ rulesVersion, mode: 'standard', hostPlayerId: 'a', players: [
      { id: 'a', name: 'A', candidateId: 'tooley', isHost: true }, { id: 'b', name: 'B', candidateId: 'trump', isHost: false },
    ] } as unknown as WaitingLobbyState);
    expect(buildLobbyGameStateFromWaiting(room(9))).toBeNull();
    expect(buildLobbyGameStateFromWaiting(room(2))!.rulesVersion).toBe(2);
    expect(buildLobbyGameStateFromWaiting(room(3))!.rulesVersion).toBe(3);
  });
});

describe('online', () => {
  const lobby = (s: GameState): LobbyGameState => ({
    ...s, phase: 'PLANNING', activePlayerIndex: 0, electionResult: null, lastIncome: {}, lastTurnReport: null, prevDominance: {},
    electionTallyProgress: 0, hostPlayerId: 'tooley', submittedPlayers: ['tooley', 'trump'], pendingSubmissions: {}, turnTimeLimitSec: null, turnDeadlineUtc: null,
  } as unknown as LobbyGameState);

  it('sends the final round to the count without a recap', () => {
    const s = match(['tooley', 'trump']); fill(s, 'tooley');
    expect(resolveLobbyTurn(lobby(s))!.resolved.phase).toBe('RESOLUTION');
    const night = resolveLobbyTurn(lobby({ ...s, electionScheduled: true }))!.resolved;
    expect(night.phase).toBe('ELECTION');
    expect(night.electionResult?.winner).toBe('tooley');
    expect(advanceLobbyPhase(night, 'confirmResolution')).toBeNull();
    expect(advanceLobbyPhase(night, 'resolveElection')!.phase).toBe('ELECTION_TALLY');
  });

  it('draws the call once, and a repeated request finds nothing to do', () => {
    const s = match(['tooley', 'trump']); fill(s, 'tooley');
    let draws = 0;
    const resolved = resolveLobbyTurn(lobby(s))!.resolved;
    const next = advanceLobbyPhase(resolved, 'confirmResolution', 0, () => { draws++; return 0.2; })!;
    expect(next).toMatchObject({ phase: 'PLANNING', electionScheduled: true });
    expect(draws).toBe(1);
    expect(advanceLobbyPhase(next, 'confirmResolution', 0, () => { draws++; return 0.9; })).toBeNull();
    expect(draws).toBe(1);
  });
});
