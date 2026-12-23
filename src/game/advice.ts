/**
 * advice.ts: what the public board says about money (pure). Prices the cheapest way
 * to win a coalition or break one, from positions everybody can see. It never reads
 * pending plans, so it can say what a rival could do and never what they will do.
 */
import { STATE_GROUPS, STATE_GROUP_MAP } from './config';
import { bestAffinityForState, calcStateCost, groupDominanceProgress, incomeModifiers, payTurnIncome, roundModifiers } from './engine';
import { coalitionPay, holdAt, rulesFor, secureAt, votesToControl } from './rules';
import { STATE_MAP } from './statesData';
import type { GameState, PlayerId, PlayerState, StateId } from './types';

export interface Step { id: StateId; add: number; cost: number }
export interface Route { steps: Step[]; cost: number }

const seated = (s: GameState) => s.players.filter((p) => !p.eliminated);

/** Influence and cash `p` needs to hold a state outright, or null if it is out of reach for good. */
export function costToHold(state: GameState, p: PlayerState, id: StateId, beat = true): Step | null {
  if (state.securedBy[id] && state.securedBy[id] !== p.id) return null;
  const s = STATE_MAP[id];
  const row = state.rungs[id] ?? {};
  const have = row[p.id] ?? 0;
  const best = beat ? Math.max(0, ...seated(state).filter((x) => x.id !== p.id).map((x) => row[x.id] ?? 0)) : 0;
  const to = Math.min(secureAt(state, s), Math.max(holdAt(state, s), best + 1));
  if (to <= have) return { id, add: 0, cost: 0 };
  return { id, add: to - have, cost: calcStateCost(id, s.baseCampaignCost, have, to - have, bestAffinityForState(p, id), roundModifiers(state)) };
}

export interface Standing {
  id: string;
  owner: PlayerId | null;
  votes: Record<PlayerId, number>;
  need: number;
  total: number;
  /** What it pays `me` each round, or would. */
  pay: number;
}

export function standing(state: GameState, id: string, me: PlayerState): Standing {
  const g = STATE_GROUP_MAP[id];
  const rules = rulesFor(state);
  const { evByPlayer, totalEV } = groupDominanceProgress(g, state.rungs, state.reachSeq, state.players, !rules.coalitionNeedsCarry, rules);
  return { id, owner: state.stateGroupDominance[id] ?? null, votes: evByPlayer, need: votesToControl(rules, g), total: totalEV, pay: coalitionPay(state, id, me.payoutModifiers) };
}

function holders(state: GameState, groupId: string): Record<StateId, PlayerId | null> {
  const out: Record<StateId, PlayerId | null> = {};
  for (const id of STATE_GROUP_MAP[groupId].members) {
    const row = state.rungs[id] ?? {};
    const min = holdAt(state, STATE_MAP[id]);
    const top = seated(state).filter((p) => (row[p.id] ?? 0) >= min).sort((a, b) => row[b.id] - row[a.id] || (state.reachSeq[id]?.[a.id] ?? 0) - (state.reachSeq[id]?.[b.id] ?? 0))[0];
    out[id] = state.securedBy[id] ?? top?.id ?? null;
  }
  return out;
}

/** Cheapest set of states (greedy, value for money) that would give `p` control. */
export function routeToWin(state: GameState, groupId: string, p: PlayerState): Route | null {
  const st = standing(state, groupId, p);
  if (st.owner === p.id) return { steps: [], cost: 0 };
  const votes = { ...st.votes };
  const map = holders(state, groupId);
  const open = STATE_GROUP_MAP[groupId].members
    .filter((id) => map[id] !== p.id)
    .map((id) => ({ step: costToHold(state, p, id), ev: STATE_MAP[id].electoralVotes, from: map[id] }))
    .filter((x): x is { step: Step; ev: number; from: string | null } => !!x.step);
  const steps: Step[] = [];
  const wins = () => (votes[p.id] ?? 0) >= st.need && Object.entries(votes).every(([id, v]) => id === p.id || v < (votes[p.id] ?? 0));
  while (!wins()) {
    const short = Math.max(1, st.need - (votes[p.id] ?? 0));
    // Votes past the line are worth little; taking them from the leader counts twice.
    open.sort((a, b) => a.step.cost / Math.min(short + 4, a.ev * (a.from ? 1.5 : 1)) - b.step.cost / Math.min(short + 4, b.ev * (b.from ? 1.5 : 1)));
    const next = open.shift();
    if (!next) return null;
    votes[p.id] = (votes[p.id] ?? 0) + next.ev;
    if (next.from) votes[next.from] -= next.ev;
    steps.push(next.step);
  }
  return { steps, cost: steps.reduce((a, s) => a + s.cost, 0) };
}

/** Cheapest set of states `attacker` would need to take so the owner loses control. */
export function routeToBreak(state: GameState, groupId: string, attacker: PlayerState): Route | null {
  const st = standing(state, groupId, attacker);
  const owner = st.owner;
  if (!owner || owner === attacker.id) return null;
  const votes = { ...st.votes };
  const map = holders(state, groupId);
  const open = STATE_GROUP_MAP[groupId].members.filter((id) => map[id] === owner && state.securedBy[id] !== owner)
    .map((id) => ({ step: costToHold(state, attacker, id), ev: STATE_MAP[id].electoralVotes }))
    .filter((x): x is { step: Step; ev: number } => !!x.step);
  const steps: Step[] = [];
  const holds = () => votes[owner] >= st.need && Object.entries(votes).every(([id, v]) => id === owner || v <= votes[owner]);
  while (holds()) {
    const slack = Math.max(1, votes[owner] - st.need + 1);
    open.sort((a, b) => a.step.cost / Math.min(slack, a.ev) - b.step.cost / Math.min(slack, b.ev));
    const next = open.shift();
    if (!next) return null;
    votes[owner] -= next.ev;
    votes[attacker.id] = (votes[attacker.id] ?? 0) + next.ev;
    steps.push(next.step);
  }
  return { steps, cost: steps.reduce((a, s) => a + s.cost, 0) };
}

