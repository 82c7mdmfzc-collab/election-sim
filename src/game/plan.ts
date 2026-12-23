/**
 * plan.ts: turns intents into priced, legal purchases (pure, edge-safe).
 *
 * The board, the bots, the simulator and the server all price moves here, so what
 * a player is shown is always what the server will accept.
 */
import {
  applyWalletDraw, bestAffinityForState, calcNationalCost, calcStateCost,
  computeWalletSplit, machineDraw, roundModifiers, topRival, validatePurchase,
} from './engine';
import { ARCHETYPES, GROUND_STATES, RALLY_DISCOUNT, abilityOf } from './abilities';
import { rulesFor } from './rules';
import { STATE_MAP } from './statesData';
import type { GameModifiers, GameState, PendingPurchase, PlayerState, PurchaseIntent } from './types';

/** Modifiers for one more move on `stateId`, given what is already planned. */
export function planModifiers(
  state: GameState,
  playerId: string,
  planned: readonly PendingPurchase[],
  stateId?: string,
): GameModifiers | undefined {
  const base = roundModifiers(state);
  const used = planned.find((p) => p.kind === 'ability');
  const player = state.players.find((p) => p.id === playerId);
  if (!used || !player || !stateId) return base;
  const kind = abilityOf(player).archetype;
  if (kind === 'rally' && used.targetId === stateId) {
    return { ...base, stateCostMults: { ...base?.stateCostMults, [stateId]: (base?.stateCostMults?.[stateId] ?? 1) * (1 - RALLY_DISCOUNT) } };
  }
  if (kind === 'ground' && (state.rungs[stateId]?.[playerId] ?? 0) === 0) {
    const fresh: string[] = [];
    for (const p of planned) {
      if (p.kind === 'state' && (state.rungs[p.targetId]?.[playerId] ?? 0) === 0 && !fresh.includes(p.targetId)) fresh.push(p.targetId);
    }
    if (fresh.indexOf(stateId) >= 0 ? fresh.indexOf(stateId) < GROUND_STATES : fresh.length < GROUND_STATES) {
      return { ...base, openStates: { [stateId]: true } };
    }
  }
  return base;
}

export type Quote = { ok: true; purchase: PendingPurchase } | { ok: false; reason: string };

/** Price one move. `working` is the player with everything in `planned` already paid. */
export function quoteMove(
  state: GameState,
  working: PlayerState,
  planned: readonly PendingPurchase[],
  intent: PurchaseIntent,
): Quote {
  const { kind, targetId } = intent;
  const rules = rulesFor(state);
  const no = (reason: string): Quote => ({ ok: false, reason });

  if (kind === 'ability') {
    if (!rules.abilities) return no('Abilities are not available in this match.');
    if (state.abilityUsed?.[working.id]) return no('Already used this campaign.');
    if (planned.some((p) => p.kind === 'ability')) return no('Already planned.');
    const type = abilityOf(working).archetype;
    if (ARCHETYPES[type].target === 'none') {
      return { ok: true, purchase: { kind, targetId: '', rungs: 0, cost: 0, walletDraw: type === 'machine' && rules.version === 2 ? machineDraw(state, working) : [] } };
    }
    if (!STATE_MAP[targetId]) return no('Choose a state.');
    if (state.securedBy[targetId] || state.calledStates?.[targetId]) return no('That state is already decided.');
    if (type === 'hold') {
      const mine = state.rungs[targetId]?.[working.id] ?? 0;
      const rival = topRival(state, targetId, working.id);
      const theirs = rival ? state.rungs[targetId]?.[rival] ?? 0 : 0;
      if (mine === 0 || mine < theirs) return no('You can only hold a state you lead.');
    }
    return { ok: true, purchase: { kind, targetId, rungs: 0, cost: 0, walletDraw: [] } };
  }

  if (rules.version >= 2) {
    const decided = kind === 'state' ? state.securedBy[targetId] || state.calledStates?.[targetId] : state.natSecuredBy[targetId];
    if (decided) return no('That is already decided.');
  }

  const startRung = (kind === 'state' ? state.rungs : state.natRungs)[targetId]?.[working.id] ?? 0;
  const pendingRungs = planned.reduce((a, p) => (p.kind === kind && p.targetId === targetId ? a + p.rungs : a), 0);
  const modifiers = planModifiers(state, working.id, planned, kind === 'state' ? targetId : undefined);
  const invalid = validatePurchase(working, 0, { kind, targetId, rungsToBuy: intent.rungs, startRung, pendingRungs }, modifiers);
  if (invalid) return no(invalid.reason);

  if (kind === 'state') {
    const s = STATE_MAP[targetId];
    const cost = calcStateCost(targetId, s.baseCampaignCost, startRung + pendingRungs, intent.rungs, bestAffinityForState(working, targetId), modifiers);
    const split = computeWalletSplit(working, targetId, cost);
    if (!split) return no('Insufficient funds.');
    return { ok: true, purchase: { kind, targetId, rungs: intent.rungs, cost, walletDraw: split.walletDraw } };
  }
  const cost = calcNationalCost(targetId, startRung + pendingRungs, intent.rungs, working);
  return { ok: true, purchase: { kind, targetId, rungs: intent.rungs, cost, walletDraw: [{ wallet: 'NATIONAL', amount: cost }] } };
}

export function cloneWorking(player: PlayerState): PlayerState {
  return { ...player, groupWallets: { ...player.groupWallets } };
}

/**
 * Price a whole plan in order, abilities first (they change other prices).
 * `strict` stops at the first illegal move; otherwise illegal moves are dropped.
 */
export function buildPlan(
  state: GameState,
  playerId: string,
  intents: readonly PurchaseIntent[],
  strict = false,
): { pending: PendingPurchase[]; working: PlayerState | null; error?: string } {
  const player = state.players.find((p) => p.id === playerId && !p.eliminated);
  if (!player) return { pending: [], working: null, error: 'unknown player' };
  const working = cloneWorking(player);
  const pending: PendingPurchase[] = [];
  const ordered = [...intents.filter((i) => i.kind === 'ability'), ...intents.filter((i) => i.kind !== 'ability')];
  for (const intent of ordered) {
    const q = quoteMove(state, working, pending, intent);
    if (!q.ok) {
      if (strict) return { pending: [], working: null, error: q.reason };
      continue;
    }
    applyWalletDraw(working, q.purchase.walletDraw);
    pending.push(q.purchase);
  }
  return { pending, working };
}
