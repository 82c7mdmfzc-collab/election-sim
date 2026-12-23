export type PlayerId = string;
/** Rules a match can be played under. Absent on a match means 1. */
export type RulesVersion = 1 | 2 | 3;
import type { Ruleset } from './rules.ts';

export type StateId = string;
export type StateGroupId = string;
export type NationalGroupId = string;

// ── Static map entity ─────────────────────────────────────────────────────────
export interface US_State {
  readonly id: StateId;
  readonly name: string;
  readonly electoralVotes: number;
  readonly baseCampaignCost: number;
  /** Derived at runtime via maxRungsFor(); not stored on the literal. */
  readonly maxRungs: 8 | 12 | 16;
}

// ── Economy entities ──────────────────────────────────────────────────────────
export interface StateGroup {
  readonly id: StateGroupId;
  /** Polished player-facing name; falls back to `id` when absent. */
  readonly label?: string;
  readonly members: readonly StateId[];
  readonly totalEV: number;
  /** Cash deposited to dominant player's group wallet each turn ($1k units). */
  readonly bonusPayout: number;
}

export interface NationalGroup {
  readonly id: NationalGroupId;
  /** Polished player-facing name; falls back to `id` when absent. */
  readonly label?: string;
  readonly maxRungs: 10;
  /** Cash to nationalCash for rung≥5 leader each turn ($1k units). */
  readonly turnBonus: number;
  /** Cost per rung to climb this national ladder ($1k units). */
  readonly rungCost: number;
}

// ── Player runtime state ──────────────────────────────────────────────────────
export interface PlayerState {
  readonly id: PlayerId;
  readonly candidateId: string;
  readonly name: string;
  /**
   * Cost modifiers: keyed by StateGroupId or NationalGroupId.
   * Reduces (or, when negative, raises) effective rung cost:
   * effectiveCost = baseCost * (1 - affinity). A negative value is a cost
   * penalty (e.g. -0.20 → 1.20× cost).
   */
  readonly affinities: Record<string, number>;
  /**
   * Profit modifiers: keyed by StateGroupId or NationalGroupId.
   * Scales the per-turn payout for that group: payout * (1 + modifier).
   * Positive = extra profit, negative = profit reduction.
   */
  readonly payoutModifiers: Record<string, number>;
  /** Flat War Chest income this player receives each turn ($1k units). */
  readonly baseIncome?: number;
  nationalCash: number;
  groupWallets: Record<StateGroupId, number>;
  eliminated: boolean;
  /** Computer-controlled seat (Solo mode). Absent/false = human. */
  isBot?: boolean;
  /** Bot strength when isBot is true. */
  botDifficulty?: BotDifficulty;
}

export type BotDifficulty = 'easy' | 'medium' | 'hard' | 'impossible';

// ── Progress tracking ─────────────────────────────────────────────────────────
/** Current rung count per state per player. */
export type RungMap = Record<StateId, Record<PlayerId, number>>;
/** Current rung count per national group per player. */
export type NatRungMap = Record<NationalGroupId, Record<PlayerId, number>>;
/**
 * Monotonic sequence number at which a player last incremented their rung
 * in a state. Lower = reached that count first → wins ties.
 */
export type ReachSeq = Record<StateId, Record<PlayerId, number>>;
export type NatReachSeq = Record<NationalGroupId, Record<PlayerId, number>>;