/** Money `p` could legally put into these states now: cash plus reserves that apply. */
function reach(p: PlayerState, steps: Step[]): number {
  let left = p.nationalCash;
  for (const g of STATE_GROUPS) if (p.groupWallets[g.id] && steps.some((s) => g.members.includes(s.id))) left += p.groupWallets[g.id];
  return left;
}

export type Notice =
  | { kind: 'defend'; groupId: string; rival: PlayerId; route: Route; pay: number; reserve: number }
  | { kind: 'win'; groupId: string; route: Route; pay: number }
  | { kind: 'break'; groupId: string; rival: PlayerId; route: Route; pay: number; reserve: number };

/**
 * The most useful things on the board for `me`, best first: income a rival can
 * afford to break this round, coalitions within reach, and rival income to break.
 */
export function notices(state: GameState, meId: PlayerId, max = 3): Notice[] {
  const me = seated(state).find((p) => p.id === meId);
  if (!me) return [];
  const out: { n: Notice; score: number }[] = [];
  for (const g of STATE_GROUPS) {
    const owner = state.stateGroupDominance[g.id] ?? null;
    if (owner === meId) {
      const pay = coalitionPay(state, g.id, me.payoutModifiers);
      const reserve = me.groupWallets[g.id] ?? 0;
      const worst = seated(state).filter((p) => p.id !== meId)
        .map((p) => ({ p, route: routeToBreak(state, g.id, p) }))
        .filter((x): x is { p: PlayerState; route: Route } => !!x.route && x.route.cost <= reach(x.p, x.route.steps))
        .sort((a, b) => a.route.cost - b.route.cost)[0];
      if (worst) out.push({ n: { kind: 'defend', groupId: g.id, rival: worst.p.id, route: worst.route, pay, reserve }, score: (pay * 2 + reserve) / Math.max(20, worst.route.cost) + 0.4 });
      continue;
    }
    const win = routeToWin(state, g.id, me);
    const pay = coalitionPay(state, g.id, me.payoutModifiers);
    if (win?.steps.length && win.cost <= reach(me, win.steps) * 1.5) out.push({ n: { kind: 'win', groupId: g.id, route: win, pay }, score: (pay * 2) / Math.max(20, win.cost) });
    if (!owner) continue;
    const rival = state.players.find((p) => p.id === owner)!;
    const cut = routeToBreak(state, g.id, me);
    const theirs = coalitionPay(state, g.id, rival.payoutModifiers), reserve = rival.groupWallets[g.id] ?? 0;
    if (cut?.steps.length && cut.cost <= reach(me, cut.steps)) out.push({ n: { kind: 'break', groupId: g.id, rival: owner, route: cut, pay: theirs, reserve }, score: (theirs * 1.6 + reserve * 0.8) / Math.max(20, cut.cost) - 0.05 });
  }
  // One line per coalition, and never three of the same kind in a row.
  const seen = new Set<string>(); const kinds: Record<string, number> = {};
  return out.sort((a, b) => b.score - a.score || (a.n.groupId < b.n.groupId ? -1 : 1)).map((x) => x.n)
    .filter((n) => { if (seen.has(n.groupId) || (kinds[n.kind] ?? 0) >= 2) return false; seen.add(n.groupId); kinds[n.kind] = (kinds[n.kind] ?? 0) + 1; return true; }).slice(0, max);
}

export interface Forecast { base: number; coalitions: Record<string, number>; networks: Record<string, number>; total: number }

/** What a campaign earns at the end of the round if nothing changes hands, by the engine's own payment step. */
export function incomeForecast(state: GameState, id: PlayerId): Forecast {
  const players = state.players.map((p) => ({ ...p, groupWallets: { ...p.groupWallets } }));
  const ledger: Record<string, { base: number; coalitions: Record<string, number>; networks: Record<string, number> }> = {};
  payTurnIncome(players, state.stateGroupDominance, state.natRungs, state.natReachSeq, incomeModifiers(roundModifiers(state), rulesFor(state)), { rules: rulesFor(state), twice: {}, ledger });
  const l = ledger[id] ?? { base: 0, coalitions: {}, networks: {} };
  const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  return { ...l, total: l.base + sum(l.coalitions) + sum(l.networks) };
}

/** Coalitions that would change hands if `p` alone gained `add` influence in a state. */
export function swingOf(state: GameState, id: StateId, p: PlayerState, add: number): { gains: string[]; breaks: string[] } {
  const rungs = { ...state.rungs, [id]: { ...state.rungs[id], [p.id]: (state.rungs[id]?.[p.id] ?? 0) + add } };
  const next = { ...state, rungs };
  const gains: string[] = [], breaks: string[] = [];
  for (const g of STATE_GROUPS) {
    if (!g.members.includes(id)) continue;
    const owner = state.stateGroupDominance[g.id] ?? null;
    const { votes, need } = standing(next, g.id, p);
    // Level at the top, whoever already has it keeps it.
    const top = (x: string) => (votes[x] ?? 0) >= need && Object.entries(votes).every(([o, v]) => o === x || (x === owner ? v <= votes[x] : v < votes[x]));
    if (owner !== p.id && top(p.id)) gains.push(g.id);
    else if (owner && owner !== p.id && !top(owner)) breaks.push(g.id);
  }
  return { gains, breaks };
}
