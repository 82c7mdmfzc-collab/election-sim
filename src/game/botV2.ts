/**
 * botV2.ts: computer campaigns for Rules 2.0 (pure, edge-safe).
 *
 * A bot plans from a BotView: the public board only. Hidden plans are stripped
 * before planning, so a bot can guess at a collision but never see one.
 *
 *   easy        one idea at a time, spends loosely, ignores most threats
 *   medium      values votes and coalitions, reacts to lost leads
 *   hard        defends, denies, times its ability, dodges likely collisions
 *   impossible  drafts many plans, plays each against guesses of what rivals will
 *               do, and keeps the one that leaves it best placed
 */
import { applyWalletDraw, resolveTurn, roundModifiers } from './engine';
import { ARCHETYPES, abilityOf } from './abilities';
import { NATIONAL_BONUS_MIN_RUNGS, NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUPS_BY_STATE, MEGASTATE_IDS, minRungsForDominance } from './config';
import { NEIGHBOURS } from './neighbours';
import { personalityOf, type Personality } from './personalities';
import { cloneWorking, quoteMove } from './plan';
import { rulesFor, roundsToElection, secureAt } from './rules';
import { ALL_STATES } from './statesData';
import type { BotDifficulty, GameState, PendingPurchase, PlayerState, PurchaseIntent, US_State } from './types';

declare const hidden: unique symbol;
/** A GameState proven to carry no hidden plans. Only `toBotView` can make one. */
export type BotView = GameState & { readonly [hidden]: true };

const PUBLIC_KEYS = [
  'turn', 'seqCounter', 'players', 'rungs', 'natRungs', 'reachSeq', 'natReachSeq', 'securedBy', 'natSecuredBy',
  'stateGroupDominance', 'hungColleges', 'electionScheduled', 'modifiers', 'activeModifierIds', 'rulesVersion', 'mode',
  'matchSeed', 'extraRounds', 'calledStates', 'abilityUsed', 'evReached', 'rulesOverride', 'headlines',
] as const satisfies readonly (keyof GameState)[];

/** Copy only public fields: pending purchases and working cash never get through. */
export function toBotView(state: GameState): BotView {
  const view: Record<string, unknown> = {};
  for (const k of PUBLIC_KEYS) if (state[k] !== undefined) view[k] = state[k];
  // Rules 3: the seed only matters for announced headlines, so it is withheld without them.
  if (state.rulesVersion === 3 && !state.headlines) delete view.matchSeed;
  return view as unknown as BotView;
}

export interface Skill { noise: number; spend: number; coalition: number; threat: number; dodge: number; drafts: number; ability: boolean; networks: number; /** Most purchases in one round. A new campaign does not cover the map. */ moves?: number; /** The same limit in Quick campaigns, where budgets are smaller. */ quickMoves?: number }
export const SKILL: Record<BotDifficulty, Skill> = {
  easy: { noise: 1.1, spend: 0.72, coalition: 0.3, threat: 0.35, dodge: 0, drafts: 1, ability: false, networks: 0.1, moves: 16, quickMoves: 9 },
  medium: { noise: 0.95, spend: 0.88, coalition: 0.6, threat: 0.7, dodge: 0.4, drafts: 1, ability: true, networks: 0.5 },
  hard: { noise: 0.9, spend: 0.95, coalition: 1, threat: 0.8, dodge: 0.7, drafts: 1, ability: true, networks: 1 },
  impossible: { noise: 0.5, spend: 1, coalition: 1, threat: 0.85, dodge: 0.7, drafts: 4, ability: true, networks: 1 },
};

/** Cash that is worth about one electoral vote late in a match. */
const CASH_PER_VOTE = 9;

/** Chance of holding a state on Election Day given the current gap. */
function holdChance(mine: number, theirs: number, need: number, rounds: number): number {
  if (mine >= need) return 1;
  if (theirs >= need) return 0;
  if (mine === 0 && theirs === 0) return 0.36;
  const gap = mine - theirs + (mine > theirs ? 0.35 : -0.35);
  const spread = 0.75 + rounds * 0.24;
  const p = 1 / (1 + Math.exp(-gap / spread * 1.5));
  return mine === 0 ? p * 0.7 : theirs === 0 ? 0.55 + p * 0.45 : p;
}