// ── Core authoritative game state (fully JSON-serializable) ──────────────────
export interface GameState {
  turn: number;
  /** Monotonic counter; stamps every rung increment for "reached-first" ties. */
  seqCounter: number;
  players: PlayerState[];
  rungs: RungMap;
  natRungs: NatRungMap;
  reachSeq: ReachSeq;
  natReachSeq: NatReachSeq;
  /** Permanently locked states (max rung, no clash). null = still contested. */
  securedBy: Record<StateId, PlayerId | null>;
  natSecuredBy: Record<NationalGroupId, PlayerId | null>;
  /** Which player currently dominates each State Group. null = no one. */
  stateGroupDominance: Record<StateGroupId, PlayerId | null>;
  /** Number of elections that ended without a 270+ winner (escalator). */
  hungColleges: number;
  /** True when the current planning round has warned players an election fires after resolution. */
  electionScheduled: boolean;
  /** Rolled rule modifiers in effect for this game (absent = standard rules). Every
   *  engine read is `?? base`, so an absent object reproduces today's behavior. */
  modifiers?: GameModifiers;
  /** Ids of the modifiers rolled at game start (drives the reveal + HUD chip). */
  activeModifierIds?: string[];
  // ── Rules 2.0 (all optional: absent = a pre-2.0 match, see rules.ts) ─────────
  rulesVersion?: RulesVersion;
  mode?: 'standard' | 'quick';
  /** Seeds headlines, bots and the last-resort tiebreak. */
  matchSeed?: number;
  /**
   * Rules 3 matches played on one device: seeds the election call, so reloading can
   * never change it. Never handed to bots, and never set online, where the server
   * draws fresh randomness once per round instead.
   */
  electionSeed?: number;
  /** Rules 3: this campaign was started with Headlines on. */
  headlines?: boolean;
  /** Runoff rounds added after the calendar Election Day. */
  extraRounds?: number;
  /** States locked for a battleground round. */
  calledStates?: Record<StateId, PlayerId>;
  /** Players who have spent their signature ability. */
  abilityUsed?: Record<PlayerId, boolean>;
  /** Votes held and the round that total was first reached (tiebreak). */
  evReached?: Record<PlayerId, { ev: number; round: number }>;
  /** Votes per player after each round: results graph and replay. */
  history?: RoundRecord[];
  /** Balance experiments only; never set by the app or the server. */
  rulesOverride?: Partial<Ruleset>;
}

/**
 * Rule-twist effects applied for a whole game (see game/modifiers.ts for the
 * catalog + rolling). Every field is optional; the engine treats absent fields as
 * the base rule. Clamped by config.normalizeModifiers before it reaches the engine.
 */
export interface GameModifiers {
  /** State-group coalition `bonusPayout` multiplier (Coalition Windfall). */
  coalitionPayoutMult?: number;
  /** National-ladder `turnBonus` multiplier (Lobby Frenzy). */
  nationalBonusMult?: number;
  /** Flat per-turn campaign income multiplier (High Turnout). */
  incomeMult?: number;
  /** Megastate (CA/FL/TX/NY) rung-cost multiplier (Megastate Fire Sale). */
  megastateCostMult?: number;
  /** Non-megastate rung-cost multiplier (Grassroots). */
  nonMegastateCostMult?: number;
  /** Extra starting cash added to every seat (War Chest). */
  startingCashBonus?: number;
  /** Turn the election window opens (Snap Election); default ELECTION_START_TURN. */
  electionStartTurn?: number;
  /** EV needed to win; default WIN_THRESHOLD (Landslide Line). */
  winThreshold?: number;
  /** Lift the first-entry rung cap — buy as many as affordable (Ground Game). */
  entryCapLifted?: boolean;
  /** End each resolution by knocking a rung off the tightest state (October Surprise). */
  octoberSurprise?: boolean;
  /** Shorter ladders: secure at 6 / 8 / 12 (Rules 2.0). Derived from the ruleset. */
  shortLadder?: boolean;
  /** Levels and prices of a Rules 3 match. Derived from the ruleset, never stored. */
  ladder?: Ladder;
  /** Coalition payout multipliers this round (headline payday). Derived. */
  coalitionBoost?: Record<StateGroupId, number>;
  /** Per-state price multipliers this round (headline sale, Rally). Derived, never stored. */
  stateCostMults?: Record<StateId, number>;
  /** States whose first-visit limit is lifted this round (Ground Game). Derived. */
  openStates?: Record<StateId, true>;
}

