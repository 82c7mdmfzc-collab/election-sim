/**
 * botV3.ts: computer campaigns for Rules 3 (pure, edge-safe).
 *
 * Plans from a BotView, the public board only. A bot never sees a hidden plan, the
 * election draw, or extra money: difficulty is only how well it reads the board.
 *
 * Every purchase is priced in dollars of value:
 *   votes      how much likelier the state is to be mine on the night
 *   coalition  income I gain or protect, income I take away, reserves I wipe out
 *   timing     entering an untouched state brings the election closer, which a
 *              leader wants and a trailing campaign does not
 */
import { applyWalletDraw, resolveTurn, roundModifiers } from './engine';
import { ARCHETYPES, abilityOf } from './abilities';
import { MEGASTATE_IDS, NATIONAL_BONUS_MIN_RUNGS, NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUPS_BY_STATE } from './config';
import type { BotView } from './botV2';
import { personalityOf, type Personality } from './personalities';
import { cloneWorking, quoteMove } from './plan';
import { coalitionIncome, coalitionIncomeOf, electionDay, electionOutlook, holdAt, rulesFor, secureAt, votesToControl } from './rules';
import { ALL_STATES } from './statesData';
import type { BotDifficulty, GameState, PendingPurchase, PlayerState, PurchaseIntent, US_State } from './types';

export interface SkillV3 {
  /** Random spread on what it thinks things are worth. */
  noise: number;
  /** Share of cash it is willing to use in a normal round. */
  spend: number;
  /** How fully it values coalition income, and an opponent's. */
  coalition: number;
  disrupt: number;
  /** How well it sees that a lead can be taken back. */
  threat: number;
  /** Avoids levels a rival is likely to stop at. */
  dodge: number;
  networks: number;
  ability: boolean;
  /** Reads when it is in its interest to bring the election on. */
  timing: number;
  /** Weighs securing states properly. */
  secure: number;
  drafts: number;
  /** Most separate purchases in one round. */
  moves: number;
  /** Quick campaigns are too short for some gaps to show, and for networks to repay. */
  quick?: Partial<Omit<SkillV3, 'quick'>>;
}
export const SKILL_V3: Record<BotDifficulty, SkillV3> = {
  // Pitched so that someone new, doing only what the screen suggests, wins about four games in ten.
  easy: { noise: 1, spend: 0.64, coalition: 0.4, disrupt: 0.2, threat: 0.55, dodge: 0.1, networks: 0.35, ability: false, timing: 0, secure: 0.7, drafts: 1, moves: 9, quick: { spend: 0.66, coalition: 0.4, noise: 1, moves: 10 } },
  medium: { noise: 0.7, spend: 0.88, coalition: 0.75, disrupt: 0.4, threat: 0.7, dodge: 0.3, networks: 0.55, ability: true, timing: 0.5, secure: 0.85, drafts: 1, moves: 40, quick: { spend: 0.8, coalition: 0.6, noise: 0.85 } },
  hard: { noise: 0.45, spend: 0.96, coalition: 1, disrupt: 0.8, threat: 0.9, dodge: 0.55, networks: 0.9, ability: true, timing: 1, secure: 1, drafts: 1, moves: 90, quick: { networks: 0.2, dodge: 0.35 } },
  impossible: { noise: 0.35, spend: 1, coalition: 1, disrupt: 1, threat: 1, dodge: 0.6, networks: 1, ability: true, timing: 1, secure: 1, drafts: 4, moves: 90, quick: { networks: 0.2, dodge: 0.35 } },
};

/** Dollars ($1k) one electoral vote is worth on the night. */
const VOTE = 9;
const level = (v: GameState, sid: string, pid: string) => v.rungs[sid]?.[pid] ?? 0;

/** Rounds expected after this one. Public facts only: how much of the map is still untouched. */
export function roundsExpected(view: GameState): number {
  if (view.electionScheduled) return 0;
  const day = electionDay(view);
  if (day != null) return Math.max(0, day - view.turn);
  const o = electionOutlook(view);
  if (!o) return Math.max(2, 14 - view.turn);
  const wait = o.live ? 1 / o.chance : 1 / o.chance + Math.ceil(o.untouched.length / 4);
  return Math.max(0, Math.min(wait, o.limit - view.turn));
}

