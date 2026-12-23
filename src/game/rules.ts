/**
 * rules.ts: versioned rulesets (pure, edge-safe).
 *
 * A match stores `rulesVersion` + `mode`; everything numeric about how that match
 * plays is looked up here. A state with no `rulesVersion` is a pre-2.0 match and
 * resolves exactly as it did before (RULES_V1), so old saves and lobbies finish
 * under the rules they started with. A version this build does not know throws:
 * callers check `supportsRules` first, and nothing ever falls back to other rules.
 */
import { STATE_GROUP_MAP, minRungsForDominance, secureLevel, sizeOf } from './config';
import { ALL_STATES } from './statesData';
import type { GameState, Ladder, RulesVersion, StateGroup, US_State } from './types';

export type CampaignMode = 'standard' | 'quick';

/**
 * How Election Day is settled when nobody has the votes outright:
 *  dice         v1: random election rounds, hung colleges replay, last place eliminated
 *  plurality    extra runoff rounds, then most electoral votes wins
 *  count        one night: leaders take every state, last place's votes transfer until 270
 *  battleground called states lock, one more round in the rest, then the full count
 */
export type FinishRule = 'dice' | 'plurality' | 'count' | 'battleground';

export interface Ruleset {
  readonly version: RulesVersion;
  readonly finish: FinishRule;
  /** Round whose resolution is followed by Election Day (null = not on a calendar). */
  readonly electionRound: number | null;
  readonly runoffRounds: number;
  /** Influence needed before a state counts for votes: lead only, or the carry line. */
  readonly votesNeedCarry: boolean;
  /** Influence needed before a state counts toward a coalition. */
  readonly coalitionNeedsCarry: boolean;
  /** On Election Day, a state nobody invested in goes with its neighbours. */
  readonly unclaimedFollow: boolean;
  /** Share of a collided spend that is returned. */
  readonly clashRefund: number;
  readonly shortLadder: boolean;
  readonly abilities: boolean;
  /** Multiplier on national network income. */
  readonly networkMult: number;
  /** Rounds on which a headline is in force. Announced one round earlier. */
  readonly headlineRounds: readonly number[];
  readonly startingCashMult: number;
  readonly incomeMult: number;
  /** Multiplier on coalition payouts. Large payouts snowball the leader. */
  readonly coalitionMult: number;
  /** End the match early once someone has 270 in secured states. */
  readonly clinch: boolean;

  // ── Rules 3 ────────────────────────────────────────────────────────────────
  /** Hold and secure levels and the price shape. Absent = the older ladders. */
  readonly ladder?: Ladder;
  /** From this round on, opening a state costs the normal price. */
  readonly openReliefRound?: number;
  /** Share of a group's votes needed to control it. */
  readonly coalitionShare: number;
  /** Coalition income per electoral vote in the group ($1k). Absent = the printed payout. */
  readonly payPerVote?: number;
  /** What controlling a coalition that includes an undecided state adds there. */
  readonly support: { readonly each: number; readonly cap: number };
  /** Chance each round that the election is called once every state has been entered. */
  readonly callChance?: number;
  /** The last round that can be played whatever happens. */
  readonly roundLimit?: number;
}

export const RULES_V1: Ruleset = {
  version: 1, finish: 'dice', electionRound: null, runoffRounds: 0,
  votesNeedCarry: false, coalitionNeedsCarry: true, unclaimedFollow: false, clashRefund: 0, shortLadder: false,
  abilities: false, networkMult: 1, headlineRounds: [],
  startingCashMult: 1, incomeMult: 1, coalitionMult: 1, clinch: false,
  coalitionShare: 0.5, support: { each: 0, cap: 0 },
};

export const RULES_STANDARD: Ruleset = {
  ...RULES_V1,
  version: 2, finish: 'count', electionRound: 12,
  unclaimedFollow: true, clashRefund: 0.5, shortLadder: true,
  abilities: true, networkMult: 2, headlineRounds: [4, 7, 10],
  incomeMult: 1.2, clinch: true,
};