interface Table { view: GameState; me: PlayerState; rounds: number; rivals: PlayerState[]; need: Record<string, number>; carry: Record<string, number> }
function setTable(view: GameState, id: string): Table {
  const need: Record<string, number> = {};
  const carry: Record<string, number> = {};
  for (const s of ALL_STATES) { need[s.id] = secureAt(view, s); carry[s.id] = minRungsForDominance(s.id, s.electoralVotes); }
  return {
    view, need, carry, me: view.players.find((p) => p.id === id)!,
    rounds: Math.max(0, (roundsToElection(view) ?? Math.max(2, 15 - view.turn)) - 1),
    rivals: view.players.filter((p) => p.id !== id && !p.eliminated),
  };
}
const level = (v: GameState, sid: string, pid: string) => v.rungs[sid]?.[pid] ?? 0;
function bestRival(t: Table, sid: string): { id: string | null; level: number } {
  let id: string | null = null; let top = 0;
  for (const r of t.rivals) { const l = level(t.view, sid, r.id); if (l > top) { top = l; id = r.id; } }
  return { id, level: top };
}

/** How good this position is for `id`, in votes. Used to compare finished plans. */
export function evaluate(view: GameState, id: string): number {
  const t = setTable(view, id);
  let votes = 0;
  const rivalVotes: Record<string, number> = {};
  const share: Record<string, number> = {};
  for (const s of ALL_STATES) {
    const mine = level(view, s.id, id);
    const r = bestRival(t, s.id);
    let p = holdChance(mine, r.level, t.need[s.id], t.rounds);
    if (mine === 0 && r.level === 0) {
      let pull = 0; let all = 0;
      for (const n of NEIGHBOURS[s.id] ?? []) { const a = level(view, n, id); const b = bestRival(t, n).level; if (a !== b) { all++; if (a > b) pull++; } }
      p = all ? 0.2 + 0.6 * (pull / all) : 0.5;
    }
    votes += p * s.electoralVotes;
    if (r.id) rivalVotes[r.id] = (rivalVotes[r.id] ?? 0) + (1 - p) * s.electoralVotes;
    if (mine >= t.carry[s.id] && mine >= r.level) for (const g of STATE_GROUPS_BY_STATE[s.id] ?? []) share[g] = (share[g] ?? 0) + s.electoralVotes;
  }
  let income = 0;
  const pay = rulesFor(view).coalitionMult;
  for (const g of STATE_GROUPS) {
    const f = (share[g.id] ?? 0) / g.totalEV;
    income += pay * g.bonusPayout * (1 + (t.me.payoutModifiers[g.id] ?? 0)) * (f > 0.5 ? 1 : f * 0.5);
    if (view.stateGroupDominance[g.id] && view.stateGroupDominance[g.id] !== id) income -= pay * g.bonusPayout * 0.5;
  }
  const cash = t.me.nationalCash + Object.values(t.me.groupWallets).reduce((a, b) => a + b, 0) * 0.7;
  const spendable = t.rounds > 0 ? cash + income * Math.max(0, t.rounds - 1) : 0;
  return votes - 0.35 * Math.max(0, ...Object.values(rivalVotes)) + spendable / CASH_PER_VOTE / 2.2;
}

