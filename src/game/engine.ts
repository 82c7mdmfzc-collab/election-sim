/**
 * Pure game engine — no React, no side effects, no I/O.
 *
 * All functions are deterministic except resolveTurn / rollElection which
 * accept an injectable rng: () => number (defaults to Math.random).
 * This makes the engine fully testable and server-authoritative.
 *
 * Turn resolution order:
 *   1. Snapshot start-of-turn rung counts (for clash revert).
 *   2. Apply all players' purchases (rung increments + reachSeq stamps).
 *   3. Clash Revert: ≥2 players hit max rung in the same turn → cash forfeit,
 *      rungs reverted, securedBy stays null. Third players unaffected.
 *   4. Single max-rung reacher → securedBy[target] = playerId.
 *   5. recomputeDominance (3-rung gate + evaporation).
 *   6. payTurnIncome (national flat + group wallets + national-group bonuses).
 */

import {
  STATE_GROUPS,
  STATE_GROUPS_BY_STATE,
  NATIONAL_GROUPS,
  NATIONAL_GROUP_MAP,
  NATIONAL_INCOME,
  NATIONAL_BONUS_MIN_RUNGS,
  WIN_THRESHOLD,
  electionProbability,
  maxRungsFor,
  minRungsForDominance,
  rungCostFor,
  secureLevel,
} from './config';
import { CANDIDATE_MAP } from './candidates';
import { ALL_STATES, STATE_MAP } from './statesData';
import { electionDay, rulesFor, secureAt } from './rules';
import { ABILITIES, MACHINE_PAYOUTS } from './abilities';
import { NEIGHBOURS } from './neighbours';
import { DEBATE_PRIZE, SALE_MULT, headlineOn } from './headlines';
import type {
  CountStage,
  ElectoralResult,
  GameModifiers,
  GameState,
  NatRungMap,
  NatReachSeq,
  PendingPurchase,
  PlayerState,
  RungMap,
  ReachSeq,
  StateGroup,
  TurnEvent,
  TurnReport,
  US_State,
  WalletDraw,
} from './types';

// ── Deep-clone helpers ────────────────────────────────────────────────────────

function cloneRungMap(m: RungMap): RungMap {
  const out: RungMap = {};
  for (const k of Object.keys(m)) out[k] = { ...m[k] };
  return out;
}
function cloneNatRungMap(m: NatRungMap): NatRungMap {
  const out: NatRungMap = {};
  for (const k of Object.keys(m)) out[k] = { ...m[k] };
  return out;
}
function cloneSeq(m: ReachSeq): ReachSeq {
  const out: ReachSeq = {};
  for (const k of Object.keys(m)) out[k] = { ...m[k] };
  return out;
}
function cloneNatSeq(m: NatReachSeq): NatReachSeq {
  const out: NatReachSeq = {};
  for (const k of Object.keys(m)) out[k] = { ...m[k] };
  return out;
}
function clonePlayers(ps: PlayerState[]): PlayerState[] {
  return ps.map((p) => ({ ...p, groupWallets: { ...p.groupWallets } }));
}

// ── Cost calculation ──────────────────────────────────────────────────────────

/**
 * Compute the best affinity discount a player has for a geographic state,
 * looking across all State Groups the state belongs to.
 */
export function bestAffinityForState(
  player: PlayerState,
  stateId: string,
): number {
  const groups = STATE_GROUPS_BY_STATE[stateId] ?? [];
  if (groups.length === 0) return 0;
  // Most-favorable modifier across the state's groups. Member-groups the player
  // has no entry for count as 0 (neutral), so a cost penalty only bites when
  // EVERY group the state belongs to is penalised for this player.
  let best = -Infinity;
  for (const gid of groups) {
    const a = player.affinities[gid] ?? 0;
    if (a > best) best = a;
  }
  return best === -Infinity ? 0 : best;
}

/**
 * Total cost to buy `rungs` consecutive rungs in a geographic state,
 * starting at `startRung` (0-based; first rung to buy is startRung+1).
 */
export function calcStateCost(
  stateId: string,
  baseCampaignCost: number,
  startRung: number,
  rungsToBuy: number,
  affinityDiscount: number,
  modifiers?: GameModifiers,
): number {
  let total = 0;
  for (let i = 1; i <= rungsToBuy; i++) {
    const rungIndex = startRung + i; // 1-based
    total += rungCostFor(stateId, baseCampaignCost, rungIndex, affinityDiscount, modifiers);
  }
  return total;
}

/**
 * Total cost to buy `rungs` consecutive rungs in a national group,
 * starting at `startRung`. Cost per rung = group.rungCost (flat).
 * Best affinity across national group ids is applied.
 */
export function calcNationalCost(
  groupId: string,
  _startRung: number,
  rungsToBuy: number,
  player: PlayerState,
): number {
  const g = NATIONAL_GROUP_MAP[groupId];
  if (!g) return Infinity;
  const discount = player.affinities[groupId] ?? 0;
  return Math.round(g.rungCost * rungsToBuy * (1 - discount));
}

// ── Entry gatekeeper ──────────────────────────────────────────────────────────

/** Max rungs purchasable in a target this turn given start-of-turn count. */
export function maxBuyableThisTurn(
  startRung: number,
  maxRungs: number,
  modifiers?: GameModifiers,
  stateId?: string,
): number {
  if (stateId && modifiers?.openStates?.[stateId]) return maxRungs - startRung; // Ground Game ability
  if (startRung >= 1) return maxRungs - startRung;            // uncapped sprint
  if (modifiers?.entryCapLifted) return maxRungs - startRung; // Ground Game: no entry cap
  return maxRungs === 16 || (modifiers?.shortLadder && maxRungs === 12) ? 3 : 2;                             // entry cap
}

// ── Wallet split ──────────────────────────────────────────────────────────────

/**
 * Compute how to split a cost across a player's wallets for a state purchase.
 * Drains matching group wallets in alphabetical order, then nationalCash.
 * Returns null if total funds are insufficient.
 *
 * Does NOT mutate the player — returns draw instructions and remaining balances.
 */