/** Influence levels and price shape. Triples are small states / medium states / megastates. */
export interface Ladder {
  readonly hold: readonly [number, number, number];
  readonly secure: readonly [number, number, number];
  /** Price multiplier on the first influence in a state. */
  readonly open: number;
  /** Price multiplier on every influence. */
  readonly price: number;
}

// ── Pending allocation (per player, hidden until resolution) ──────────────────
export interface WalletDraw {
  wallet: StateGroupId | 'NATIONAL';
  amount: number;
}

/** 'ability' is a Rules 2.0 action and always carries rungs: 0. */
export type PlanKind = 'state' | 'national' | 'ability';

export interface PendingPurchase {
  kind: PlanKind;
  /** State or network id; '' for an ability with no target. */
  targetId: StateId | NationalGroupId;
  /** Rungs being added this turn. */
  rungs: number;
  /** Total effective cost after affinity discount. */
  cost: number;
  /** Ordered breakdown of which wallets were debited. */
  walletDraw: WalletDraw[];
}

/** Client-submitted allocation intent. Cost and wallet draw are server-derived. */
export interface PurchaseIntent {
  kind: PlanKind;
  targetId: StateId | NationalGroupId;
  rungs: number;
}

// ── Per-round purchase log (drives the Resolution ticker overlay) ─────────────
export interface RoundPurchase {
  playerId: PlayerId;
  candidateId: string;
  kind: PlanKind;
  /** stateId (e.g. 'GA') or nationalGroupId (e.g. 'Gun Lobby') */
  targetId: string;
  rungsBought: number;
  /** $k units, same scale as PendingPurchase.cost */
  cost: number;
}

// ── Election results ──────────────────────────────────────────────────────────
export interface ElectoralResult {
  readonly evByPlayer: Record<PlayerId, number>;
  readonly stateLeaders: Record<StateId, PlayerId | null>;
  readonly winner: PlayerId | null;
  /** Player IDs who win by forfeit (leaver quit mid-game). All listed players receive a win. */
  readonly forfeitVictors?: readonly PlayerId[];
  /** Rules 2.0 count, one entry per stage of election night. */
  readonly stages?: readonly CountStage[];
  /** How the winner was decided. */
  readonly decidedBy?: 'majority' | 'transfer' | 'tiebreak' | 'plurality';
  readonly tiebreak?: 'states' | 'influence' | 'earliest' | 'draw';
}

/** One pass of the count. `eliminated` is dropped after this stage. */
export interface CountStage {
  readonly evByPlayer: Record<PlayerId, number>;
  readonly stateLeaders: Record<StateId, PlayerId | null>;
  readonly eliminated?: PlayerId;
}

// ── Turn resolution report (drives the RESOLUTION-phase UI / clash animation) ──
export interface SecuredEvent {
  kind: 'state' | 'national';
  targetId: StateId | NationalGroupId;
  playerId: PlayerId;
}

export interface TurnReport {
  /** State IDs where ≥2 players clashed (reverted + forfeited cash) this turn. */
  clashedStates: StateId[];
  /** National group IDs where a clash occurred this turn. */
  clashedNational: NationalGroupId[];
  /** Targets newly locked (max rung, solo) this turn. */
  newlySecured: SecuredEvent[];
  /** Net national-cash delta per player across the turn (purchases + income). */
  incomeByPlayer: Record<PlayerId, number>;
  /** Ordered story of the round (Rules 2.0). Drives the recap and analysis. */
  events?: TurnEvent[];
}

/** One finished round, kept small so it can ride in saves and lobbies. */
export interface RoundRecord {
  round: number;
  ev: Record<PlayerId, number>;
  /** Rules 3: votes of states held, the totals the board shows. */
  held?: Record<PlayerId, number>;
  /** States that changed hands this round. */
  flips: [StateId, PlayerId][];
  /** Rules 3: each campaign's money this round. */
  books?: Record<PlayerId, RoundBooks>;
}

/** Where one campaign's money came from and went in one round ($1k units). */
export interface RoundBooks {
  spent: number;
  base: number;
  coalition: number;
  network: number;
  /** Kept back by a collision or a blocked state. */
  wasted: number;
  /** Unspent coalition reserves lost with control. */
  forfeited: number;
}

