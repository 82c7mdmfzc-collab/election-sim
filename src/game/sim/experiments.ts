/** Named experiments. Each job is one (experiment, variant, pairing) slice. */
import { candidateForRules } from '../candidateRules';
import { MASTERY_SCALE_V2, candidateAtLevel } from '../candidateMastery';
import { CANDIDATES, CANDIDATE_MAP, type CandidateDef } from '../candidates';
import type { Ruleset } from '../rules';
import { DEV, HELD_OUT, wanderer } from './players';
import { SKILL, planBotTurnV2, toBotView, type Skill } from '../botV2';
import type { BotDifficulty } from '../types';
import { playMatch, type LabOptions, type LabResult, type LabStrategy } from './lab';

export interface Job { income?: Record<string, number>; /** Candidate ids by label order; default rotates the free roster. */ cast?: string[]; stats?: ('l1' | 'l5')[]; variant: string; seats: string[]; from: number; games: number; seedBase: number; opts: LabOptions; group: 'dev' | 'held' | 'mixed' }
export interface Slice { job: Job; results: LabResult[] }

/** Hard, but it never uses its ability: measures what an ability is worth. */
const mute: LabStrategy = (state, id, rng) => planBotTurnV2(toBotView(state), id, 'hard', rng).filter((i) => i.kind !== 'ability');
const bot = (d: BotDifficulty): LabStrategy => (state, id, rng) => planBotTurnV2(toBotView(state), id, d, rng);
export const BOTS: Record<string, LabStrategy> = { easy: bot('easy'), medium: bot('medium'), hard: bot('hard'), impossible: bot('impossible') };
const ALL: Record<string, LabStrategy> = { ...DEV, ...HELD_OUT, ...BOTS, wanderer, mute };
/** Difficulty candidates, tried against their neighbours in both modes before one is adopted. */
const TRY: Record<string, Skill> = {
  easyA: { ...SKILL.easy, moves: 14 },
  easyB: { ...SKILL.easy, moves: 17 },
  easyC: { ...SKILL.easy, moves: 20 },
  easyD: { ...SKILL.easy, moves: 24 },
  medA: { ...SKILL.medium, dodge: 0.55, threat: 0.75, coalition: 0.8 },
  medB: { ...SKILL.medium, dodge: 0.7 },
  impA: { ...SKILL.impossible, drafts: 4 },
  impB: { ...SKILL.impossible, drafts: 6, noise: 0.8 },
  impC: { ...SKILL.impossible, drafts: 3, noise: 0.9, spend: 0.95 },
};
for (const [k, v] of Object.entries(TRY)) ALL[k] = (state, id, rng) => planBotTurnV2(toBotView(state), id, v, rng);
const FREE = CANDIDATES.filter((c) => c.unlockCost === 0);

const tuned = (c: CandidateDef, job: Job): CandidateDef => {
  const v2 = candidateForRules(c, job.opts.version);
  return job.income?.[c.id] ? { ...v2, baseIncome: job.income[c.id] } : v2;
};

export function runJob(job: Job): Slice {
  const results: LabResult[] = [];
  for (let g = job.from; g < job.from + job.games; g++) {
    const shift = g % job.seats.length; // rotate seats so position cancels out
    const seats = job.seats.map((_, i) => {
      const at = (i + shift) % job.seats.length;
      const label = job.seats[at];
      const strategy = ALL[label.split(':')[0]];
      if (!job.cast) return { label, candidate: tuned(FREE[(Math.floor(g / job.seats.length) + at * (1 + (Math.floor(g / (5 * job.seats.length)) % 4))) % FREE.length], job), strategy };
      const base = tuned(CANDIDATE_MAP[job.cast[at]], job);
      return { label, candidate: job.stats?.[at] === 'l5' ? candidateAtLevel(base, 5, job.opts.version === 2 ? MASTERY_SCALE_V2 : 1) : base, strategy };
    });
    results.push(playMatch(seats, job.seedBase + g, job.opts));
  }
  return { job, results };
}

const OFF: Partial<Ruleset> = { unclaimedFollow: false, shortLadder: false, abilities: false, networkMult: 1, headlineRounds: [], clinch: false, clashRefund: 0, electionRound: 12 };