export function computeWalletSplit(
  player: PlayerState,
  stateId: string,
  cost: number,
): { walletDraw: WalletDraw[]; nationalDrain: number } | null {
  const groupIds = STATE_GROUPS_BY_STATE[stateId] ?? []; // already alphabetical
  const walletDraw: WalletDraw[] = [];
  let remaining = cost;

  const tempWallets = { ...player.groupWallets };

  for (const gid of groupIds) {
    if (remaining <= 0) break;
    const available = tempWallets[gid] ?? 0;
    if (available <= 0) continue;
    const take = Math.min(available, remaining);
    walletDraw.push({ wallet: gid, amount: take });
    tempWallets[gid] -= take;
    remaining -= take;
  }

  if (remaining > player.nationalCash) return null; // insufficient funds

  const nationalDrain = remaining;
  if (nationalDrain > 0) walletDraw.push({ wallet: 'NATIONAL', amount: nationalDrain });

  return { walletDraw, nationalDrain };
}

/** Apply a walletDraw to a player (mutates in place — call on a clone). */
export function applyWalletDraw(player: PlayerState, draw: WalletDraw[]): void {
  for (const d of draw) {
    if (d.wallet === 'NATIONAL') {
      player.nationalCash -= d.amount;
    } else {
      player.groupWallets[d.wallet] = (player.groupWallets[d.wallet] ?? 0) - d.amount;
    }
  }
}

// ── Validation ────────────────────────────────────────────────────────────────

export interface ValidationError { reason: string }

/**
 * Validate a proposed purchase against the current game state.
 * Does NOT mutate state. Returns null if valid, error object otherwise.
 *
 * startRungs is the rung count at the *start of the turn* (used for gatekeeper).
 * pendingRungs is additional rungs already queued for this target this turn.
 */
export function validatePurchase(
  player: PlayerState,
  pendingCostTotal: number, // total cost already committed this turn
  params: {
    kind: 'state' | 'national';
    targetId: string;
    rungsToBuy: number;
    startRung: number;      // snapshot from start of turn
    pendingRungs: number;   // rungs already allocated to this target this turn
  },
  modifiers?: GameModifiers,
): ValidationError | null {
  const { kind, targetId, rungsToBuy, startRung, pendingRungs } = params;

  if (rungsToBuy < 1) return { reason: 'Must buy at least 1 rung.' };

  if (kind === 'state') {
    const usState = STATE_MAP[targetId];
    if (!usState) return { reason: `Unknown state: ${targetId}` };
    const maxRungs = secureLevel(targetId, usState.electoralVotes, modifiers);
    const cap = maxBuyableThisTurn(startRung, maxRungs, modifiers, targetId);
    const totalAfterBuy = pendingRungs + rungsToBuy;
    if (totalAfterBuy > cap) {
      return { reason: `Entry gatekeeper: can only buy ${cap} rung(s) this turn (already queued ${pendingRungs}).` };
    }
    if (startRung + totalAfterBuy > maxRungs) {
      return { reason: `Exceeds max rungs (${maxRungs}).` };
    }
    const discount = bestAffinityForState(player, targetId);
    const cost = calcStateCost(targetId, usState.baseCampaignCost, startRung + pendingRungs, rungsToBuy, discount, modifiers);
    const totalCash = player.nationalCash + Object.values(player.groupWallets).reduce((a, b) => a + b, 0);
    if (pendingCostTotal + cost > totalCash) {
      return { reason: 'Insufficient funds.' };
    }
  } else {
    const g = NATIONAL_GROUP_MAP[targetId];
    if (!g) return { reason: `Unknown national group: ${targetId}` };
    const maxRungs = g.maxRungs;
    const cap = maxBuyableThisTurn(startRung, maxRungs, modifiers);
    const totalAfterBuy = pendingRungs + rungsToBuy;
    if (totalAfterBuy > cap) {
      return { reason: `Entry gatekeeper: can only buy ${cap} rung(s) this turn.` };
    }
    if (startRung + totalAfterBuy > maxRungs) {
      return { reason: `Exceeds max rungs (${maxRungs}).` };
    }
    const cost = calcNationalCost(targetId, startRung + pendingRungs, rungsToBuy, player);
    if (pendingCostTotal + cost > player.nationalCash) {
      return { reason: 'Insufficient national cash (national groups draw from nationalCash only).' };
    }
  }

  return null;
}

// ── Dominance ─────────────────────────────────────────────────────────────────

/**
 * Determine which player leads a state for dominance-tally purposes.
 * A player must have ≥ 3 rungs AND have the highest rung count (tie → lowest reachSeq).
 * Returns null if no player qualifies.
 */
function stateLeaderForDominance(
  stateId: string,
  rungs: RungMap,
  reachSeq: ReachSeq,
  activePlayers: PlayerState[],
  leadIsEnough = false,
): string | null {
  const stateEV = STATE_MAP[stateId]?.electoralVotes ?? 0;
  const minRungs = leadIsEnough ? 1 : minRungsForDominance(stateId, stateEV);
  let bestPlayer: string | null = null;
  let bestRungs = minRungs - 1; // must strictly exceed minRungs-1
  let bestSeq = Infinity;

  for (const p of activePlayers) {
    const r = rungs[stateId]?.[p.id] ?? 0;
    if (r < minRungs) continue;
    if (r > bestRungs || (r === bestRungs && (reachSeq[stateId]?.[p.id] ?? 0) < bestSeq)) {
      bestRungs = r;
      bestPlayer = p.id;
      bestSeq = reachSeq[stateId]?.[p.id] ?? 0;
    }
  }
  return bestPlayer;
}

/**
 * Recompute State Group dominance for all groups.
 * Applies the Evaporation Penalty: if a player loses dominance, their wallet → $0.
 * Mutates players in place (call on clones).
 */
export function recomputeDominance(
  rungs: RungMap,
  reachSeq: ReachSeq,
  players: PlayerState[],
  prevDominance: Record<string, string | null>,
  leadIsEnough = false,
): Record<string, string | null> {
  const activePlayers = players.filter((p) => !p.eliminated);
  const newDominance: Record<string, string | null> = {};

  for (const g of STATE_GROUPS) {
    // Count EVs per player (only states where they lead with ≥3 rungs)
    const evCount: Record<string, number> = {};
    for (const p of activePlayers) evCount[p.id] = 0;

    for (const sid of g.members) {
      const leader = stateLeaderForDominance(sid, rungs, reachSeq, activePlayers, leadIsEnough);
      if (leader) {
        const stateEv = STATE_MAP[sid]?.electoralVotes ?? 0;
        evCount[leader] = (evCount[leader] ?? 0) + stateEv;
      }
    }

    // Dominant player: strictly >50% of group totalEV
    let dominant: string | null = null;
    for (const p of activePlayers) {
      if ((evCount[p.id] ?? 0) > g.totalEV * 0.5) {
        dominant = p.id;
        break;
      }
    }
    newDominance[g.id] = dominant;

    // Evaporation: previous holder who just lost dominance → wallet $0
    const prev = prevDominance[g.id];
    if (prev && prev !== dominant) {
      const loser = players.find((p) => p.id === prev);
      if (loser) loser.groupWallets[g.id] = 0;
    }
  }

  return newDominance;
}