export type TurnEvent =
  | { type: 'ability'; playerId: PlayerId; targetId: string }
  | { type: 'gain'; playerId: PlayerId; targetId: string; national: boolean; from: number; to: number; cost: number }
  | { type: 'clash'; targetId: string; national: boolean; playerIds: PlayerId[]; refund: number; lost: number; /** The state was untouched, so each campaign kept one influence. */ opened?: boolean }
  | { type: 'blocked'; playerId: PlayerId; byId: PlayerId; targetId: StateId; refund: number }
  | { type: 'flip'; targetId: StateId; from: PlayerId | null; to: PlayerId; ev: number }
  | { type: 'secure'; playerId: PlayerId; targetId: string; national: boolean }
  /** `forfeited` is what `from` had left in that reserve; `lostPay` and `newPay` are per round. */
  | { type: 'coalition'; groupId: string; from: PlayerId | null; to: PlayerId | null; forfeited?: number; lostPay?: number; newPay?: number }
  /** Rules 3: income by source, in the order it was paid. */
  | { type: 'income'; playerId: PlayerId; base: number; coalitions: Record<StateGroupId, number>; networks: Record<NationalGroupId, number> }
  | { type: 'headline'; playerId: PlayerId; targetId: StateId; amount: number };

// ── Multiplayer / Supabase types ──────────────────────────────────────────────

export type GamePhase =
  | 'SETUP' | 'MENU' | 'PLANNING' | 'RESOLUTION'
  | 'ELECTION' | 'ELECTION_TALLY' | 'GAME_OVER';

/**
 * Shape stored in the `game_state` JSONB column of the `lobbies` table.
 * Extends GameState with the Zustand phase fields needed for full UI reconstruction
 * and the multiplayer coordination fields managed by the host.
 */
export interface LobbyGameState extends GameState {
  phase: GamePhase;
  activePlayerIndex: number;
  electionResult: ElectoralResult | null;
  lastIncome: Record<PlayerId, number>;
  lastTurnReport: TurnReport | null;
  prevDominance: Record<string, PlayerId | null>;
  electionTallyProgress: number;
  /** Player ID of the client that runs resolveTurn and drives phase transitions. */
  hostPlayerId: PlayerId;
  /** Player IDs that have clicked End Turn for the current round. */
  submittedPlayers: PlayerId[];
  /** Accumulated pending purchases per player; merged atomically via RPC. */
  pendingSubmissions: Record<PlayerId, PendingPurchase[]>;
  /** Flat log of all purchases this round; drives the Resolution ticker overlay. Optional for backward-compat with old Supabase rows. */
  lastRoundPurchases?: RoundPurchase[];
  /** UTC epoch ms when the current planning turn expires; synced to all clients. Optional for backward-compat. */
  turnDeadlineUtc?: number | null;
  /** Per-turn time limit in seconds, set once at game start. The server uses this
   *  to compute each new turn's deadline from its own clock. Optional for back-compat. */
  turnTimeLimitSec?: number | null;
}

// ── Waiting-room types (before game starts) ───────────────────────────────────

export interface WaitingPlayer {
  id: string;           // UUID assigned at join time
  candidateId: string;  // e.g., 'harris', 'trump'
  name: string;         // custom display name entered by the player
  isHost: boolean;
  /** Waiting-room computer seat. Bots are host-managed and have no auth binding. */
  isBot?: boolean;
  /** Bot strength for waiting-room computer seats. */
  botDifficulty?: BotDifficulty;
}

export interface WaitingLobbyState {
  playerCount: number;
  hostPlayerId: string;
  players: WaitingPlayer[];
  /** Rules the match will use. Absent means the original rules (older clients and servers). */
  rulesVersion?: RulesVersion;
  mode?: 'standard' | 'quick';
  /** Host opted into "Crazy Mode" (2 guaranteed modifiers). Read by create_lobby. */
  crazyMode?: boolean;
}