/** Election methods on otherwise v1 rules: isolates the ending. */
export const ELECTIONS: Record<string, LabOptions> = {
  'v1 dice': { version: 1 },
  'A plurality': { version: 2, rules: { ...OFF, finish: 'plurality', runoffRounds: 2 } },
  'B full count': { version: 2, rules: { ...OFF, finish: 'count' } },
  'C battleground (carry)': { version: 2, rules: { ...OFF, finish: 'battleground', votesNeedCarry: true } },
  'A plurality (carry)': { version: 2, rules: { ...OFF, finish: 'plurality', runoffRounds: 2, votesNeedCarry: true } },
};
/** Why 270 is missed, and what fixes it. */
export const REACH: Record<string, LabOptions> = {
  'E count + neighbours': { version: 2, rules: { ...OFF, finish: 'count', unclaimedFollow: true } },
  'B + 30% income': { version: 2, rules: { ...OFF, finish: 'count', unclaimedFollow: false, incomeMult: 1.3 } },
  'E + 30% income': { version: 2, rules: { ...OFF, finish: 'count', unclaimedFollow: true, incomeMult: 1.3 } },
  'E + 30% income, round 14': { version: 2, rules: { ...OFF, finish: 'count', unclaimedFollow: true, incomeMult: 1.3, electionRound: 14 } },
};
const B = { ...OFF, finish: 'count' as const, unclaimedFollow: true, incomeMult: 1.2 };
/** One change at a time on top of the full count. */
export const RULES: Record<string, LabOptions> = {
  base: { version: 2, rules: B },
  'coalitions by lead': { version: 2, rules: { ...B, coalitionNeedsCarry: false } },
  'half refund': { version: 2, rules: { ...B, clashRefund: 0.5 } },
  clinch: { version: 2, rules: { ...B, clinch: true } },
  'short ladder': { version: 2, rules: { ...B, shortLadder: true } },
  abilities: { version: 2, rules: { ...B, abilities: true } },
  headlines: { version: 2, rules: { ...B, headlineRounds: [4, 7, 10] } },
  all: { version: 2, },
};

/** How much of a campaign's money comes from coalitions decides how hard a lead snowballs. */
const ECONOMY: Record<string, Partial<Ruleset>> = {
  'pay x1.0 base x1.2': { coalitionMult: 1, incomeMult: 1.2 },
  'pay x0.7 base x1.4': { coalitionMult: 0.7, incomeMult: 1.4 },
  'pay x0.5 base x1.6': { coalitionMult: 0.5, incomeMult: 1.6 },
  'pay x0.35 base x1.8': { coalitionMult: 0.35, incomeMult: 1.8 },
};

const QUICKS: Record<string, Partial<Ruleset>> = {
  'r7': {}, 'r8': { electionRound: 8 }, 'r7 pay.6': { coalitionMult: 0.6 }, 'r8 pay.6 inc1.8': { electionRound: 8, coalitionMult: 0.6, incomeMult: 1.8 },
  'r8 pay.6 cash1.2 inc1.9': { electionRound: 8, coalitionMult: 0.6, incomeMult: 1.9, startingCashMult: 1.2 },
};

export function pairJobs(variants: Record<string, LabOptions>, names: string[], games: number, seedBase: number, group: Job['group']): Job[] {
  const jobs: Job[] = [];
  for (const [variant, opts] of Object.entries(variants)) {
    for (let a = 0; a < names.length; a++) for (let b = a + 1; b < names.length; b++) {
      jobs.push({ variant, seats: [names[a], names[b]], from: 0, games, seedBase: seedBase + a * 1000 + b * 100000, opts, group });
    }
  }
  return jobs;
}
/** Three and four player tables from rotating line-ups. */
export function tableJobs(variants: Record<string, LabOptions>, names: string[], size: number, games: number, seedBase: number, group: Job['group']): Job[] {
  return Object.entries(variants).flatMap(([variant, opts]) => names.map((_, i) => ({
    variant, seats: Array.from({ length: size }, (_x, k) => names[(i + k) % names.length]), from: 0, games, seedBase: seedBase + i * 1000, opts, group,
  })));
}