/**
 * Per-player progress toward dominating a single State Group, for UI display.
 * `evByPlayer[id]` = total EV of member states that player currently leads for
 * dominance (≥ min rungs, highest count). A player dominates when their count is
 * strictly greater than `threshold` (= half the group's total EV). Uses the same
 * `stateLeaderForDominance` rule as `recomputeDominance`, so bars match the game.
 */
export function groupDominanceProgress(
  group: StateGroup,
  rungs: RungMap,
  reachSeq: ReachSeq,
  players: PlayerState[],
  leadIsEnough = false,
): { evByPlayer: Record<string, number>; totalEV: number; threshold: number } {
  const activePlayers = players.filter((p) => !p.eliminated);
  const evByPlayer: Record<string, number> = {};
  for (const p of activePlayers) evByPlayer[p.id] = 0;

  for (const sid of group.members) {
    const leader = stateLeaderForDominance(sid, rungs, reachSeq, activePlayers, leadIsEnough);
    if (leader) {
      const ev = STATE_MAP[sid]?.electoralVotes ?? 0;
      evByPlayer[leader] = (evByPlayer[leader] ?? 0) + ev;
    }
  }

  return { evByPlayer, totalEV: group.totalEV, threshold: group.totalEV * 0.5 };
}

// ── Income ────────────────────────────────────────────────────────────────────

export function payTurnIncome(
  players: PlayerState[],
  dominance: Record<string, string | null>,
  natRungs: NatRungMap,
  natReachSeq: NatReachSeq,
  modifiers?: GameModifiers,
): void {
  const activePlayers = players.filter((p) => !p.eliminated);
  const incomeMult = modifiers?.incomeMult ?? 1;         // High Turnout
  const coalitionMult = modifiers?.coalitionPayoutMult ?? 1; // Coalition Windfall
  const nationalMult = modifiers?.nationalBonusMult ?? 1;    // Lobby Frenzy

  for (const p of activePlayers) {
    const base = p.baseIncome ?? CANDIDATE_MAP[p.candidateId]?.baseIncome ?? NATIONAL_INCOME;
    p.nationalCash += Math.round(base * incomeMult);
  }

  // State group wallet bonuses (scaled by the player's profit modifier)
  for (const g of STATE_GROUPS) {
    const dom = dominance[g.id];
    if (!dom) continue;
    const player = players.find((p) => p.id === dom);
    if (player && !player.eliminated) {
      const boost = modifiers?.coalitionBoost?.[g.id] ?? 1; // headline payday
      const payout = Math.round(g.bonusPayout * coalitionMult * boost * (1 + (player.payoutModifiers[g.id] ?? 0)));
      player.groupWallets[g.id] = (player.groupWallets[g.id] ?? 0) + payout;
    }
  }

  // National group bonuses (leader with ≥ NATIONAL_BONUS_MIN_RUNGS rungs)
  for (const g of NATIONAL_GROUPS) {
    let leader: string | null = null;
    let leaderRungs = NATIONAL_BONUS_MIN_RUNGS - 1; // must reach the threshold
    let leaderSeq = Infinity;

    for (const p of activePlayers) {
      const r = natRungs[g.id]?.[p.id] ?? 0;
      if (r < NATIONAL_BONUS_MIN_RUNGS) continue;
      const seq = natReachSeq[g.id]?.[p.id] ?? 0;
      if (r > leaderRungs || (r === leaderRungs && seq < leaderSeq)) {
        leader = p.id;
        leaderRungs = r;
        leaderSeq = seq;
      }
    }

    if (leader) {
      const player = players.find((p) => p.id === leader);
      if (player) {
        const payout = Math.round(g.turnBonus * nationalMult * (1 + (player.payoutModifiers[g.id] ?? 0)));
        player.nationalCash += payout;
      }
    }
  }
}

// ── Electoral tally ───────────────────────────────────────────────────────────

/**
 * Compute each player's EV score.
 * - Secured states → guaranteed EVs.
 * - Unlocked states → highest rung holder (tie → lowest reachSeq), any rung count qualifies.
 * - National groups contribute no EVs.
 * Note: the 3-rung rule only gates State Group dominance, NOT the EV tally.
 */
export function tallyElectoralVotes(state: GameState): ElectoralResult {
  const rules = rulesFor(state);
  const activePlayers = state.players.filter((p) => !p.eliminated);
  const { evByPlayer, stateLeaders } = countVotes(state, activePlayers, rules.votesNeedCarry);

  const threshold = state.modifiers?.winThreshold ?? WIN_THRESHOLD; // Landslide Line
  let winner: string | null = null;
  if (rules.version === 1) {
    // v1: first seat at the line (kept exactly for matches started before 2.0).
    winner = activePlayers.find((p) => (evByPlayer[p.id] ?? 0) >= threshold)?.id ?? null;
  } else {
    const ranked = rankPlayers(state, activePlayers, evByPlayer, stateLeaders).order;
    if (ranked[0] && (evByPlayer[ranked[0]] ?? 0) >= threshold) winner = ranked[0];
  }
  return { evByPlayer, stateLeaders, winner };
}

