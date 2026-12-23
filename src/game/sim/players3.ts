/**
 * players3.ts: scripted campaigns for Rules 3. DEV3 may be used for tuning; HELD3
 * decide pass or fail and are never tuned against. Each is a plain idea a person
 * might play, so a script that beats the field is a hole in the rules.
 */
import { applyWalletDraw } from '../engine';
import { ARCHETYPES, abilityOf } from '../abilities';
import { MEGASTATE_IDS, NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUPS_BY_STATE } from '../config';
import { cloneWorking, quoteMove } from '../plan';
import { coalitionPay, electionOutlook, holdAt, roundsToElection, secureAt, votesToControl, rulesFor } from '../rules';
import { ALL_STATES } from '../statesData';
import type { GameState, PendingPurchase, PurchaseIntent, US_State } from '../types';
import type { LabStrategy } from './lab';

interface Ctx { state: GameState; id: string; mine(s: US_State): number; rival(s: US_State): number; hold(s: US_State): number; full(s: US_State): number; final: boolean; untouched: Set<string>; ahead: boolean; left: number }
interface Style { want(s: US_State, c: Ctx): number; goal(s: US_State, c: Ctx): number; spend?(c: Ctx): number; networks?(c: Ctx): string[] }

function play(style: Style, noise = 0.3): LabStrategy {
  return (state, id, rng) => {
    const player = state.players.find((p) => p.id === id)!;
    const rivals = state.players.filter((p) => p.id !== id && !p.eliminated);
    const o = electionOutlook(state);
    const score = (pid: string) => ALL_STATES.reduce((a, s) => a + ((state.rungs[s.id]?.[pid] ?? 0) >= holdAt(state, s) && state.players.every((q) => q.id === pid || (state.rungs[s.id]?.[q.id] ?? 0) <= (state.rungs[s.id]?.[pid] ?? 0)) ? s.electoralVotes : 0), 0);
    const c: Ctx = {
      state, id, final: state.electionScheduled || roundsToElection(state) === 1, untouched: new Set(o?.untouched ?? []),
      left: roundsToElection(state) ?? Math.max(2, 2 + Math.ceil((o?.untouched.length ?? 0) / 5)),
      ahead: score(id) >= Math.max(...rivals.map((r) => score(r.id))),
      mine: (s) => state.rungs[s.id]?.[id] ?? 0, rival: (s) => Math.max(0, ...rivals.map((p) => state.rungs[s.id]?.[p.id] ?? 0)),
      hold: (s) => holdAt(state, s), full: (s) => secureAt(state, s),
    };
    const working = cloneWorking(player); const plan: PendingPurchase[] = [];
    const add = (i: PurchaseIntent): boolean => {
      const q = quoteMove(state, working, plan, i);
      if (!q.ok) return false;
      applyWalletDraw(working, q.purchase.walletDraw); plan.push(q.purchase); return true;
    };
    const rated = ALL_STATES.filter((s) => !state.securedBy[s.id])
      .map((s) => ({ s, worth: (style.want(s, c) * (1 + (rng() - 0.5) * noise * 2)) / s.baseCampaignCost, goal: Math.min(c.full(s), style.goal(s, c) + (rng() < 0.2 ? 1 : 0)) }))
      .filter((x) => x.worth > 0).sort((a, b) => b.worth - a.worth);
    if (c.left <= 3 && rng() < 0.6) {
      const type = ARCHETYPES[abilityOf(player).archetype];
      if (type.target === 'none') add({ kind: 'ability', targetId: '', rungs: 0 });
      else for (const x of [...rated].sort((a, b) => b.s.electoralVotes - a.s.electoralVotes)) if (add({ kind: 'ability', targetId: x.s.id, rungs: 0 })) break;
    }
    const floor = working.nationalCash * (1 - (c.final ? 1 : style.spend?.(c) ?? 1));
    for (const g of style.networks?.(c) ?? []) for (let i = 0; i < 3 && add({ kind: 'national', targetId: g, rungs: 1 }); i++);
    for (let pass = 0; pass < 3; pass++) for (const { s, goal } of rated) {
      const planned = plan.reduce((a, p) => (p.kind === 'state' && p.targetId === s.id ? a + p.rungs : a), 0);
      for (let need = goal + pass - c.mine(s) - planned; need > 0; need--) {
        if (working.nationalCash <= floor) return plan.map(strip);
        if (add({ kind: 'state', targetId: s.id, rungs: need })) break;
      }
    }
    return plan.map(strip);
  };
}
const strip = ({ kind, targetId, rungs }: PendingPurchase): PurchaseIntent => ({ kind, targetId, rungs });