export function plan(name: string, games: number): Job[] {
  const dev = Object.keys(DEV);
  const held = [...Object.keys(HELD_OUT), 'big4', 'engine'];
  switch (name) {
    case 'elections': return pairJobs(ELECTIONS, dev, games, 1, 'dev');
    case 'reach': return pairJobs(REACH, dev, games, 1, 'dev');
    case 'reach4': return tableJobs(REACH, dev, 4, games, 8e6, 'dev');
    case 'elections3': return tableJobs(ELECTIONS, dev, 3, games, 7e6, 'dev');
    case 'elections4': return tableJobs(ELECTIONS, dev, 4, games, 8e6, 'dev');
    case 'rules': return pairJobs(RULES, dev, games, 1, 'dev');
    case 'rules4': return tableJobs({ standard: { version: 2 }, quick: { version: 2, mode: 'quick' } }, dev, 4, games, 9e6, 'dev');
    case 'economy': return Object.entries(ECONOMY).flatMap(([variant, rules]) => [['easy', 'medium'], ['medium', 'hard'], ['medium', 'denier'], ['medium', 'breadth'], ['hard', 'engine'], ['hard', 'surge'], ['hard', 'hard']].map((seats) => ({ variant, seats, from: 0, games, seedBase: 2.5e7, opts: { version: 2 as const, rules }, group: 'dev' as const })));
    case 'bots': return ladder(['wanderer', 'easy', 'medium', 'hard', 'impossible'], games);
    case 'botsquick': return ladder(['easy', 'medium', 'hard', 'impossible'], games, 'quick');
    case 'tiers': return (['standard', 'quick'] as const).flatMap((mode) => [['wanderer', 'easyA'], ['wanderer', 'easyB'], ['wanderer', 'easyC'], ['wanderer', 'easyD'], ['easyA', 'medium'], ['easyB', 'medium'], ['easyC', 'medium'], ['easyD', 'medium'], ['medium', 'hard'], ['hard', 'impA']].map((seats) => ({ variant: `${mode} ${seats.join(' v ')}`, seats, from: 0, games, seedBase: 2.1e7, opts: { version: 2 as const, mode }, group: 'dev' as const })));
    case 'botsvs': return ['medium', 'hard', 'impossible'].flatMap((b) => [...dev, ...Object.keys(HELD_OUT)].map((n) => ({ variant: `${b}`, seats: [b, n], from: 0, games, seedBase: 3e7, opts: { version: 2 as const }, group: 'mixed' as const })));
    case 'mirror': return (['standard', 'quick'] as const).flatMap((mode) => [2, 3, 4].flatMap((n) => ['medium', 'hard'].map((b) => ({ variant: `${mode} ${b} x${n}`, seats: Array.from({ length: n }, () => b), from: 0, games: games * n, seedBase: 4e7, opts: { version: 2 as const, mode }, group: 'dev' as const }))));
    case 'cast': return cast(games, 6e7, 'hard');
    case 'ability': return CANDIDATES.map((c) => ({ variant: 'ability used v never used', seats: [`hard:${c.id}`, `mute:${c.id}x`], cast: [c.id, c.id], from: 0, games, seedBase: 9e7, opts: { version: 2 as const }, group: 'dev' as const }));
    case 'quick': return Object.entries(QUICKS).flatMap(([variant, rules]) => ['medium', 'hard'].flatMap((b) => [2, 4].map((n) => ({ variant, seats: Array.from({ length: n }, () => b), from: 0, games: games * n, seedBase: 4.5e7, opts: { version: 2 as const, mode: 'quick' as const, rules }, group: 'dev' as const }))));
    case 'castmed': return cast(games, 6.1e7, 'medium');
    case 'castheld': return cast(games, 6.6e8, 'medium');
    case 'mastery': return CANDIDATES.filter((c) => c.id !== 'washington').map((c) => ({ variant: 'l5 v l1', seats: ['hard:L5', 'hard:L1'], cast: [c.id, c.id], stats: ['l5', 'l1'] as ('l5' | 'l1')[], from: 0, games, seedBase: 7e7, opts: { version: 2 as const }, group: 'dev' as const }));
    case 'validate': return pairJobs({ standard: { version: 2 }, quick: { version: 2, mode: 'quick' } }, held, games, 5e8, 'held');
    default: throw new Error(`unknown experiment ${name}`);
  }
}

/** Each bot tier against the next one up. */
function ladder(tiers: string[], games: number, mode: 'standard' | 'quick' = 'standard'): Job[] {
  return tiers.slice(1).flatMap((t, i) => Array.from({ length: 4 }, (_, k) => ({ variant: `${tiers[i]} v ${t}`, seats: [tiers[i], t], from: k * games, games, seedBase: 2e7, opts: { version: 2 as const, mode }, group: 'dev' as const })));
}
/** Round robin of every candidate at standard stats, same bot on both sides. */
function cast(games: number, seedBase: number, skill: string): Job[] {
  const jobs: Job[] = [];
  CANDIDATES.forEach((a, i) => CANDIDATES.forEach((b, j) => {
    if (j > i) jobs.push({ variant: `candidates (${skill})`, seats: [`${skill}:${a.id}`, `${skill}:${b.id}`], cast: [a.id, b.id], from: 0, games, seedBase: seedBase + i * 1000 + j * 100000, opts: { version: 2 }, group: 'dev' });
  }));
  return jobs;
}

export { ROUND_INCOME } from '../candidateRules';
