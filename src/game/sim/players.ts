/**
 * players.ts: scripted opponents for balance work. DEV strategies may be used for
 * tuning. HELD_OUT strategies decide pass or fail and must not be tuned against.
 */
import { applyWalletDraw } from '../engine';
import { ARCHETYPES, abilityOf } from '../abilities';
import { STATE_GROUPS, NATIONAL_GROUPS, MEGASTATE_IDS, minRungsForDominance } from '../config';
import { roundsToElection, secureAt } from '../rules';
import { buildPlan, cloneWorking, quoteMove } from '../plan';
import { ALL_STATES } from '../statesData';
import type { GameState, PendingPurchase, PurchaseIntent, US_State } from '../types';
import type { LabStrategy } from './lab';

interface Ctx { state: GameState; id: string; mine(s: US_State): number; rival(s: US_State): number; left: number }
interface Style {
  /** Worth of holding this state; 0 = ignore. */
  want(s: US_State, c: Ctx): number;
  /** Influence level to build toward this round. */
  goal(s: US_State, c: Ctx): number;
  spend?(c: Ctx): number;
  networks?(c: Ctx): string[];
}

/** Buy toward goals in order of worth per dollar, with noise so no two games repeat. */
function play(style: Style, noise = 0.35): LabStrategy {
  return (state, id, rng) => {
    const player = state.players.find((p) => p.id === id)!;
    const c: Ctx = {
      state, id, left: roundsToElection(state) ?? Math.max(1, 14 - state.turn),
      mine: (s) => state.rungs[s.id]?.[id] ?? 0,
      rival: (s) => Math.max(0, ...state.players.filter((p) => p.id !== id && !p.eliminated).map((p) => state.rungs[s.id]?.[p.id] ?? 0)),
    };
    const working = cloneWorking(player);
    const plan: PendingPurchase[] = [];
    const add = (i: PurchaseIntent): boolean => {
      const q = quoteMove(state, working, plan, i);
      if (!q.ok) return false;
      applyWalletDraw(working, q.purchase.walletDraw);
      plan.push(q.purchase);
      return true;
    };
    const rated = ALL_STATES
      .filter((s) => !state.securedBy[s.id] && !state.calledStates?.[s.id])
      .map((s) => ({ s, worth: style.want(s, c) * (1 + (rng() - 0.5) * noise * 2) / s.baseCampaignCost, goal: Math.min(secureAt(state, s), style.goal(s, c) + (rng() < 0.25 ? 1 : 0)) }))
      .filter((x) => x.worth > 0)
      .sort((a, b) => b.worth - a.worth);
    // Use the ability in the back half, on the best state it applies to.
    if (c.left <= 4 && rng() < 0.5) {
      const type = ARCHETYPES[abilityOf(player).archetype];
      if (type.target === 'none') add({ kind: 'ability', targetId: '', rungs: 0 });
      else for (const x of [...rated].sort((a, b) => b.s.electoralVotes - a.s.electoralVotes)) if (add({ kind: 'ability', targetId: x.s.id, rungs: 0 })) break;
    }
    const budget = (style.spend?.(c) ?? 1) * working.nationalCash;
    const floor = working.nationalCash - budget;
    for (const g of style.networks?.(c) ?? []) while (add({ kind: 'national', targetId: g, rungs: 1 })) if (plan.length > 6) break;
    for (let pass = 0; pass < 3; pass++) {
      for (const { s, goal } of rated) {
        const planned = plan.reduce((a, p) => (p.kind === 'state' && p.targetId === s.id ? a + p.rungs : a), 0);
        for (let need = goal + pass - c.mine(s) - planned; need > 0; need--) {
          if (working.nationalCash <= floor) return plan.map(strip);
          if (add({ kind: 'state', targetId: s.id, rungs: need })) break;
        }
      }
    }
    return plan.map(strip);
  };
}
const strip = ({ kind, targetId, rungs }: PendingPurchase): PurchaseIntent => ({ kind, targetId, rungs });
const carry = (s: US_State) => minRungsForDominance(s.id, s.electoralVotes);
const groupWorth = (sid: string) => STATE_GROUPS.reduce((a, g) => (g.members.includes(sid) ? a + g.bonusPayout / g.totalEV : a), 0);
const SOUTH = new Set(['TX', 'FL', 'GA', 'NC', 'SC', 'AL', 'MS', 'LA', 'TN', 'AR', 'KY', 'VA', 'WV', 'OK', 'MO', 'OH', 'IN', 'KS', 'NE']);

export const DEV: Record<string, LabStrategy> = {
  // Megastates first, then fill in.
  big4: play({ want: (s) => s.electoralVotes * (MEGASTATE_IDS.has(s.id) ? 3 : 1), goal: (s, c) => Math.max(carry(s), c.rival(s) + 1) }),
  // Thin leads everywhere.
  breadth: play({ want: (s, c) => s.electoralVotes * (c.mine(s) > c.rival(s) ? 0.2 : 1), goal: (_s, c) => c.rival(_s) + 1 }),
  // Coalition income first, votes late.
  engine: play({ want: (s, c) => (c.left > 4 ? groupWorth(s.id) * s.electoralVotes * 3 : s.electoralVotes), goal: (s, c) => Math.max(carry(s), c.rival(s) + 1) }),
  // Whatever a rival holds, take it.
  denier: play({ want: (s, c) => s.electoralVotes * (c.rival(s) >= c.mine(s) && c.rival(s) > 0 ? 3 : 1), goal: (s, c) => c.rival(s) + 1 }),
  // Lock efficient states for good.
  fortress: play({ want: (s, c) => s.electoralVotes * (1 + c.mine(s) / secureAt(c.state, s)), goal: (s, c) => (c.mine(s) >= carry(s) ? secureAt(c.state, s) : carry(s)) }, 0.2),
};

export const HELD_OUT: Record<string, LabStrategy> = {
  // One region, held deep; the rest only if cheap.
  region: play({ want: (s) => s.electoralVotes * (SOUTH.has(s.id) ? 2.5 : 0.7), goal: (s, c) => Math.max(carry(s), c.rival(s) + 1) }),
  // Saves, then floods the last three rounds.
  surge: play({ want: (s, c) => s.electoralVotes * (c.left <= 3 && c.mine(s) <= c.rival(s) ? 2 : 1), goal: (s, c) => (c.left <= 3 ? c.rival(s) + 2 : carry(s)), spend: (c) => (c.left <= 3 ? 1 : 0.55) }),
  // National networks early, then a normal ground campaign.
  networks: play({ want: (s) => s.electoralVotes, goal: (s, c) => Math.max(carry(s), c.rival(s) + 1), networks: (c) => (c.left > 6 ? NATIONAL_GROUPS.slice(0, 2).map((g) => g.id) : []) }),
  // Defends thin leads and takes thin rival leads.
  margins: play({ want: (s, c) => s.electoralVotes * (Math.abs(c.mine(s) - c.rival(s)) <= 2 ? 2 : 0.6), goal: (s, c) => c.rival(s) + 2 }),
};

/** Legal but aimless: a floor every bot must beat. */
export const wanderer: LabStrategy = (state, id, rng) => {
  const intents: PurchaseIntent[] = [];
  for (let i = 0; i < 14; i++) intents.push({ kind: 'state', targetId: ALL_STATES[Math.floor(rng() * ALL_STATES.length)].id, rungs: 1 });
  return buildPlan(state, id, intents).pending.map(strip);
};