/** One draft plan: repeatedly take the best value move until the money runs out. */
function draft(view: GameState, id: string, k: Skill, who: Personality, rng: () => number, tilt = 1): PendingPurchase[] {
  const t = setTable(view, id);
  const working = cloneWorking(t.me);
  const plan: PendingPurchase[] = [];
  const add = (i: PurchaseIntent): boolean => {
    const q = quoteMove(view, working, plan, i);
    if (!q.ok) return false;
    applyWalletDraw(working, q.purchase.walletDraw);
    plan.push(q.purchase);
    return true;
  };
  const last = t.rounds === 0;
  const limit = (view.mode === 'quick' ? k.quickMoves : k.moves) ?? 90;
  if (k.ability) planAbility(t, add, rng);

  const saving = t.rounds > 2 ? who.save * tilt : 0;
  const floor = last ? 0 : working.nationalCash * Math.max(1 - k.spend, saving);

  // National networks pay for themselves only with several rounds left.
  if (k.networks > 0 && t.rounds >= 6) {
    const mult = (roundModifiers(view)?.nationalBonusMult ?? 1) * rulesFor(view).networkMult;
    const best = NATIONAL_GROUPS.filter((g) => !view.natSecuredBy[g.id]).map((g) => {
      const mine = view.natRungs[g.id]?.[id] ?? 0;
      const rival = Math.max(0, ...t.rivals.map((r) => view.natRungs[g.id]?.[r.id] ?? 0));
      const goal = Math.max(NATIONAL_BONUS_MIN_RUNGS, rival + 1);
      const cost = Math.max(0, goal - mine) * g.rungCost * (1 - (t.me.affinities[g.id] ?? 0));
      const gain = g.turnBonus * mult * (1 + (t.me.payoutModifiers[g.id] ?? 0)) * (t.rounds - (mine ? 0 : 1));
      return { g, want: goal - mine, value: cost > 0 ? gain / cost : 0 };
    }).sort((a, b) => b.value - a.value)[0];
    if (best && best.value > 1.5 && rng() < k.networks) add({ kind: 'national', targetId: best.g.id, rungs: Math.min(best.want, 2) });
  }

  // What each coalition is worth to me per vote still needed.
  const pull: Record<string, number> = {};
  const pay = rulesFor(view).coalitionMult;
  for (const g of STATE_GROUPS) {
    let mine = 0; let within = 0;
    for (const sid of g.members) {
      const s = BY_ID[sid];
      const m = level(view, sid, id); const r = bestRival(t, sid).level;
      if (m >= t.carry[sid] && m >= r) mine += s.electoralVotes;
      else if (r < t.need[sid]) within += s.electoralVotes;
    }
    const gap = g.totalEV / 2 - mine;
    if (gap < 0 || within < gap || t.rounds < 1) { pull[g.id] = gap < 0 ? (pay * g.bonusPayout * t.rounds) / g.totalEV / 2 : 0; continue; }
    const value = pay * g.bonusPayout * (1 + (t.me.payoutModifiers[g.id] ?? 0)) * Math.max(0, t.rounds - 0.5);
    pull[g.id] = (value / (gap + g.totalEV * 0.12)) * Math.max(0.35, mine / g.totalEV + 0.35);
  }

  const noise: Record<string, number> = {};
  for (const s of ALL_STATES) noise[s.id] = Math.exp((rng() - 0.5) * 2 * k.noise * (0.6 + tilt * 0.4));
  const planned: Record<string, number> = {};
  type Option = { n: number; score: number } | null;
  /** Best stopping point for one state right now, or null if nothing there is legal. */
  const rate = (s: US_State): Option => {
    if (view.securedBy[s.id] || view.calledStates?.[s.id]) return null;
    const have = level(view, s.id, id) + (planned[s.id] ?? 0);
    const rival = bestRival(t, s.id);
    const need = t.need[s.id];
    // Stop at: one more, the carry line, a clear lead, secured.
    const guess = k.dodge > 0 && rival.level > 0 && rng() < k.dodge ? 2 : 1;
    // First visits pick a depth at random, so campaigns with the same idea miss each other.
    const entry = have === 0 && rng() < 0.3 + k.dodge * 0.4 ? (MEGASTATE_IDS.has(s.id) && rng() < 0.5 ? 3 : 2) : have + 1;
    let best: Option = null;
    for (const goal of new Set([entry, entry + 1, t.carry[s.id], rival.level + guess, rival.level + 3, need])) {
      const n = goal - have;
      if (n <= 0 || goal > need) continue;
      const q = quoteMove(view, working, plan, { kind: 'state', targetId: s.id, rungs: n });
      if (!q.ok) continue;
      const seen = rival.level * k.threat;
      const gain = holdChance(goal, seen, need, t.rounds) - holdChance(have, seen, need, t.rounds);
      let value = gain * s.electoralVotes * CASH_PER_VOTE;
      if (MEGASTATE_IDS.has(s.id)) value *= who.big;
      if (rival.level >= have && rival.level > 0) value *= who.deny * (1 + 0.25 * k.threat);
      if (goal >= need) value *= who.secure;
      if (have === 0) value *= who.spread;
      if (goal >= t.carry[s.id] && goal > rival.level && (have < t.carry[s.id] || have <= rival.level)) {
        for (const g of STATE_GROUPS_BY_STATE[s.id] ?? []) value += pull[g] * s.electoralVotes * k.coalition * who.coalition;
      }
      const cash = q.purchase.walletDraw.reduce((a, d) => a + (d.wallet === 'NATIONAL' ? d.amount : d.amount * 0.55), 0);
      // Someone else may stop at the same level. The likelier that is, the less this
      // is worth; the per-level noise keeps like-minded campaigns from dodging in step.
      let miss = 1;
      for (const r of t.rivals) {
        const step = goal - level(view, s.id, r.id);
        if (step > 0) miss *= 1 - k.dodge * 0.42 * Math.pow(0.55, step - 1);
      }
      const luck = Math.exp((rng() - 0.5) * k.dodge * 1.4);
      const score = (value * miss * luck * noise[s.id]) / Math.max(4, cash);
      if (!best || score > best.score) best = { n, score };
    }
    return best;
  };
  const options = new Map<US_State, Option>(ALL_STATES.map((s) => [s, rate(s)]));
  for (let step = 0; step < limit && working.nationalCash > floor; step++) {
    let pick: US_State | null = null;
    let top = 0;
    for (const [s, o] of options) if (o && o.score > top) { top = o.score; pick = s; }
    if (!pick) break;
    const n = options.get(pick)!.n;
    if (add({ kind: 'state', targetId: pick.id, rungs: n })) planned[pick.id] = (planned[pick.id] ?? 0) + n;
    options.set(pick, rate(pick)); // prices moved: look again at this state only
  }
  return plan;
}