/** Who takes each state among `active`, and the electoral votes that gives them. */
function countVotes(
  state: GameState,
  active: PlayerState[],
  needCarry: boolean,
): { evByPlayer: Record<string, number>; stateLeaders: Record<string, string | null> } {
  const activeIds = new Set(active.map((p) => p.id));
  const evByPlayer: Record<string, number> = {};
  for (const p of active) evByPlayer[p.id] = 0;
  const stateLeaders: Record<string, string | null> = {};

  for (const usState of ALL_STATES) {
    const sid = usState.id;
    const locked = state.securedBy[sid] ?? state.calledStates?.[sid];
    let leader: string | null = null;
    if (locked != null && activeIds.has(locked)) {
      leader = locked;
    } else {
      const min = needCarry ? minRungsForDominance(sid, usState.electoralVotes) : 1;
      let leaderRungs = 0;
      let leaderSeq = Infinity;
      for (const p of active) {
        const r = state.rungs[sid]?.[p.id] ?? 0;
        if (r < min) continue;
        const seq = state.reachSeq[sid]?.[p.id] ?? 0;
        if (r > leaderRungs || (r === leaderRungs && seq < leaderSeq)) {
          leader = p.id;
          leaderRungs = r;
          leaderSeq = seq;
        } else if (r === leaderRungs && seq === leaderSeq) {
          leader = null; // dead heat, reached in the same round: nobody takes it
        }
      }
    }
    stateLeaders[sid] = leader;
    if (leader) evByPlayer[leader] += usState.electoralVotes;
  }
  return { evByPlayer, stateLeaders };
}

/**
 * Order players best to worst: votes, then states taken, then total influence in
 * them, then who reached this vote total first, then a draw from the match seed.
 * Seat order never matters.
 */
function rankPlayers(
  state: GameState,
  active: PlayerState[],
  evByPlayer: Record<string, number>,
  stateLeaders: Record<string, string | null>,
): { order: string[]; tiebreak?: ElectoralResult['tiebreak'] } {
  const facts = active.map((p) => {
    let states = 0;
    let influence = 0;
    for (const s of ALL_STATES) {
      if (stateLeaders[s.id] !== p.id) continue;
      states++;
      influence += state.rungs[s.id]?.[p.id] ?? 0;
    }
    let draw = (state.matchSeed ?? 1) | 0;
    for (let i = 0; i < p.id.length; i++) draw = Math.imul(draw ^ p.id.charCodeAt(i), 16777619);
    return {
      id: p.id,
      ev: evByPlayer[p.id] ?? 0,
      keys: [states, influence, -(state.evReached?.[p.id]?.round ?? 999), draw >>> 0],
    };
  });
  const reasons = ['states', 'influence', 'earliest', 'draw'] as const;
  facts.sort((a, b) => {
    if (a.ev !== b.ev) return b.ev - a.ev;
    const k = a.keys.findIndex((v, i) => v !== b.keys[i]);
    return k < 0 ? 0 : b.keys[k] - a.keys[k];
  });
  let tiebreak: ElectoralResult['tiebreak'];
  if (facts.length > 1 && facts[0].ev === facts[1].ev) {
    const k = facts[0].keys.findIndex((v, i) => v !== facts[1].keys[i]);
    tiebreak = reasons[Math.max(0, k)];
  }
  return { order: facts.map((f) => f.id), tiebreak };
}

/**
 * The full count (Rules 2.0). Leaders take every state. If nobody has the votes
 * and three or more campaigns remain, last place drops out and each of their
 * states passes to the next campaign there; repeat. Always returns a winner.
 */
export function fullCount(state: GameState): ElectoralResult {
  const threshold = state.modifiers?.winThreshold ?? WIN_THRESHOLD;
  let active = state.players.filter((p) => !p.eliminated);
  const stages: CountStage[] = [];
  for (;;) {
    const { evByPlayer, stateLeaders } = countVotes(state, active, false);
    if (rulesFor(state).unclaimedFollow) followNeighbours(evByPlayer, stateLeaders);
    const { order, tiebreak } = rankPlayers(state, active, evByPlayer, stateLeaders);
    const top = order[0];
    const reached = top != null && evByPlayer[top] >= threshold;
    if (reached || active.length <= 2) {
      stages.push({ evByPlayer, stateLeaders });
      return {
        evByPlayer, stateLeaders, stages, winner: top ?? null,
        decidedBy: tiebreak ? 'tiebreak' : !reached ? 'plurality' : stages.length > 1 ? 'transfer' : 'majority',
        ...(tiebreak ? { tiebreak } : {}),
      };
    }
    const eliminated = order[order.length - 1];
    stages.push({ evByPlayer, stateLeaders, eliminated });
    active = active.filter((p) => p.id !== eliminated);
  }
}

/**
 * States nobody invested in go to whoever took most electoral votes in the states
 * around them, working outward one ring at a time. An even split stays uncalled
 * until a later ring settles it. Mutates both arguments.
 */
export function followNeighbours(
  evByPlayer: Record<string, number>,
  stateLeaders: Record<string, string | null>,
): string[] {
  const followed: string[] = [];
  for (;;) {
    const wave: [US_State, string][] = [];
    for (const s of ALL_STATES) {
      if (stateLeaders[s.id]) continue;
      const pull: Record<string, number> = {};
      for (const n of NEIGHBOURS[s.id] ?? []) {
        const owner = stateLeaders[n];
        if (owner) pull[owner] = (pull[owner] ?? 0) + EV_BY_STATE[n];
      }
      const ranked = Object.entries(pull).sort((a, b) => b[1] - a[1]);
      if (ranked.length > 0 && ranked[0][1] !== ranked[1]?.[1]) wave.push([s, ranked[0][0]]);
    }
    if (wave.length === 0) return followed;
    for (const [s, owner] of wave) {
      stateLeaders[s.id] = owner;
      evByPlayer[owner] = (evByPlayer[owner] ?? 0) + s.electoralVotes;
      followed.push(s.id);
    }
  }
}

const EV_BY_STATE: Record<string, number> = Object.fromEntries(ALL_STATES.map((s) => [s.id, s.electoralVotes]));

/** This round's rule modifiers: the match's own plus any headline in force. */
export function roundModifiers(state: GameState): GameModifiers | undefined {
  const base = rulesFor(state).shortLadder ? { ...state.modifiers, shortLadder: true } : state.modifiers;
  const h = headlineOn(state, state.turn);
  if (!h || h.kind === 'debate') return base;
  if (h.kind === 'payday') return { ...base, coalitionBoost: { [h.targetId]: 2 } };
  const mults: Record<string, number> = {};
  for (const sid of STATE_GROUPS.find((g) => g.id === h.targetId)?.members ?? []) mults[sid] = SALE_MULT;
  return { ...base, stateCostMults: mults };
}

// ── Rules 2.0 actions ─────────────────────────────────────────────────────────