/** Coalition whose control costs me least from here, among those that pay enough. */
function cheapest(c: Ctx): string {
  const me = c.state.players.find((p) => p.id === c.id)!; const rules = rulesFor(c.state);
  let best = STATE_GROUPS[0].id; let top = -1;
  for (const g of STATE_GROUPS) {
    if (c.state.stateGroupDominance[g.id] === c.id) continue;
    let have = 0; let cost = 1;
    for (const m of g.members) { const s = ALL_STATES.find((x) => x.id === m)!; if (c.mine(s) >= c.hold(s) && c.mine(s) > c.rival(s)) have += s.electoralVotes; else cost += (s.baseCampaignCost * Math.max(0, Math.max(c.hold(s), c.rival(s) + 1) - c.mine(s))) / g.members.length; }
    const v = (coalitionPay(c.state, g.id, me.payoutModifiers) * (0.3 + have / votesToControl(rules, g))) / cost;
    if (v > top) { top = v; best = g.id; }
  }
  return best;
}
const inGroup = (s: US_State, g: string) => (STATE_GROUPS_BY_STATE[s.id] ?? []).includes(g);
const mustHold = (s: US_State, c: Ctx) => Math.max(c.hold(s), c.rival(s) + 1);

export const DEV3: Record<string, LabStrategy> = {
  /** One influence everywhere, then again. The strategy that broke 2.0. */
  thin: play({ want: (s, c) => s.electoralVotes * (c.mine(s) === 0 ? 1 : 0.1), goal: (s, c) => c.mine(s) + 1 }),
  /** Hold as many states as possible, never deeper than needed. */
  breadth: play({ want: (s, c) => s.electoralVotes * (c.mine(s) >= c.hold(s) && c.mine(s) > c.rival(s) ? 0.1 : 1), goal: mustHold }),
  /** Build the next cheapest coalition, always. */
  engine: play({ want: (s, c) => s.electoralVotes * (c.final ? 1 : inGroup(s, cheapest(c)) ? 4 : 0.6), goal: mustHold }),
  big4: play({ want: (s) => s.electoralVotes * (MEGASTATE_IDS.has(s.id) ? 3 : 1), goal: mustHold }),
  /** Take whatever a rival holds. */
  denier: play({ want: (s, c) => s.electoralVotes * (c.rival(s) >= c.mine(s) && c.rival(s) > 0 ? 3 : 1), goal: (s, c) => c.rival(s) + 1 }),
  /** Secure states one after another. */
  fortress: play({ want: (s, c) => s.electoralVotes * (1 + (2 * c.mine(s)) / c.full(s)), goal: (s, c) => (c.mine(s) >= c.hold(s) ? c.full(s) : c.hold(s)) }, 0.2),
  /** Touch every untouched state to force the vote, then spread. */
  rush: play({ want: (s, c) => (c.untouched.has(s.id) ? 1000 : s.electoralVotes), goal: (s, c) => (c.untouched.has(s.id) ? 1 : mustHold(s, c)) }),
  /** Never enters an untouched state while behind. */
  stall: play({ want: (s, c) => (!c.ahead && c.untouched.has(s.id) && c.untouched.size < 12 ? 0 : s.electoralVotes), goal: mustHold }),
};
const SOUTH = new Set(['TX', 'FL', 'GA', 'NC', 'SC', 'AL', 'MS', 'LA', 'TN', 'AR', 'KY', 'VA', 'WV', 'OK', 'MO', 'OH', 'IN', 'KS', 'NE']);
export const HELD3: Record<string, LabStrategy> = {
  region: play({ want: (s) => s.electoralVotes * (SOUTH.has(s.id) ? 2.5 : 0.7), goal: mustHold }),
  /** Networks first, then an ordinary ground campaign. */
  networks: play({ want: (s) => s.electoralVotes, goal: mustHold, networks: (c) => (c.state.turn <= 7 ? NATIONAL_GROUPS.slice(0, 2).map((g) => g.id) : []) }),
  /** Break the controlled coalition closest to breaking. */
  raider: play({ want: (s, c) => s.electoralVotes * (STATE_GROUPS.some((g) => { const d = c.state.stateGroupDominance[g.id]; return d && d !== c.id && inGroup(s, g.id); }) && c.rival(s) >= c.hold(s) ? 3 : 1), goal: mustHold }),
  /** Close states only: defend thin leads, take thin rival leads. */
  margins: play({ want: (s, c) => s.electoralVotes * (Math.abs(c.mine(s) - c.rival(s)) <= 2 ? 2 : 0.6), goal: (s, c) => Math.max(c.hold(s), c.rival(s) + 2) }),
  /** Hoards, then floods once the map is nearly entered. */
  surge: play({ want: (s) => s.electoralVotes, goal: (s, c) => (c.left <= 3 ? c.rival(s) + 2 : c.hold(s)), spend: (c) => (c.left <= 3 ? 1 : 0.55) }),
  /** Leaves expensive states alone and wins on cheap ones. */
  bargain: play({ want: (s) => s.electoralVotes * (MEGASTATE_IDS.has(s.id) ? 0.15 : 1), goal: (s, c) => (c.mine(s) >= c.hold(s) ? c.mine(s) + 2 : mustHold(s, c)) }),
  /** Coalitions for their support in undecided states: one influence each elsewhere. */
  passive: play({ want: (s, c) => (inGroup(s, cheapest(c)) ? 3 : 1) * s.electoralVotes, goal: (s, c) => (inGroup(s, cheapest(c)) ? mustHold(s, c) : 1) }),
};