interface GroupRead {
  need: number;
  mine: number;
  /** Best rival total and who has it. */
  top: number;
  topId: string | null;
  controller: string | null;
  /** What control pays me each round, and pays whoever has it now. */
  pay: number;
  theirPay: number;
  /** What the rival in control has unspent in it: gone the moment they lose it. */
  prize: number;
}
interface Table {
  view: GameState; me: PlayerState; id: string; rivals: PlayerState[];
  after: number;
  hold: Record<string, number>; secure: Record<string, number>;
  groups: Record<string, GroupRead>;
  /** How far each rival's coalition income has pulled clear of mine: 1 is level, 2 is running away. Public. */
  danger: Record<string, number>;
  /** My share of projected votes against the best rival, -1 to 1. */
  edge: number;
  untouched: Set<string>;
}

function bestRival(t: Pick<Table, 'view' | 'rivals'>, sid: string): { id: string | null; level: number } {
  let id: string | null = null; let top = 0;
  for (const r of t.rivals) { const l = level(t.view, sid, r.id); if (l > top) { top = l; id = r.id; } }
  return { id, level: top };
}

function setTable(view: GameState, id: string): Table {
  const rules = rulesFor(view);
  const me = view.players.find((p) => p.id === id)!;
  const rivals = view.players.filter((p) => p.id !== id && !p.eliminated);
  const hold: Record<string, number> = {}; const secure: Record<string, number> = {};
  const held: Record<string, Record<string, number>> = {};
  const votes: Record<string, number> = {};
  const untouched = new Set<string>();
  for (const s of ALL_STATES) {
    hold[s.id] = holdAt(view, s); secure[s.id] = secureAt(view, s);
    let owner: string | null = null; let most = 0; let tied = false;
    for (const p of view.players) {
      if (p.eliminated) continue;
      const l = level(view, s.id, p.id);
      if (l > most) { most = l; owner = p.id; tied = false; } else if (l === most && l > 0) {
        const a = view.reachSeq[s.id]?.[p.id] ?? 0; const b = view.reachSeq[s.id]?.[owner!] ?? 0;
        if (a < b) owner = p.id; else if (a === b) tied = true;
      }
    }
    if (most === 0) untouched.add(s.id);
    if (!owner || tied) continue;
    votes[owner] = (votes[owner] ?? 0) + s.electoralVotes * (most >= hold[s.id] ? 1 : 0.5);
    if (most >= hold[s.id]) for (const g of STATE_GROUPS_BY_STATE[s.id] ?? []) (held[g] ??= {})[owner] = (held[g]?.[owner] ?? 0) + s.electoralVotes;
  }
  const groups: Record<string, GroupRead> = {};
  const mult = view.modifiers?.coalitionPayoutMult ?? 1;
  const add = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const mineNow = add(coalitionIncomeOf(view, id));
  const rivalPays = Object.fromEntries(rivals.map((r) => [r.id, coalitionIncomeOf(view, r.id)]));
  const danger = Object.fromEntries(rivals.map((r) => [r.id, 1 + Math.max(0, Math.min(1, (add(rivalPays[r.id]) - mineNow) / 200))]));
  for (const g of STATE_GROUPS) {
    const row = held[g.id] ?? {};
    let top = 0; let topId: string | null = null;
    for (const r of rivals) if ((row[r.id] ?? 0) > top) { top = row[r.id]; topId = r.id; }
    const controller = view.stateGroupDominance[g.id] ?? null;
    const holder = controller && controller !== id ? view.players.find((p) => p.id === controller) : undefined;
    groups[g.id] = {
      need: votesToControl(rules, g), mine: row[id] ?? 0, top, topId, controller,
      pay: coalitionIncome(rules, [g.id], me.payoutModifiers, mult)[g.id],
      theirPay: holder ? rivalPays[holder.id][g.id] ?? 0 : 0,
      prize: holder ? holder.groupWallets[g.id] ?? 0 : 0,
    };
  }
  const rivalBest = Math.max(1, ...rivals.map((r) => votes[r.id] ?? 0));
  const mine = votes[id] ?? 0;
  return { view, me, id, rivals, after: roundsExpected(view), hold, secure, groups, danger, edge: (mine - rivalBest) / Math.max(1, mine + rivalBest), untouched };
}