/** The rival with most influence in a state, or null. */
export function topRival(state: GameState, stateId: string, playerId: string): string | null {
  let best: string | null = null;
  let most = 0;
  for (const p of state.players) {
    if (p.eliminated || p.id === playerId) continue;
    const r = state.rungs[stateId]?.[p.id] ?? 0;
    if (r > most) { best = p.id; most = r; }
  }
  return best;
}

/** Wallet movements for Machine Politics: reserves out, cash in (negative = received). */
export function machineDraw(state: GameState, player: PlayerState): WalletDraw[] {
  const draw: WalletDraw[] = [];
  let cash = 0;
  for (const g of STATE_GROUPS) {
    const held = player.groupWallets[g.id] ?? 0;
    if (held > 0) { draw.push({ wallet: g.id, amount: held }); cash += held; }
    if (state.stateGroupDominance[g.id] === player.id) {
      cash += Math.round(g.bonusPayout * MACHINE_PAYOUTS * rulesFor(state).coalitionMult * (1 + (player.payoutModifiers[g.id] ?? 0)));
    }
  }
  draw.push({ wallet: 'NATIONAL', amount: -cash });
  return draw;
}

// ── Turn resolution ───────────────────────────────────────────────────────────

/**
 * Simultaneous turn resolution.
 *
 * purchasesByPlayer: Record<playerId, PendingPurchase[]>
 * The wallet draws inside each PendingPurchase have already been computed
 * (by the store during the allocation phase) and are now just applied here.
 *
 * Returns the new authoritative GameState.
 */
export function resolveTurn(
  state: GameState,
  purchasesByPlayer: Record<string, PendingPurchase[]>,
): { state: GameState; report: TurnReport } {
  if (rulesFor(state).version === 2) return resolveTurnV2(state, purchasesByPlayer);
  const clashedStates: string[] = [];
  const clashedNational: string[] = [];
  const newlySecured: TurnReport['newlySecured'] = [];

  const nextPlayers = clonePlayers(state.players);
  const nextRungs = cloneRungMap(state.rungs);
  const nextNatRungs = cloneNatRungMap(state.natRungs);
  const nextReachSeq = cloneSeq(state.reachSeq);
  const nextNatReachSeq = cloneNatSeq(state.natReachSeq);
  const nextSecured = { ...state.securedBy };
  const nextNatSecured = { ...state.natSecuredBy };
  let nextSeq = state.seqCounter;

  // Snapshot start-of-turn rungs for clash detection
  const startStateRungs = cloneRungMap(state.rungs);
  const startNatRungs = cloneNatRungMap(state.natRungs);

  // ── Step 1: Apply wallet draws and rung increments ──────────────────────────
  for (const [playerId, purchases] of Object.entries(purchasesByPlayer)) {
    const player = nextPlayers.find((p) => p.id === playerId);
    if (!player) continue;

    for (const purchase of purchases) {
      // Apply the pre-computed wallet draw
      applyWalletDraw(player, purchase.walletDraw);

      if (purchase.kind === 'state') {
        const sid = purchase.targetId;
        const prev = nextRungs[sid]?.[playerId] ?? 0;
        const next = prev + purchase.rungs;
        if (!nextRungs[sid]) nextRungs[sid] = {};
        nextRungs[sid][playerId] = next;
        nextSeq++;
        if (!nextReachSeq[sid]) nextReachSeq[sid] = {};
        nextReachSeq[sid][playerId] = nextSeq;
      } else {
        const gid = purchase.targetId;
        const prev = nextNatRungs[gid]?.[playerId] ?? 0;
        const next = prev + purchase.rungs;
        if (!nextNatRungs[gid]) nextNatRungs[gid] = {};
        nextNatRungs[gid][playerId] = next;
        nextSeq++;
        if (!nextNatReachSeq[gid]) nextNatReachSeq[gid] = {};
        nextNatReachSeq[gid][playerId] = nextSeq;
      }
    }
  }

  // ── Step 2: Clash detection and revert ─────────────────────────────────────
  // A clash fires when ≥2 players who bought rungs this turn land on the SAME
  // end rung count (e.g. both reach 5/12, or both reach 8/8). Players who end
  // on different rung counts keep their progress. Cash is always forfeit for
  // clashers (no refund — wallet draw already applied). Non-buyers are unaffected.
  for (const usState of ALL_STATES) {
    const sid = usState.id;

    // Players who bought at least 1 rung this turn in this state
    const buyers = nextPlayers.filter((p) => {
      return (nextRungs[sid]?.[p.id] ?? 0) > (startStateRungs[sid]?.[p.id] ?? 0);
    });

    // Group buyers by their end rung count
    const byEndRung = new Map<number, typeof buyers>();
    for (const p of buyers) {
      const endRung = nextRungs[sid]?.[p.id] ?? 0;
      if (!byEndRung.has(endRung)) byEndRung.set(endRung, []);
      byEndRung.get(endRung)!.push(p);
    }

    // Revert every group where ≥2 buyers landed on the same rung
    const revertedIds = new Set<string>();
    for (const [, group] of byEndRung) {
      if (group.length >= 2) {
        for (const p of group) {
          nextRungs[sid][p.id] = startStateRungs[sid]?.[p.id] ?? 0;
          nextReachSeq[sid][p.id] = state.reachSeq[sid]?.[p.id] ?? 0;
          revertedIds.add(p.id);
        }
      }
    }
    if (revertedIds.size > 0) clashedStates.push(sid);

    // Any non-reverted solo buyer who reached max rung secures the state
    const securer = buyers.find(
      (p) => !revertedIds.has(p.id) && (nextRungs[sid]?.[p.id] ?? 0) >= usState.maxRungs,
    );
    if (securer) {
      nextSecured[sid] = securer.id;
      newlySecured.push({ kind: 'state', targetId: sid, playerId: securer.id });
    }
  }

  // National groups — identical clash rule
  for (const g of NATIONAL_GROUPS) {
    const gid = g.id;

    const buyers = nextPlayers.filter((p) => {
      return (nextNatRungs[gid]?.[p.id] ?? 0) > (startNatRungs[gid]?.[p.id] ?? 0);
    });

    const byEndRung = new Map<number, typeof buyers>();
    for (const p of buyers) {
      const endRung = nextNatRungs[gid]?.[p.id] ?? 0;
      if (!byEndRung.has(endRung)) byEndRung.set(endRung, []);
      byEndRung.get(endRung)!.push(p);
    }

    const revertedIds = new Set<string>();
    for (const [, group] of byEndRung) {
      if (group.length >= 2) {
        for (const p of group) {
          nextNatRungs[gid][p.id] = startNatRungs[gid]?.[p.id] ?? 0;
          nextNatReachSeq[gid][p.id] = state.natReachSeq[gid]?.[p.id] ?? 0;
          revertedIds.add(p.id);
        }
      }
    }
    if (revertedIds.size > 0) clashedNational.push(gid);

    const securer = buyers.find(
      (p) => !revertedIds.has(p.id) && (nextNatRungs[gid]?.[p.id] ?? 0) >= g.maxRungs,
    );
    if (securer) {
      nextNatSecured[gid] = securer.id;
      newlySecured.push({ kind: 'national', targetId: gid, playerId: securer.id });
    }
  }

  // ── October Surprise modifier: knock a rung off the tightest unsecured state ─
  // Runs on the settled board (post purchases/clash/secure) but before dominance +
  // income, so the knockdown can flip who dominates and gets paid this turn.
  if (state.modifiers?.octoberSurprise && state.turn >= 3) {
    applyOctoberSurprise(nextRungs, nextReachSeq, nextSecured, nextPlayers);
  }

  // ── Step 3: Recompute dominance (with evaporation) ────────────────────────
  const nextDominance = recomputeDominance(
    nextRungs,
    nextReachSeq,
    nextPlayers,
    state.stateGroupDominance,
  );

  // Snapshot nationalCash after purchases+evaporation, before income is paid.
  // Computing income as (post-income - post-purchase) gives gross income earned
  // this turn, excluding purchase costs (which were already spent).
  const afterPurchaseCash: Record<string, number> = Object.fromEntries(
    nextPlayers.map((p) => [p.id, p.nationalCash]),
  );

  // ── Step 4: Pay turn income ───────────────────────────────────────────────
  payTurnIncome(nextPlayers, nextDominance, nextNatRungs, nextNatReachSeq, state.modifiers);

  const incomeByPlayer: Record<string, number> = {};
  for (const p of nextPlayers) {
    incomeByPlayer[p.id] = p.nationalCash - (afterPurchaseCash[p.id] ?? 0);
  }

  const nextState: GameState = {
    ...state,
    seqCounter: nextSeq,
    players: nextPlayers,
    rungs: nextRungs,
    natRungs: nextNatRungs,
    reachSeq: nextReachSeq,
    natReachSeq: nextNatReachSeq,
    securedBy: nextSecured,
    natSecuredBy: nextNatSecured,
    stateGroupDominance: nextDominance,
  };

  return {
    state: nextState,
    report: { clashedStates, clashedNational, newlySecured, incomeByPlayer },
  };
}