export const RULES_QUICK: Ruleset = {
  ...RULES_STANDARD, electionRound: 8, headlineRounds: [5],
  startingCashMult: 1.2, incomeMult: 1, coalitionMult: 0.6,
};

/** Elector 2.1. Every number here was chosen by simulation: docs/elector-2.1/BALANCE.md. */
export const RULES_STANDARD_V3: Ruleset = {
  ...RULES_V1,
  version: 3, finish: 'count', electionRound: null,
  clashRefund: 0.5, abilities: true, networkMult: 1.5,
  ladder: { hold: [2, 3, 5], secure: [6, 8, 13], open: 3, price: 0.8 },
  openReliefRound: 12, coalitionShare: 0.35, payPerVote: 0.4, support: { each: 1, cap: 1 },
  callChance: 0.5, roundLimit: 24,
};

export const RULES_QUICK_V3: Ruleset = {
  ...RULES_STANDARD_V3, electionRound: 8, roundLimit: 8, callChance: undefined, openReliefRound: undefined, payPerVote: 0.5,
  ladder: { hold: [2, 2, 3], secure: [4, 5, 7], open: 2, price: 0.8 },
};

/** Headline rounds when a Rules 3 campaign turns them on. */
export const HEADLINES_V3: Record<CampaignMode, readonly number[]> = { standard: [4, 7, 10, 13, 16], quick: [4, 6] };

/** The newest rules this build can play. Lobbies stamped higher must be refused. */
export const CURRENT_RULES_VERSION = 3;

/** Can this build play a match stamped with `version`? */
export function supportsRules(version: unknown): version is RulesVersion | undefined {
  return version == null || version === 1 || version === 2 || version === 3;
}

/** Stamp a brand-new match with its rules. Mutates and returns `state`. */
export function stampRules<T extends GameState>(state: T, mode: CampaignMode, matchSeed: number, version: 2 | 3 = 2): T {
  state.rulesVersion = version;
  state.mode = mode;
  state.matchSeed = matchSeed >>> 0;
  const { startingCashMult } = rulesFor(state);
  for (const p of state.players) p.nationalCash = Math.round(p.nationalCash * startingCashMult);
  return state;
}

type RulesKey = Pick<GameState, 'rulesVersion' | 'mode' | 'rulesOverride' | 'headlines'>;

function baseRules(state: RulesKey): Ruleset {
  const quick = state.mode === 'quick';
  switch (state.rulesVersion ?? 1) {
    case 1: return RULES_V1;
    case 2: return quick ? RULES_QUICK : RULES_STANDARD;
    case 3: return quick ? RULES_QUICK_V3 : RULES_STANDARD_V3;
    default: throw new Error(`This match uses rules version ${state.rulesVersion}, which this build cannot play.`);
  }
}

export function rulesFor(state: RulesKey): Ruleset {
  const base = baseRules(state);
  if (!state.rulesOverride && !(state.headlines && base.version === 3)) return base;
  return { ...base, ...(state.headlines ? { headlineRounds: HEADLINES_V3[state.mode ?? 'standard'] } : {}), ...state.rulesOverride };
}

/** Election Day when it is on the calendar (runoffs move it later). Null when players bring it on. */
export function electionDay(state: GameState): number | null {
  const rules = rulesFor(state);
  if (rules.electionRound == null) return null;
  // Snap Election brings the date forward, but never closer than round 5.
  const early = state.modifiers?.electionStartTurn != null ? 3 : 0;
  return Math.max(Math.min(5, rules.electionRound), rules.electionRound - early) + (state.extraRounds ?? 0);
}

/** Influence that secures `s` in this match. */
export function secureAt(state: RulesKey, s: US_State): number {
  const rules = rulesFor(state);
  return secureLevel(s.id, s.electoralVotes, { shortLadder: rules.shortLadder, ladder: rules.ladder });
}

/** Influence that makes `s` count for a coalition, and in Rules 3 for votes. */
export function holdAt(state: RulesKey, s: US_State): number {
  const ladder = rulesFor(state).ladder;
  return ladder ? ladder.hold[sizeOf(s.id, s.electoralVotes)] : minRungsForDominance(s.id, s.electoralVotes);
}