/** Chance a state is mine on the night, given both levels now. */
function chance(t: Table, sid: string, mine: number, theirs: number): number {
  const h = t.hold[sid]; const n = t.secure[sid];
  if (mine >= n) return 1;
  if (theirs >= n) return 0;
  if (mine === 0 && theirs === 0) return 0.7 / (t.rivals.length + 1);
  const weight = (x: number) => x + (x >= h ? 1.2 : 0);
  const p = 1 / (1 + Math.exp((-1.5 * (weight(mine) - weight(theirs))) / (0.9 + 0.26 * t.after)));
  if (mine === 0) return p * 0.55;
  const settled = Math.min(1, mine / h) / (1 + 0.06 * t.after);
  return theirs === 0 ? 0.35 + 0.65 * p * (0.45 + 0.55 * settled) : p;
}

/**
 * The coalition worth going for next: what control would bring over the rounds
 * left, against what it would take to get there. This is the bot's plan, and the
 * reason its early rounds point somewhere.
 */
function chooseFocus(t: Table, k: SkillV3, who: Personality, rng: () => number): { id: string; strength: number } | null {
  if (t.after < 1.5 || k.coalition <= 0) return null;
  let best: { id: string; strength: number } | null = null;
  for (const g of STATE_GROUPS) {
    const r = t.groups[g.id];
    if (r.controller === t.id) continue;
    const target = Math.max(r.need, r.top + 1);
    const bids: { ev: number; cost: number }[] = [];
    let gap = target - r.mine;
    for (const sid of g.members) {
      const s = STATE[sid]; const mine = level(t.view, sid, t.id); const rival = bestRival(t, sid).level;
      if (rival >= t.secure[sid] || (mine >= t.hold[sid] && mine > rival)) continue;
      const to = Math.max(t.hold[sid], rival + 1);
      const price = 0.8 * s.baseCampaignCost * (to - mine + (mine === 0 ? 1 : 0)) * (1 - Math.max(...(STATE_GROUPS_BY_STATE[sid] ?? []).map((x) => t.me.affinities[x] ?? 0)));
      // The votes are worth having anyway, so only part of the price is the coalition's.
      bids.push({ ev: s.electoralVotes, cost: Math.max(price * 0.35, price - s.electoralVotes * VOTE * 0.3) });
    }
    bids.sort((a, b) => a.cost / a.ev - b.cost / b.ev);
    let cost = 1;
    for (const b of bids) { if (gap <= 0) break; cost += b.cost; gap -= b.ev; }
    if (gap > 0) continue;
    const gain = r.pay * Math.max(0, t.after - 1) + k.disrupt * (r.theirPay * t.after * 0.5 * (r.controller ? t.danger[r.controller] ?? 1 : 1) + r.prize * 0.6);
    const strength = (gain / cost) * Math.exp((rng() - 0.5) * k.noise * 1.2);
    if (!best || strength > best.strength) best = { id: g.id, strength };
  }
  return best && best.strength * who.coalition * k.coalition > 0.55 ? best : null;
}
const STATE: Record<string, US_State> = Object.fromEntries(ALL_STATES.map((s) => [s.id, s]));

/** Value of my total in a group moving from its present size by `add`, and the best rival's by `take`. */
function coalitionValue(t: Table, g: GroupRead, add: number, takeFrom: string | null, votes: number, k: SkillV3, focused: boolean): number {
  const horizon = Math.max(0, t.after);
  if (horizon < 0.5) return 0;
  const worth = g.pay * horizon;
  let value = 0;
  const mine = g.mine + add;
  const top = g.top - (takeFrom && takeFrom === g.topId ? votes : 0);
  const control = mine >= g.need && mine > top;
  const had = g.controller === t.id;
  if (!had) {
    if (control) value += worth;
    else if (add > 0) value += worth * Math.min(1, add / Math.max(1, Math.max(g.need, top + 1) - g.mine)) * (focused ? 0.9 : 0.15 + 0.3 * Math.min(1, mine / g.need));
  } else if (add > 0) {
    // Cushion on a coalition I already have, worth more the thinner it is.
    const slack = Math.min(g.mine - g.need, g.mine - g.top);
    value += (worth + (t.me.groupWallets[idOf(t, g)] ?? 0) * 0.5) * 0.3 * Math.max(0, 1 - slack / (g.need * 0.5));
  }
  if (takeFrom && takeFrom === g.controller) {
    const left = (g.controller === g.topId ? g.top : 0) - votes;
    const broken = left < g.need || mine > left;
    // Short of breaking it, a state counts for the share of their cushion it removes.
    const cushion = Math.max(1, Math.min(g.top - g.need + 1, g.top - mine));
    const income = g.theirPay * horizon * (t.danger[takeFrom] ?? 1);
    value += k.disrupt * (broken ? 0.55 * income + 0.7 * g.prize : 0.4 * income * Math.min(1, votes / cushion));
  }
  return value;
}
const idOf = (t: Table, g: GroupRead) => STATE_GROUPS.find((x) => t.groups[x.id] === g)!.id;