/**
 * Rules 2.0 round resolution. Order: actions, purchases, Hold the Line, collisions
 * (part refunded), securing, October Surprise, coalitions, income, headline prize.
 * Produces an ordered event list that the recap plays back.
 */
function resolveTurnV2(
  state: GameState,
  purchasesByPlayer: Record<string, PendingPurchase[]>,
): { state: GameState; report: TurnReport } {
  const rules = rulesFor(state);
  const players = clonePlayers(state.players);
  const byId = new Map(players.map((p) => [p.id, p]));
  const rungs = cloneRungMap(state.rungs);
  const natRungs = cloneNatRungMap(state.natRungs);
  const reachSeq = cloneSeq(state.reachSeq);
  const natReachSeq = cloneNatSeq(state.natReachSeq);
  const securedBy = { ...state.securedBy };
  const natSecuredBy = { ...state.natSecuredBy };
  const abilityUsed = { ...state.abilityUsed };
  const events: TurnEvent[] = [];
  const clashedStates: string[] = [];
  const clashedNational: string[] = [];
  const newlySecured: TurnReport['newlySecured'] = [];
  const seq = state.seqCounter + 1; // everyone moves at once, so a round shares one stamp

  const active = players.filter((p) => !p.eliminated);
  const plans = active.map((p) => ({ player: p, items: purchasesByPlayer[p.id] ?? [] }));
  const before = countVotes(state, active, rules.votesNeedCarry).stateLeaders;

  const giveBack = (player: PlayerState, items: PendingPurchase[]): { refund: number; lost: number } => {
    let refund = 0;
    let paid = 0;
    for (const item of items) for (const d of item.walletDraw) {
      const back = Math.floor(d.amount * rules.clashRefund);
      paid += d.amount;
      refund += back;
      if (d.wallet === 'NATIONAL') player.nationalCash += back;
      else player.groupWallets[d.wallet] = (player.groupWallets[d.wallet] ?? 0) + back;
    }
    return { refund, lost: paid - refund };
  };

  // 1. Pay for everything and declare abilities.
  const holds: Record<string, string[]> = {};
  const passage: Record<string, string> = {};
  for (const { player, items } of plans) {
    for (const item of items) {
      applyWalletDraw(player, item.walletDraw);
      if (item.kind !== 'ability') continue;
      abilityUsed[player.id] = true;
      events.push({ type: 'ability', playerId: player.id, targetId: item.targetId });
      const kind = ABILITIES[player.candidateId]?.archetype;
      if (kind === 'hold') (holds[item.targetId] ??= []).push(player.id);
      if (kind === 'passage') passage[player.id] = item.targetId;
    }
  }

  // 2. Influence, by target.
  const settle = (
    national: boolean,
    targetId: string,
    maxRungs: number,
    board: RungMap,
    seqs: ReachSeq,
    secured: Record<string, string | null>,
  ) => {
    let entries = plans
      .map(({ player, items }) => {
        const bought = items.filter((i) => i.kind === (national ? 'national' : 'state') && i.targetId === targetId);
        const from = board[targetId]?.[player.id] ?? 0;
        return { player, bought, from, to: from + bought.reduce((a, i) => a + i.rungs, 0) };
      })
      .filter((e) => e.bought.length > 0);
    if (entries.length === 0) return;

    const holder = !national && holds[targetId]?.length === 1 ? holds[targetId][0] : null;
    if (holder) {
      for (const e of entries.filter((x) => x.player.id !== holder)) {
        const { refund } = giveBack(e.player, e.bought);
        events.push({ type: 'blocked', playerId: e.player.id, byId: holder, targetId, refund });
      }
      entries = entries.filter((x) => x.player.id === holder);
    }

    const levels = new Map<number, typeof entries>();
    for (const e of entries) levels.set(e.to, [...(levels.get(e.to) ?? []), e]);
    for (const group of levels.values()) {
      const protectedOnes = national ? [] : group.filter((e) => passage[e.player.id] === targetId);
      // Only a tie for the lead collides; campaigns level with each other behind
      // someone else both keep what they paid for.
      const top = Math.max(...active.map((p) => entries.find((e) => e.player === p)?.to ?? board[targetId]?.[p.id] ?? 0));
      const bounced = group.length < 2 || group[0].to < top ? [] : protectedOnes.length === 1 ? group.filter((e) => e !== protectedOnes[0]) : group;
      if (bounced.length > 0) {
        let refund = 0;
        let lost = 0;
        for (const e of bounced) {
          const back = giveBack(e.player, e.bought);
          refund += back.refund;
          lost += back.lost;
          e.to = e.from;
        }
        (national ? clashedNational : clashedStates).push(targetId);
        events.push({ type: 'clash', targetId, national, playerIds: group.map((e) => e.player.id), refund, lost });
      }
      for (const e of group) {
        if (e.to === e.from) continue;
        (board[targetId] ??= {})[e.player.id] = e.to;
        (seqs[targetId] ??= {})[e.player.id] = seq;
        events.push({
          type: 'gain', playerId: e.player.id, targetId, national, from: e.from, to: e.to,
          cost: e.bought.reduce((a, i) => a + i.cost, 0),
        });
        if (e.to >= maxRungs) {
          secured[targetId] = e.player.id;
          newlySecured.push({ kind: national ? 'national' : 'state', targetId, playerId: e.player.id });
          events.push({ type: 'secure', playerId: e.player.id, targetId, national });
        }
      }
    }
  };
  for (const s of ALL_STATES) settle(false, s.id, secureAt(state, s), rungs, reachSeq, securedBy);
  for (const g of NATIONAL_GROUPS) settle(true, g.id, g.maxRungs, natRungs, natReachSeq, natSecuredBy);

  if (state.modifiers?.octoberSurprise && state.turn >= 3) {
    applyOctoberSurprise(rungs, reachSeq, securedBy, players);
  }

  // 3. Coalitions and income.
  const dominance = recomputeDominance(rungs, reachSeq, players, state.stateGroupDominance, !rules.coalitionNeedsCarry);
  for (const g of STATE_GROUPS) {
    const from = state.stateGroupDominance[g.id] ?? null;
    if (from !== dominance[g.id]) events.push({ type: 'coalition', groupId: g.id, from, to: dominance[g.id] });
  }
  const cashBefore = Object.fromEntries(players.map((p) => [p.id, p.nationalCash]));
  const mods = roundModifiers(state);
  payTurnIncome(players, dominance, natRungs, natReachSeq, {
    ...mods, incomeMult: (mods?.incomeMult ?? 1) * rules.incomeMult,
    coalitionPayoutMult: (mods?.coalitionPayoutMult ?? 1) * rules.coalitionMult,
    nationalBonusMult: (mods?.nationalBonusMult ?? 1) * rules.networkMult,
  });

  const next: GameState = {
    ...state, seqCounter: seq, players, rungs, natRungs, reachSeq, natReachSeq,
    securedBy, natSecuredBy, stateGroupDominance: dominance, abilityUsed,
  };

  // 4. Votes after the round: flips, debate prize, tiebreak record, early finish.
  const { evByPlayer, stateLeaders } = countVotes(next, active, rules.votesNeedCarry);
  for (const s of ALL_STATES) {
    const to = stateLeaders[s.id];
    if (to && to !== before[s.id]) events.push({ type: 'flip', targetId: s.id, from: before[s.id], to, ev: s.electoralVotes });
  }
  const headline = headlineOn(state, state.turn);
  const prizeTo = headline?.kind === 'debate' ? stateLeaders[headline.targetId] : null;
  if (headline && prizeTo) {
    byId.get(prizeTo)!.nationalCash += DEBATE_PRIZE;
    events.push({ type: 'headline', playerId: prizeTo, targetId: headline.targetId, amount: DEBATE_PRIZE });
  }
  next.evReached = Object.fromEntries(active.map((p) => {
    const prev = state.evReached?.[p.id];
    const ev = evByPlayer[p.id];
    return [p.id, prev?.ev === ev ? prev : { ev, round: state.turn }];
  }));
  next.history = [...(state.history ?? []), {
    round: state.turn, ev: evByPlayer,
    flips: ALL_STATES.filter((s) => stateLeaders[s.id] && stateLeaders[s.id] !== before[s.id]).map((s) => [s.id, stateLeaders[s.id]!] as [string, string]),
  }];
  if (rules.clinch) {
    const line = state.modifiers?.winThreshold ?? WIN_THRESHOLD;
    const safe: Record<string, number> = {};
    for (const s of ALL_STATES) {
      const owner = securedBy[s.id];
      if (owner) safe[owner] = (safe[owner] ?? 0) + s.electoralVotes;
    }
    if (active.some((p) => (safe[p.id] ?? 0) >= Math.max(line, WIN_THRESHOLD))) next.electionScheduled = true;
  }

  return {
    state: next,
    report: {
      clashedStates, clashedNational, newlySecured, events,
      incomeByPlayer: Object.fromEntries(players.map((p) => [p.id, p.nationalCash - cashBefore[p.id]])),
    },
  };
}

