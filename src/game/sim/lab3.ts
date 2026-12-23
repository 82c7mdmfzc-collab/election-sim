/**
 * lab3.ts: Rules 3 matches for balance work. Dev-only, never shipped. Plays the
 * production engine and bots and records the facts the 2.1 report needs.
 * Run through scripts/e2/lab3.mjs.
 */
import { candidateForRules } from '../candidateRules';
import { MASTERY_SCALE_V2, candidateAtLevel } from '../candidateMastery';
import { CANDIDATES, CANDIDATE_MAP, type CandidateDef } from '../candidates';
import { NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUPS_BY_STATE } from '../config';
import { fullCount, resolveElection, resolveTurn, rollElection, tallyElectoralVotes } from '../engine';
import { buildPlan } from '../plan';
import { coalitionIncomeOf, holdAt, rulesFor, untouchedStates, type CampaignMode, type Ruleset } from '../rules';
import { ALL_STATES, createInitialGameStateFromPlayers, playerFromCandidate } from '../statesData';
import { SKILL_V3, planBotTurnV3, type SkillV3 } from '../botV3';
import { toBotView } from '../botV2';
import type { BotDifficulty, GameState } from '../types';
import type { LabStrategy } from './lab';
import { DEV3, HELD3 } from './players3';
import { hashSeed, mulberry32 } from './runGame';

export interface Job3 {
  id: number; variant: string; seats: string[]; cast?: string[]; from: number; games: number; seedBase: number;
  mode?: CampaignMode; rules?: Partial<Ruleset>; start?: number; income?: number; incomes?: Record<string, number>; levels?: number[];
}
export interface Game3 {
  winner: string; seat: number; cand: string; cands: string[]; rounds: number; full: number | null; cap: boolean;
  /** Winner's position at the end. */
  secured: number; coalitions: number; firstCoalition: number | null; networks: number;
  /** Money the winner spent, by where it came from. */
  share: { base: number; coalition: number; network: number };
  forfeits: number; forfeited: number; breaks: number; changes: number;
  /** Sole coalition / vote leader at mid-game, and whether they won. */
  ecoLeadWon: boolean | null; /** Same, a quarter of the way in: high here means unavoidable. */ earlyEcoWon: boolean | null; /** Midpoint leader still led income at the end. */ ecoKept: boolean | null; ecoSwaps: number; voteLeadWon: boolean | null;
  lastLead: number; comeback: boolean; margin: number; undecidedEv: number; uncalled: number; outright: boolean; decidedBy: string;
  clashes: number; stops: number; clinchRound: number | null; earlySecure: number | null;
  /** Votes the winner took only thanks to coalition support in undecided states. */
  supportEv: number; netPayback: number[];
}