/** How good a finished round is for `id`, in dollars. Used to compare whole plans. */
export function evaluateV3(view: GameState, id: string): number {
  const t = setTable(view, id);
  let votes = 0;
  const theirs: Record<string, number> = {};
  for (const s of ALL_STATES) {
    const r = bestRival(t, s.id);
    const p = chance(t, s.id, level(view, s.id, id), r.level);
    votes += p * s.electoralVotes;
    if (r.id) theirs[r.id] = (theirs[r.id] ?? 0) + (1 - p) * s.electoralVotes;
  }
  let income = 0;
  for (const g of STATE_GROUPS) {
    const r = t.groups[g.id];
    if (r.controller === id) income += r.pay;
    else { income += r.pay * 0.35 * Math.min(1, r.mine / r.need) ** 2; if (r.controller) income -= r.theirPay * 0.5; }
  }
  const reserves = Object.values(t.me.groupWallets).reduce((a, b) => a + b, 0);
  const money = t.after > 0 ? (t.me.nationalCash + reserves * 0.6) * 0.8 + income * t.after * 0.7 : 0;
  return votes * VOTE - Math.max(0, ...Object.values(theirs)) * VOTE * 0.4 + money;
}

function draft(view: GameState, id: string, k: SkillV3, who: Personality, rng: () => number, tilt = 1): PendingPurchase[] {
  const t = setTable(view, id);
  const last = t.after === 0;
  const working = cloneWorking(t.me);
  const plan: PendingPurchase[] = [];
  const add = (i: PurchaseIntent): boolean => {
    const q = quoteMove(view, working, plan, i);
    if (!q.ok) return false;
    applyWalletDraw(working, q.purchase.walletDraw);
    plan.push(q.purchase);
    return true;
  };
  if (k.ability) planAbility(t, add);

  const saving = t.after > 2.5 ? who.save * tilt : 0;
  const floor = last ? 0 : working.nationalCash * Math.max(1 - k.spend, saving);

  // National networks: steady cash nobody can break, worth it only while it can repay.
  if (k.networks > 0 && t.after >= 3) {
    const mult = (roundModifiers(view)?.nationalBonusMult ?? 1) * rulesFor(view).networkMult;
    const options = NATIONAL_GROUPS.filter((g) => !view.natSecuredBy[g.id]).map((g) => {
      const mine = view.natRungs[g.id]?.[id] ?? 0;
      const rival = Math.max(0, ...t.rivals.map((r) => view.natRungs[g.id]?.[r.id] ?? 0));
      const paid = mine >= NATIONAL_BONUS_MIN_RUNGS && mine > rival;
      const goal = Math.max(NATIONAL_BONUS_MIN_RUNGS, rival + 1);
      const cost = Math.max(0, goal - mine) * g.rungCost * (1 - (t.me.affinities[g.id] ?? 0));
      const visits = mine > 0 ? 0 : 1;
      const gain = g.turnBonus * mult * (1 + (t.me.payoutModifiers[g.id] ?? 0)) * Math.max(0, Math.max(t.after, view.turn <= 4 && electionDay(view) == null ? 9 : 0) - visits);
      return { g, want: goal - mine, value: paid || cost <= 0 ? 0 : gain / cost, started: mine > 0 };
    }).sort((a, b) => b.value * (b.started ? 1.5 : 1) - a.value * (a.started ? 1.5 : 1));
    const best = options[0];
    if (best && best.value > 1.4 && rng() < k.networks * who.national) add({ kind: 'national', targetId: best.g.id, rungs: Math.min(best.want, best.started ? 3 : 2) });
  }

  const focus = chooseFocus(t, k, who, rng);
  const planned: Record<string, number> = {};
  const noise: Record<string, number> = {};
  for (const s of ALL_STATES) noise[s.id] = Math.exp((rng() - 0.5) * 2 * k.noise * (0.6 + tilt * 0.4));
  // Bringing the election on: good when ahead, bad when behind. It bites as the map fills.
  const left = t.untouched.size;
  const hurry = k.timing * Math.max(0, 1 - left / 22) * Math.max(-1, Math.min(1, t.edge * 5 + 0.12));

  // Two campaigns with the same idea should not keep arriving with the same plan.
  const entry: Record<string, number> = {};
  for (const s of ALL_STATES) entry[s.id] = rng() < 0.4 ? 1 : MEGASTATE_IDS.has(s.id) && rng() < 0.6 ? 3 : 2;

  type Option = { n: number; score: number } | null;
  const rate = (s: US_State): Option => {
    if (view.securedBy[s.id] || view.calledStates?.[s.id]) return null;
    const have = level(view, s.id, id) + (planned[s.id] ?? 0);
    const rival = bestRival(t, s.id);
    const h = t.hold[s.id]; const n = t.secure[s.id];
    const dodge = k.dodge > 0 && rival.level > 0 && rng() < k.dodge ? 2 : 1;
    let best: Option = null;
    for (const goal of have === 0 ? [entry[s.id]] : new Set([have + 1, h, h + 1, rival.level + dodge, rival.level + 3, n])) {
      const buy = goal - have;
      if (buy <= 0 || goal > n) continue;
      const q = quoteMove(view, working, plan, { kind: 'state', targetId: s.id, rungs: buy });
      if (!q.ok) continue;
      const seen = rival.level * (last ? 1 : k.threat);
      const gain = chance(t, s.id, goal, seen) - chance(t, s.id, have, seen);
      let value = gain * s.electoralVotes * VOTE;
      if (MEGASTATE_IDS.has(s.id)) value *= who.big;
      if (rival.level >= have && rival.level > 0) value *= who.deny;
      if (goal >= n) value *= who.secure * k.secure * 1.15;
      if (have === 0) value *= who.spread;
      // A first visit rarely reaches the hold level; count it as the start of one.
      const took = (goal >= h || have === 0) && goal > rival.level;
      const reach = have === 0 && goal < h ? 0.55 : 1;
      const mineAlready = have >= h && have > rival.level;
      const from = rival.level >= h && rival.level >= have ? rival.id : null;
      if (took) for (const gid of STATE_GROUPS_BY_STATE[s.id] ?? []) {
        const g = t.groups[gid];
        value += coalitionValue(t, g, mineAlready ? 0 : s.electoralVotes, from, s.electoralVotes, k, focus?.id === gid) * k.coalition * who.coalition * reach;
        // Deepening a state a coalition of mine rests on.
        if (mineAlready && g.controller === id && rival.level >= have - 2 && g.mine - s.electoralVotes < g.need) value += 0.35 * k.coalition * (g.pay * t.after + (t.me.groupWallets[gid] ?? 0));
      }
      if (t.untouched.has(s.id) && !planned[s.id]) value += hurry * (12 + s.electoralVotes * 2.5);
      if (value <= 0) continue;
      // Reserve money can only be spent here or lost, so it is cheaper than cash.
      const cash = q.purchase.walletDraw.reduce((a, d) => a + d.amount * (d.wallet === 'NATIONAL' ? 1 : last ? 0.02 : 0.45), 0);
      let miss = 1;
      for (const r of t.rivals) {
        const step = goal - level(view, s.id, r.id);
        if (step > 0) miss *= 1 - k.dodge * 0.4 * Math.pow(0.55, step - 1);
      }
      const score = (value * miss * Math.exp((rng() - 0.5) * k.dodge * 1.2) * noise[s.id]) / Math.max(4, cash);
      if (!best || score > best.score) best = { n: buy, score };
    }
    return best;
  };
  const options = new Map<US_State, Option>(ALL_STATES.map((s) => [s, rate(s)]));
  for (let step = 0; step < k.moves && working.nationalCash > floor; step++) {
    let pick: US_State | null = null; let top = last ? 0 : 0.12;
    for (const [s, o] of options) if (o && o.score > top) { top = o.score; pick = s; }
    if (!pick) break;
    const n = options.get(pick)!.n;
    if (add({ kind: 'state', targetId: pick.id, rungs: n })) planned[pick.id] = (planned[pick.id] ?? 0) + n;
    options.set(pick, rate(pick));
  }
  return plan;
}