// ── Election ──────────────────────────────────────────────────────────────────

/**
 * Should this planning round be marked as election-scheduled?
 * Pass rng = Math.random in production; deterministic fn in tests.
 */
export function rollElection(state: GameState, rng: () => number = Math.random): boolean {
  const day = electionDay(state);
  if (day != null) return state.turn >= day;
  const prob = electionProbability(state.turn, state.hungColleges, state.modifiers?.electionStartTurn);
  return prob > 0 && rng() < prob;
}

/**
 * October Surprise modifier: the single tightest-contested unsecured state's
 * current leader loses 1 rung. DETERMINISTIC (order: smallest margin → lowest EV →
 * lowest state id) so host, guests, and the edge fn resolve identically — no rng.
 * Mutates `rungs` in place.
 */
function applyOctoberSurprise(
  rungs: RungMap,
  reachSeq: ReachSeq,
  secured: Record<string, string | null>,
  players: PlayerState[],
): void {
  const active = new Set(players.filter((p) => !p.eliminated).map((p) => p.id));
  let best: { sid: string; leader: string } | null = null;
  let bestKey: [number, number, string] | null = null; // [margin, ev, id]

  for (const st of ALL_STATES) {
    const sid = st.id;
    if (secured[sid]) continue;
    let leader: string | null = null;
    let lead = 0;
    let leadSeq = Infinity;
    let second = 0;
    for (const pid of Object.keys(rungs[sid] ?? {})) {
      if (!active.has(pid)) continue;
      const r = rungs[sid][pid] ?? 0;
      const seq = reachSeq[sid]?.[pid] ?? 0;
      if (r > lead || (r === lead && r > 0 && seq < leadSeq)) {
        second = lead;
        leader = pid;
        lead = r;
        leadSeq = seq;
      } else if (r > second) {
        second = r;
      }
    }
    if (!leader || lead <= 0) continue;
    const key: [number, number, string] = [lead - second, st.electoralVotes, sid];
    const better =
      !bestKey ||
      key[0] < bestKey[0] ||
      (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])));
    if (better) {
      bestKey = key;
      best = { sid, leader };
    }
  }

  if (best) {
    const cur = rungs[best.sid][best.leader] ?? 0;
    rungs[best.sid][best.leader] = Math.max(0, cur - 1);
  }
}