const BY_ID: Record<string, US_State> = Object.fromEntries(ALL_STATES.map((s) => [s.id, s]));

/** Spend the signature ability when it is worth most, late enough to matter. */
function planAbility(t: Table, add: (i: PurchaseIntent) => boolean, rng: () => number): void {
  const { view, me, rounds } = t;
  if (!rulesFor(view).abilities || view.abilityUsed?.[me.id]) return;
  const kind = abilityOf(me).archetype;
  const spend = (targetId = '') => add({ kind: 'ability', targetId, rungs: 0 });
  if (kind === 'machine') {
    const reserves = Object.values(me.groupWallets).reduce((a, b) => a + b, 0);
    const held = STATE_GROUPS.reduce((a, g) => a + (view.stateGroupDominance[g.id] === me.id ? g.bonusPayout : 0), 0);
    if (reserves * 0.4 + held >= 260 || (rounds <= 1 && reserves + held > 0)) spend();
    return;
  }
  if (kind === 'ground') { if (rounds === 0 || (rounds === 1 && rng() < 0.3)) spend(); return; }
  if (ARCHETYPES[kind].target !== 'state' || rounds > 3) return;
  const ranked = ALL_STATES
    .filter((s) => !view.securedBy[s.id])
    .map((s) => {
      const mine = level(view, s.id, me.id); const rival = bestRival(t, s.id).level;
      const close = Math.abs(mine - rival) <= 3 && rival > 0;
      const fit = kind === 'hold' ? (mine >= rival && mine > 0 && close ? 1 : 0)
        : kind === 'passage' ? (close ? 1 : 0.2) : (mine < t.need[s.id] ? (close ? 1.2 : 0.8) : 0);
      return { s, worth: fit * s.electoralVotes };
    })
    .sort((a, b) => b.worth - a.worth);
  const top = ranked[0];
  if (top && (top.worth >= 26 || rounds === 0 || (rounds <= 1 && top.worth >= 15))) spend(top.s.id);
}

export function planBotTurnV2(view: BotView, id: string, difficulty: BotDifficulty | Skill, rng: () => number): PurchaseIntent[] {
  const me = view.players.find((p) => p.id === id);
  if (!me || me.eliminated) return [];
  const k = typeof difficulty === 'string' ? SKILL[difficulty] : difficulty;
  const who = personalityOf(me.candidateId);
  let plan = draft(view, id, k, who, rng);
  if (k.drafts > 1) {
    // Guess what rivals will do, then keep the draft that holds up best.
    const rivals = view.players.filter((p) => p.id !== id && !p.eliminated);
    const guesses = Array.from({ length: 3 }, () => Object.fromEntries(rivals.map((r) => [r.id, draft(view, r.id, SKILL.hard, personalityOf(r.candidateId), rng)])));
    const drafts = [plan, ...Array.from({ length: k.drafts - 1 }, (_, i) => draft(view, id, k, who, rng, (i % 4) * 0.8))];
    let top = -Infinity;
    for (const d of drafts) {
      let score = 0;
      for (const g of guesses) {
        const next = resolveTurn(view, { ...g, [id]: d }).state;
        score += evaluate({ ...next, turn: view.turn + 1 }, id);
      }
      if (score > top) { top = score; plan = d; }
    }
  }
  return merge(plan);
}

/**
 * Keep purchase order: which wallet pays depends on it, so merging separate visits
 * to a state could make a legal plan unaffordable. Only back-to-back steps combine.
 */
function merge(plan: PendingPurchase[]): PurchaseIntent[] {
  const out: PurchaseIntent[] = [];
  for (const { kind, targetId, rungs } of plan) {
    const last = out[out.length - 1];
    if (last && last.kind === kind && last.targetId === targetId) last.rungs += rungs;
    else out.push({ kind, targetId, rungs });
  }
  return out;
}