const bot = (d: BotDifficulty | SkillV3): LabStrategy => (s, id, rng) => planBotTurnV3(toBotView(s), id, d, rng);
/** A strong bot that never uses one part of the game: what is that part worth? */
const without = (p: Partial<SkillV3>): LabStrategy => bot({ ...SKILL_V3.hard, ...p });
const S: Record<string, LabStrategy> = {
  easy: bot('easy'), medium: bot('medium'), hard: bot('hard'), impossible: bot('impossible'),
  noCoalition: without({ coalition: 0, disrupt: 0 }), noNetwork: without({ networks: 0 }), noAbility: without({ ability: false }),
  noTiming: without({ timing: 0 }), noDisrupt: without({ disrupt: 0 }), noDodge: without({ dodge: 0 }), mediumDodge: without({ dodge: 0.3 }), calm: without({ noise: 0.7 }), seesAll: without({ threat: 0.7 }), softSecure: without({ secure: 0.85 }), halfNet: without({ networks: 0.55 }), ...DEV3, ...HELD3,
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

export function runJob3(job: Job3): { job: Job3; results: Game3[] } {
  const results: Game3[] = [];
  for (let g = job.from; g < job.from + job.games; g++) {
    const n = job.seats.length; const shift = g % n; const mode = job.mode ?? 'standard';
    const order = job.seats.map((_, i) => (i + shift) % n);
    const cands = order.map((at) => (job.cast ? CANDIDATE_MAP[job.cast[at]] : CANDIDATES[(Math.floor(g / n) * 3 + at * (1 + (Math.floor(g / (10 * n)) % 4))) % CANDIDATES.length]));
    const build = (c: CandidateDef, at: number) => {
      const leveled = job.levels ? candidateAtLevel(c, job.levels[at] as 1, MASTERY_SCALE_V2) : c;
      const v = candidateForRules(leveled, 3, mode);
      return { ...v, startingCash: v.startingCash + ((job.start ?? 0) ? job.start! - 400 : 0), baseIncome: job.incomes?.[c.id] ?? job.income ?? v.baseIncome };
    };
    results.push(match(order.map((at) => job.seats[at]), cands.map((c, i) => build(c, order[i])), job.seedBase + g, mode, job.rules));
  }
  return { job, results };
}

function match(names: string[], cands: CandidateDef[], seed: number, mode: CampaignMode, over?: Partial<Ruleset>): Game3 {
  let st: GameState = createInitialGameStateFromPlayers(cands.map((c, i) => playerFromCandidate(c, { id: `p${i}`, name: names[i] })));
  st = { ...st, rulesVersion: 3, mode, matchSeed: hashSeed(`m${seed}`), electionSeed: hashSeed(`vote${seed}`), ...(over ? { rulesOverride: over } : {}) };
  const rules = rulesFor(st); const ids = st.players.map((p) => p.id);
  const rng = mulberry32(hashSeed(`g${seed}`));
  const leaders: (string | null)[] = []; const g: Partial<Game3> = { forfeits: 0, forfeited: 0, breaks: 0, changes: 0, clashes: 0, firstCoalition: null, clinchRound: null, earlySecure: null };
  const netStart: Record<string, number> = {}; const payback: number[] = []; const netSpent: Record<string, number> = {}; const netGot: Record<string, number> = {};
  let full: number | null = null; const eco: (string | null)[] = []; const vote: (string | null)[] = []; let stops = 0; let t = 1;
  for (;; t++) {
    st = { ...st, turn: t };
    if (full == null && untouchedStates(st).length === 0) full = t - 1;
    st.electionScheduled = rollElection(st, rng);
    const plans: Record<string, ReturnType<typeof buildPlan>['pending']> = {};
    st.players.forEach((p, i) => {
      plans[p.id] = buildPlan(st, p.id, S[names[i].split(':')[0]](st, p.id, rng)).pending;
      stops += new Set(plans[p.id].map((m) => m.kind + m.targetId)).size;
      for (const m of plans[p.id]) if (m.kind === 'national') { const k = `${p.id}:${m.targetId}`; netStart[k] ??= t; netSpent[k] = (netSpent[k] ?? 0) + m.cost; }
    });
    const out = resolveTurn(st, plans);
    st = out.state;
    g.clashes! += out.report.clashedStates.length;
    for (const e of out.report.events ?? []) {
      if (e.type === 'coalition') {
        g.changes!++; if (e.to && g.firstCoalition == null) g.firstCoalition = t;
        if (e.from) { g.breaks!++; if ((e.forfeited ?? 0) > 0) { g.forfeits!++; g.forfeited! += e.forfeited!; } }
      }
      if (e.type === 'secure' && !e.national && g.earlySecure == null) g.earlySecure = t;
      if (e.type === 'income') for (const [n, v] of Object.entries(e.networks)) {
        const k = `${e.playerId}:${n}`; const was = netGot[k] ?? 0; netGot[k] = was + v;
        if (was < netSpent[k] && netGot[k] >= netSpent[k]) payback.push(t - netStart[k] + 1);
      }
    }
    const ev = tallyElectoralVotes(st).evByPlayer;
    const rank = ids.slice().sort((a, b) => ev[b] - ev[a]);
    leaders.push(ev[rank[0]] === ev[rank[1]] ? leaders[leaders.length - 1] ?? null : rank[0]);
    if (g.clinchRound == null && ids.some((i) => ALL_STATES.reduce((a, s) => a + (st.securedBy[s.id] === i ? s.electoralVotes : 0), 0) >= 270)) g.clinchRound = t;
    // Sole leader in coalition income, and in projected votes, after each round.
    const pay = ids.map((i) => [i, sum(coalitionIncomeOf(st, i))] as const).sort((a, b) => b[1] - a[1]);
    eco.push(pay[0][1] > (pay[1]?.[1] ?? 0) ? pay[0][0] : null); vote.push(ev[rank[0]] > ev[rank[1]] ? rank[0] : null);
    if (st.electionScheduled) break;
  }
  const result = resolveElection(st).result ?? fullCount(st);
  const w = result.winner!; const wi = ids.indexOf(w);
  // The campaign's own midpoint, known only once it has ended.
  const at = (a: (string | null)[], share: number) => a[Math.max(0, Math.ceil(t * share) - 1)];
  const solo = eco.filter((x) => x);
  let last = 0; for (let i = 1; i < leaders.length; i++) if (leaders[i] !== leaders[i - 1] && leaders[i - 1]) last = i + 1;
  const evs = Object.values(result.evByPlayer).sort((a, b) => b - a);
  const books = (st.history ?? []).map((h) => h.books![w]);
  const got = { base: books.reduce((a, b) => a + b.base, 0), coalition: books.reduce((a, b) => a + b.coalition, 0), network: books.reduce((a, b) => a + b.network, 0) };
  const total = Math.max(1, sum(got));
  let undecidedEv = 0; let supportEv = 0;
  const first = result.stages?.[0]?.stateLeaders ?? result.stateLeaders;
  for (const s of ALL_STATES) {
    if (st.securedBy[s.id]) continue;
    const top = Math.max(...ids.map((i) => st.rungs[s.id]?.[i] ?? 0));
    if (top >= holdAt(st, s) || !first[s.id]) continue;
    undecidedEv += s.electoralVotes;
    if ((st.rungs[s.id]?.[first[s.id]!] ?? 0) < top || ((STATE_GROUPS_BY_STATE[s.id] ?? []).some((x) => st.stateGroupDominance[x] === first[s.id]) && ids.filter((i) => (st.rungs[s.id]?.[i] ?? 0) === top).length > 1)) supportEv += s.electoralVotes;
  }
  return {
    ...(g as Game3), winner: names[wi], seat: wi, cand: cands[wi].id, cands: cands.map((c) => c.id), rounds: t, full,
    cap: rules.callChance != null && t >= (rules.roundLimit ?? 99),
    secured: ALL_STATES.filter((s) => st.securedBy[s.id] === w).length,
    coalitions: STATE_GROUPS.filter((x) => st.stateGroupDominance[x.id] === w).length,
    networks: NATIONAL_GROUPS.filter((x) => (st.natRungs[x.id]?.[w] ?? 0) >= 4).length,
    share: { base: got.base / total, coalition: got.coalition / total, network: got.network / total },
    ecoLeadWon: at(eco, 0.5) ? at(eco, 0.5) === w : null, earlyEcoWon: at(eco, 0.25) ? at(eco, 0.25) === w : null,
    ecoKept: at(eco, 0.5) && at(eco, 1) ? at(eco, 0.5) === at(eco, 1) : null, ecoSwaps: solo.filter((x, i) => i > 0 && x !== solo[i - 1]).length,
    voteLeadWon: at(vote, 0.5) ? at(vote, 0.5) === w : null,
    lastLead: last / t, comeback: leaders[Math.max(0, Math.floor((t * 2) / 3) - 1)] !== w,
    margin: evs[0] - (evs[1] ?? 0), undecidedEv, uncalled: 538 - sum(result.evByPlayer), supportEv,
    outright: (result.stages?.length ?? 1) === 1 && result.evByPlayer[w] >= 270, decidedBy: result.decidedBy ?? 'majority',
    stops: stops / t / ids.length, netPayback: payback,
  };
}
export const NAMES = { dev: Object.keys(DEV3), held: Object.keys(HELD3), candidates: CANDIDATES.map((c) => c.id) };