export interface ElectionOutcome {
  type: 'winner' | 'hung' | 'elimination';
  result: ElectoralResult;
  eliminatedId?: string;
  /** Updated state after elimination (Power Vacuum + recomputeDominance), or for an extra round. */
  nextState?: GameState;
}

/**
 * Process an election trigger. Returns the outcome and (for eliminations) the
 * updated game state after the Power Vacuum wipe.
 */
export function resolveElection(state: GameState): ElectionOutcome {
  const rules = rulesFor(state);
  if (rules.version === 2) {
    if (rules.finish === 'count') return { type: 'winner', result: fullCount(state) };
    const outright = tallyElectoralVotes(state);
    if (outright.winner) return { type: 'winner', result: { ...outright, decidedBy: 'majority' } };
    const extra = state.extraRounds ?? 0;
    if (rules.finish === 'battleground') {
      if (extra >= 1) return { type: 'winner', result: fullCount(state) };
      const calledStates: Record<string, string> = {};
      for (const [sid, owner] of Object.entries(outright.stateLeaders)) if (owner) calledStates[sid] = owner;
      return {
        type: 'hung', result: outright,
        nextState: { ...state, extraRounds: 1, calledStates, hungColleges: state.hungColleges + 1, electionScheduled: false },
      };
    }
    const remaining = state.players.filter((p) => !p.eliminated);
    if (remaining.length <= 2) {
      if (extra >= rules.runoffRounds) {
        const { order, tiebreak } = rankPlayers(state, remaining, outright.evByPlayer, outright.stateLeaders);
        return {
          type: 'winner',
          result: { ...outright, winner: order[0], decidedBy: tiebreak ? 'tiebreak' : 'plurality', ...(tiebreak ? { tiebreak } : {}) },
        };
      }
      return {
        type: 'hung', result: outright,
        nextState: { ...state, extraRounds: extra + 1, hungColleges: state.hungColleges + 1, electionScheduled: false },
      };
    }
    // Plurality with three or more: fall through to the elimination below.
    state = { ...state, extraRounds: extra + 1 };
  }
  const result = tallyElectoralVotes(state);

  if (result.winner) {
    return { type: 'winner', result };
  }

  const activePlayers = state.players.filter((p) => !p.eliminated);

  if (activePlayers.length <= 2) {
    // Hung College — escalate and continue
    return { type: 'hung', result };
  }

  // Multiplayer: eliminate last place
  let lowestEV = Infinity;
  let lowestCash = Infinity;
  let eliminatedId: string | null = null;

  for (const p of activePlayers) {
    const ev = result.evByPlayer[p.id] ?? 0;
    const totalCash = p.nationalCash + Object.values(p.groupWallets).reduce((a, b) => a + b, 0);
    if (
      ev < lowestEV ||
      (ev === lowestEV && totalCash < lowestCash)
    ) {
      lowestEV = ev;
      lowestCash = totalCash;
      eliminatedId = p.id;
    }
  }

  if (!eliminatedId) {
    return { type: 'hung', result };
  }

  // Power Vacuum: wipe eliminated player's rungs everywhere
  const nextPlayers = clonePlayers(state.players);
  const elimPlayer = nextPlayers.find((p) => p.id === eliminatedId)!;
  elimPlayer.eliminated = true;

  const nextRungs = cloneRungMap(state.rungs);
  const nextReachSeq = cloneSeq(state.reachSeq);
  const nextNatRungs = cloneNatRungMap(state.natRungs);
  const nextNatReachSeq = cloneNatSeq(state.natReachSeq);
  const nextSecured = { ...state.securedBy };
  const nextNatSecured = { ...state.natSecuredBy };

  for (const sid of Object.keys(nextRungs)) {
    nextRungs[sid][eliminatedId] = 0;
    nextReachSeq[sid][eliminatedId] = 0;
    if (nextSecured[sid] === eliminatedId) nextSecured[sid] = null;
  }
  for (const gid of Object.keys(nextNatRungs)) {
    nextNatRungs[gid][eliminatedId] = 0;
    nextNatReachSeq[gid][eliminatedId] = 0;
    if (nextNatSecured[gid] === eliminatedId) nextNatSecured[gid] = null;
  }

  // Immediate dominance recompute for survivors
  const nextDominance = recomputeDominance(
    nextRungs,
    nextReachSeq,
    nextPlayers,
    state.stateGroupDominance,
  );

  const nextState: GameState = {
    ...state,
    players: nextPlayers,
    rungs: nextRungs,
    natRungs: nextNatRungs,
    reachSeq: nextReachSeq,
    natReachSeq: nextNatReachSeq,
    securedBy: nextSecured,
    natSecuredBy: nextNatSecured,
    stateGroupDominance: nextDominance,
    hungColleges: state.hungColleges + 1,
    electionScheduled: false,
  };

  return { type: 'elimination', result, eliminatedId, nextState };
}

// ── Re-exports for convenience ────────────────────────────────────────────────
export { maxRungsFor, maxBuyableThisTurn as gatekeeperCap, WIN_THRESHOLD };
