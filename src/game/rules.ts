/**
 * rules.ts: versioned rulesets (pure, edge-safe).
 *
 * A match stores `rulesVersion` + `mode`; everything numeric about how that match
 * plays is looked up here. A state with no `rulesVersion` is a pre-2.0 match and
 * resolves exactly as it did before (RULES_V1), so old saves and lobbies finish
 * under the rules they started with.
 */
import { secureLevel } from './config';
import type { GameState, US_State } from './types';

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
  readonly version: 1 | 2;
  readonly finish: FinishRule;
  /** Round whose resolution is followed by Election Day (null = v1 dice). */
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
}

export const RULES_V1: Ruleset = {
  version: 1, finish: 'dice', electionRound: null, runoffRounds: 0,
  votesNeedCarry: false, coalitionNeedsCarry: true, unclaimedFollow: false, clashRefund: 0, shortLadder: false,
  abilities: false, networkMult: 1, headlineRounds: [],
  startingCashMult: 1, incomeMult: 1, coalitionMult: 1, clinch: false,
};

export const RULES_STANDARD: Ruleset = {
  version: 2, finish: 'count', electionRound: 12, runoffRounds: 0,
  votesNeedCarry: false, coalitionNeedsCarry: true, unclaimedFollow: true, clashRefund: 0.5, shortLadder: true,
  abilities: true, networkMult: 2, headlineRounds: [4, 7, 10],
  startingCashMult: 1, incomeMult: 1.2, coalitionMult: 1, clinch: true,
};

export const RULES_QUICK: Ruleset = {
  ...RULES_STANDARD, electionRound: 8, headlineRounds: [5],
  startingCashMult: 1.6, incomeMult: 1.8, coalitionMult: 0.6,
};

/** The newest rules this build can play. Lobbies stamped higher must be refused. */
export const CURRENT_RULES_VERSION = 2;

/** Stamp a brand-new match with Rules 2.0. Mutates and returns `state`. */
export function stampRules<T extends GameState>(state: T, mode: CampaignMode, matchSeed: number): T {
  state.rulesVersion = 2;
  state.mode = mode;
  state.matchSeed = matchSeed >>> 0;
  const { startingCashMult } = rulesFor(state);
  for (const p of state.players) p.nationalCash = Math.round(p.nationalCash * startingCashMult);
  return state;
}

export function rulesFor(state: Pick<GameState, 'rulesVersion' | 'mode' | 'rulesOverride'>): Ruleset {
  const base = state.rulesVersion !== 2 ? RULES_V1 : state.mode === 'quick' ? RULES_QUICK : RULES_STANDARD;
  return state.rulesOverride ? { ...base, ...state.rulesOverride } : base;
}

/** Election Day for this match (v2 only; runoffs move it later). */
export function electionDay(state: GameState): number | null {
  const rules = rulesFor(state);
  if (rules.electionRound == null) return null;
  // Snap Election brings the date forward, but never closer than round 5.
  const early = state.modifiers?.electionStartTurn != null ? 3 : 0;
  return Math.max(Math.min(5, rules.electionRound), rules.electionRound - early) + (state.extraRounds ?? 0);
}

/** Influence that secures `s` in this match. */
export function secureAt(state: Pick<GameState, 'rulesVersion' | 'mode' | 'rulesOverride'>, s: US_State): number {
  return secureLevel(s.id, s.electoralVotes, { shortLadder: rulesFor(state).shortLadder });
}

/** Rounds left including this one: 1 means the vote follows this round. */
export function roundsToElection(state: GameState): number | null {
  const day = electionDay(state);
  return day == null ? null : Math.max(1, day - state.turn + 1);
}