/** Votes a campaign must hold in a group to control it. */
export function votesToControl(rules: Ruleset, g: StateGroup): number {
  return Math.floor(g.totalEV * rules.coalitionShare) + 1;
}

/** What control of a group pays each round before a candidate's own modifier ($1k). */
export function coalitionBase(rules: Ruleset, g: StateGroup): number {
  return (rules.payPerVote != null ? Math.round((g.totalEV * rules.payPerVote) / 5) * 5 : g.bonusPayout) * rules.coalitionMult;
}

/**
 * What a set of coalitions pays one campaign each round ($1k), after the campaign's
 * own modifiers. Every coalition pays its full advertised amount however many the
 * campaign controls. `boost` is a headline payday.
 */
export function coalitionIncome(
  rules: Ruleset, groupIds: readonly string[], payoutModifiers: Record<string, number>, mult = 1, boost?: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(groupIds.map((id) => [id,
    Math.round(coalitionBase(rules, STATE_GROUP_MAP[id]) * mult * (1 + (payoutModifiers[id] ?? 0)) * (boost?.[id] ?? 1))]));
}

/** Coalitions `playerId` controls now and what each pays them a round. */
export function coalitionIncomeOf(state: GameState, playerId: string): Record<string, number> {
  const p = state.players.find((x) => x.id === playerId);
  const held = Object.keys(state.stateGroupDominance).filter((g) => state.stateGroupDominance[g] === playerId);
  return coalitionIncome(rulesFor(state), held, p?.payoutModifiers ?? {}, state.modifiers?.coalitionPayoutMult ?? 1);
}

/** What control of `groupId` pays this campaign each round ($1k). */
export function coalitionPay(state: GameState, groupId: string, payoutModifiers: Record<string, number>): number {
  const g = STATE_GROUP_MAP[groupId];
  const rules = rulesFor(state);
  return Math.round(coalitionBase(rules, g) * (state.modifiers?.coalitionPayoutMult ?? 1) * (1 + (payoutModifiers[groupId] ?? 0)));
}

/** Rounds left including this one: 1 means the vote follows this round. Null when nobody can know. */
export function roundsToElection(state: GameState): number | null {
  if (rulesFor(state).version === 3 && state.electionScheduled) return 1;
  const day = electionDay(state);
  return day == null ? null : Math.max(1, day - state.turn + 1);
}

export interface ElectionOutlook {
  /** States someone has put influence in, out of 51. */
  entered: number;
  untouched: string[];
  /** Chance of a call at the start of each coming round, once the map is entered. */
  chance: number;
  /** Every state is entered, so the next round may be the last. */
  live: boolean;
  /** This is the final campaigning round. */
  final: boolean;
  limit: number;
}

/** Everything public about when a Rules 3 Standard campaign ends. Null for fixed-date campaigns. */
export function electionOutlook(state: GameState): ElectionOutlook | null {
  const rules = rulesFor(state);
  if (rules.callChance == null || rules.roundLimit == null) return null;
  const untouched = untouchedStates(state);
  return {
    entered: ALL_STATES.length - untouched.length, untouched,
    chance: state.modifiers?.electionStartTurn != null ? 1 : rules.callChance,
    live: untouched.length === 0, final: state.electionScheduled, limit: rules.roundLimit,
  };
}

/** A campaign whose secured states alone win it (Rules 3): nothing left to play can change the result. */
export function settledFor(state: Pick<GameState, 'securedBy' | 'modifiers'>): string | null {
  const line = Math.max(270, state.modifiers?.winThreshold ?? 270); const votes: Record<string, number> = {};
  for (const s of ALL_STATES) { const p = state.securedBy[s.id]; if (p && (votes[p] = (votes[p] ?? 0) + s.electoralVotes) >= line) return p; }
  return null;
}

export function untouchedStates(state: Pick<GameState, 'rungs' | 'securedBy'>): string[] {
  return ALL_STATES.filter((s) => !state.securedBy[s.id] && !Object.values(state.rungs[s.id] ?? {}).some((n) => n > 0)).map((s) => s.id);
}