/** Use the ability once, when the campaign is short enough for it to decide something. */
function planAbility(t: Table, add: (i: PurchaseIntent) => boolean): void {
  const { view, me, after } = t;
  if (!rulesFor(view).abilities || view.abilityUsed?.[me.id]) return;
  const kind = abilityOf(me).archetype;
  const spend = (targetId = '') => add({ kind: 'ability', targetId, rungs: 0 });
  if (kind === 'machine') {
    const pay = STATE_GROUPS.reduce((a, g) => a + (t.groups[g.id].controller === t.id ? t.groups[g.id].pay : 0), 0);
    if (after >= 1 && (pay >= 170 || (after <= 3 && pay > 0))) spend();
    return;
  }
  if (kind === 'ground') { if (after <= 1 || view.turn === 3) spend(); return; }
  if (ARCHETYPES[kind].target !== 'state' || after > 3) return;
  const ranked = ALL_STATES.filter((s) => !view.securedBy[s.id]).map((s) => {
    const mine = level(view, s.id, t.id); const rival = bestRival(t, s.id).level;
    const close = Math.abs(mine - rival) <= 3 && rival > 0;
    const fit = kind === 'hold' ? (mine >= rival && mine > 0 && close ? 1 : 0)
      : kind === 'passage' ? (close ? 1 : 0.2) : (mine < t.secure[s.id] ? (close ? 1.2 : 0.8) : 0);
    return { s, worth: fit * s.electoralVotes };
  }).sort((a, b) => b.worth - a.worth);
  if (ranked[0] && (ranked[0].worth >= 26 || after === 0 || (after <= 2 && ranked[0].worth >= 15))) spend(ranked[0].s.id);
}

export function planBotTurnV3(view: BotView, id: string, difficulty: BotDifficulty | SkillV3, rng: () => number): PurchaseIntent[] {
  const me = view.players.find((p) => p.id === id);
  if (!me || me.eliminated) return [];
  const base = typeof difficulty === 'string' ? SKILL_V3[difficulty] : difficulty;
  const k = view.mode === 'quick' ? { ...base, ...base.quick } : base;
  const who = personalityOf(me.candidateId);
  let plan = draft(view, id, k, who, rng);
  if (k.drafts > 1) {
    // Guess what rivals will do, then keep the plan that holds up best against the guesses.
    const rivals = view.players.filter((p) => p.id !== id && !p.eliminated);
    const guesses = Array.from({ length: 3 }, () => Object.fromEntries(rivals.map((r) => [r.id, draft(view, r.id, SKILL_V3.hard, personalityOf(r.candidateId), rng)])));
    const drafts = [plan, ...Array.from({ length: k.drafts - 1 }, (_, i) => draft(view, id, k, who, rng, (i % 4) * 0.8))];
    let top = -Infinity;
    for (const d of drafts) {
      let score = 0;
      for (const g of guesses) score += evaluateV3({ ...resolveTurn(view, { ...g, [id]: d }).state, turn: view.turn + 1 }, id);
      if (score > top) { top = score; plan = d; }
    }
  }
  return merge(plan);
}

/** Keep purchase order (which wallet pays depends on it); only back-to-back steps combine. */
function merge(plan: PendingPurchase[]): PurchaseIntent[] {
  const out: PurchaseIntent[] = [];
  for (const { kind, targetId, rungs } of plan) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind && prev.targetId === targetId && kind !== 'ability') prev.rungs += rungs;
    else out.push({ kind, targetId, rungs });
  }
  return out;
}
