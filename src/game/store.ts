/**
 * Zustand store — single source of truth for all mutable game state.
 *
 * Phase flow:
 *   PLANNING → (each player submits) → RESOLUTION
 *   RESOLUTION → (confirmResolution) → PLANNING [or ELECTION]
 *   ELECTION → (resolveElection) → PLANNING [or ELECTION_TALLY]
 *   ELECTION_TALLY → (completeTally) → GAME_OVER
 *   Rules 3: the final campaigning round goes straight from PLANNING to ELECTION, so
 *   no recap or finished board is ever shown before the count.
 *
 * Hot-seat mode (multiplayerMode='single'):
 *   activePlayerIndex walks the player list. HandoffCurtain enforces turn privacy.
 *
 * Online mode (multiplayerMode='online'):
 *   All players allocate simultaneously. localPlayerId identifies this device's
 *   player. The host collects all pendingSubmissions, runs resolveTurn, and pushes
 *   the resolved state to Supabase. Guests receive it via Realtime → syncFromPayload.
 *   Phase transitions (confirmResolution, resolveElection, completeTally) are
 *   host-only — guests are blocked by a guard and receive the new phase via Realtime.
 */

import { setUpdateRequiredFromServer } from '../utils/updateGate';
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AudioManager } from '../utils/audioManager';
import { assignPlayerColors, type ResolvedColor } from './colors';
import {
  resolveTurn,
  rollElection,
  resolveElection as engineResolveElection,
  tallyElectoralVotes,
} from './engine';
import { electionPreview, hashSeed } from './campaign';
import { candidateForRules } from './candidateRules';
import { buildPlan, quoteMove } from './plan';
import { rulesFor, stampRules, supportsRules, type CampaignMode } from './rules';
import { createInitialGameState, createInitialGameStateFromPlayers, ALL_STATES } from './statesData';
import { STATE_GROUPS } from './config';
import { dailyDateKey, getDailyChallengeConfig, resolveDailyOpponents } from './dailyChallenge';
import { applyRolledModifiers, dailyModifierId } from './modifiers';
import { recordDailyResultRemote } from './profile';
import { MASTERY_SCALE_V2, candidateAtMastery } from './candidateMastery';
import { rpcForfeitAndFinish } from '../utils/supabaseClient';
import { advanceHostPhase } from '../utils/multiplayerActions';
import { pushMySubmission, resolveHostTurn } from '../utils/multiplayerActions';
import { saveSession, clearSession } from '../utils/sessionStore';
import { clearGameTiming, gameDurationSeconds, markGameStarted, track } from '../utils/analytics';
import { recordDailyChallengeResult } from '../utils/localPrefs';
import { useProfile } from '../hooks/useProfile';
import { CANDIDATE_MAP, type CandidateDef } from './candidates';
import { canResumeCampaign } from './savedCampaign';
import type {
  BotDifficulty,
  ElectoralResult,
  GamePhase,
  GameState,
  LobbyGameState,
  PendingPurchase,
  PlanKind,
  PlayerState,
  RoundPurchase,
  TurnReport,
} from './types';

// Re-export so existing imports of GamePhase from this module still compile.
export type { GamePhase } from './types';

// ── Working-cash snapshot (applied during allocation, before resolution) ──────
interface WorkingCash {
  nationalCash: number;
  groupWallets: Record<string, number>;
}

// ── Store shape ───────────────────────────────────────────────────────────────

export interface StartOptions {
  modifierIds?: string[];
  mode?: CampaignMode;
  /** Fixes headlines, bots and tiebreaks (Daily Race: the same for everyone). */
  seed?: string;
  /** Announced twists. Off unless the player asks for them. */
  headlines?: boolean;
  /** Ignore mastery so every player has the same candidate (Daily Race). */
  standardStats?: boolean;
}

interface GameStore extends GameState {
  phase: GamePhase;
  activePlayerIndex: number;
  pendingByPlayer: Record<string, PendingPurchase[]>;
  workingCash: Record<string, WorkingCash>;
  submitted: Record<string, boolean>;
  electionResult: ElectoralResult | null;
  lastIncome: Record<string, number>;
  lastTurnReport: TurnReport | null;
  lastRoundPurchases: RoundPurchase[];
  prevDominance: Record<string, string | null>;
  electionTallyProgress: number;
  resolutionTickerDone: boolean;
  hasSubmittedLocalTurn: boolean;
  /** True right after a game starts, until the VS matchup intro is dismissed. */
  versusPending: boolean;
  /** True when a modifier-roll reveal should play before the board (transient UI). */
  modifierRevealPending: boolean;
  /** Dismiss the modifier-roll reveal (called by ModifierRoll when the animation ends). */
  clearModifierReveal(): void;
  /** True while the current game is today's Daily Challenge (drives local streak + analytics). */
  isDailyChallenge: boolean;
  /** Date of the challenge being played, even if resumed after midnight. */
  dailyChallengeDate: string | null;
  /** True while a first-run guided campaign is active. */
  isOpeningCampaign: boolean;
  /**
   * True only while the player is actively viewing the in-game board this session.
   * NOT persisted, so it is false on every cold boot — a persisted in-progress
   * `phase` therefore no longer auto-reopens the game; the app lands on Home and
   * offers an explicit Resume. Set true by startGame/resumeGame.
   */
  viewingGame: boolean;

  /** An online match uses rules this build does not know: the player must update. Never persisted. */
  updateRequired: boolean;

  /** Unique id for the current game, set at start. Keys the once-per-game reward. */
  gameId: string | null;

  // ── Multiplayer ──────────────────────────────────────────────────────────────
  /** 'single' = hot-seat (default), 'online' = Supabase realtime. Persisted. */
  multiplayerMode: 'single' | 'online';
  /** Player ID this device controls in online mode. NOT persisted. */
  localPlayerId: string | null;
  /** Supabase lobby UUID for the current online session. NOT persisted. */
  lobbyId: string | null;
  /** Player ID designated as host (runs resolveTurn). NOT persisted. */
  hostPlayerId: string | null;
  /** Player IDs that have clicked End Turn this round (online mode). NOT persisted. */
  submittedPlayers: string[];

  // ── Turn timer ───────────────────────────────────────────────────────────────
  turnTimeLimit: number | null;
  turnDeadline: number | null;
  /** Time left when a local campaign is saved to Home. */
  pausedTurnMs: number | null;
  handoffAckKey: string | null;
  /** True while a full-screen heads-up modal (the election-approaching banner) is
   *  up; pauses the turn deadline like the hot-seat curtain. Transient, never
   *  persisted, so a resumed game never boots with a stuck-paused timer. */
  electionAlertOpen: boolean;

  // ── Actions ─────────────────────────────────────────────────────────────────
  initOnlineGame(players: PlayerState[]): void;
  /** Dismiss the VS matchup intro and drop into the board. */
  clearVersus(): void;
  /**
   * Start a hot-seat / Solo game. `botSeats` maps a chosen candidate's id to a
   * difficulty; those seats become computer-controlled (single-player only).
   */
  startGame(
    chosen: CandidateDef[],
    turnTimeLimit?: number | null,
    botSeats?: Record<string, BotDifficulty>,
    opts?: StartOptions,
  ): void;
  /**
   * Start today's Daily Challenge: the player brings their own candidate, and the
   * opposition (count, difficulty, turn timer, opponents) is derived from the UTC
   * date seed. Reuses startGame, then flags the game as the daily challenge.
   */
  startDailyChallenge(playerCandidate: CandidateDef, dateKey: string): void;
  /** Start the guided first campaign: one Easy bot, no timer, normal rules. */
  startOpeningCampaign(): void;
  allocate(kind: PlanKind, targetId: string, rungs: number): { ok: boolean; reason?: string };
  cancelAllocation(kind: PlanKind, targetId: string): void;
  clearPlan(): void;
  /** Retract just the most-recently queued rung for a target (refunds it). */
  retractLastAllocation(kind: PlanKind, targetId: string): void;
  /** Replace a computer seat's whole plan (solo only). */
  setPlan(playerId: string, pending: PendingPurchase[]): void;
  submitTurn(): void;
  confirmResolution(): void;
  dismissResolutionTicker(): void;
  resolveElection(): void;
  advanceTallyProgress(): void;
  completeTally(): void;
  reset(): void;
  abortGame(): void;
  returnToMenu(): void;
  /** Re-enter a persisted in-progress game from Home (sets viewingGame true). */
  resumeGame(): void;
  /** Leave the board for Home without abandoning the game (Android back). */
  minimizeGame(): void;

  // ── Multiplayer actions ──────────────────────────────────────────────────────
  /** Set session metadata after joining/creating a lobby. */
  setMultiplayerMeta(meta: {
    lobbyId: string;
    localPlayerId: string;
    hostPlayerId: string;
  }): void;
  /**
   * Accept a fully resolved game state pushed from Supabase.
   * Rebuilds derived state (workingCash, pendingByPlayer) and preserves session
   * identity fields (localPlayerId, lobbyId, hostPlayerId, multiplayerMode).
   */
  syncFromPayload(payload: LobbyGameState): void;
  /**
   * Live-update the "who's ready" list during an in-progress PLANNING turn,
   * without disturbing turn/phase/cash. Lets every client reflect opponents'
   * submissions as they arrive (the waiting-room "Thinking…/Ready ✓" badges).
   */
  mergeSubmittedFromRemote(turn: number, submitted: string[]): void;
  /** Clear online session and return to single-player defaults. */
  clearMultiplayerMeta(): void;

  // ── Turn-timer actions ───────────────────────────────────────────────────────
  setTurnTimeLimit(seconds: number | null): void;
  armTurnDeadline(now?: number): void;
  pauseTurnDeadline(): void;
  setElectionAlertOpen(open: boolean): void;
  acknowledgeHandoff(now?: number): void;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildWorkingCash(players: PlayerState[]): Record<string, WorkingCash> {
  const m: Record<string, WorkingCash> = {};
  for (const p of players) {
    m[p.id] = { nationalCash: p.nationalCash, groupWallets: { ...p.groupWallets } };
  }
  return m;
}

function emptyPending(players: PlayerState[]): Record<string, PendingPurchase[]> {
  return Object.fromEntries(players.map((p) => [p.id, []]));
}

function emptySubmitted(players: PlayerState[]): Record<string, boolean> {
  return Object.fromEntries(players.map((p) => [p.id, false]));
}

/** Optional match fields a merge-style `set` would otherwise carry into the next match. */
const CLEAR_V2 = {
  rulesVersion: undefined, mode: undefined, matchSeed: undefined, extraRounds: undefined, calledStates: undefined,
  electionSeed: undefined, headlines: undefined,
  abilityUsed: undefined, evReached: undefined, modifiers: undefined, activeModifierIds: undefined, history: undefined,
} satisfies Partial<GameState>;

/** Unique-enough id for one game session — keys the once-per-game reward grant. */
function newGameId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function activePlayers(players: PlayerState[]): PlayerState[] {
  return players.filter((p) => !p.eliminated);
}

const BOT_DIFFICULTY_RANK: Record<BotDifficulty, number> = { easy: 1, medium: 2, hard: 3, impossible: 4 };

function strongestBotDifficulty(players: PlayerState[]): BotDifficulty | null {
  let best: BotDifficulty | null = null;
  for (const p of players) {
    if (!p.isBot || !p.botDifficulty) continue;
    if (!best || BOT_DIFFICULTY_RANK[p.botDifficulty] > BOT_DIFFICULTY_RANK[best]) best = p.botDifficulty;
  }
  return best;
}

function trackStartedGame(
  gameId: string,
  mode: 'single' | 'bot' | 'online',
  players: PlayerState[],
  turnTimeLimit: number | null,
) {
  markGameStarted(gameId);
  const bots = players.filter((p) => p.isBot);
  track('game_started', {
    game_id: gameId,
    game_mode: mode,
    candidate_id: players[0]?.candidateId ?? 'unknown',
    opponent_count: Math.max(0, players.length - 1),
    player_count: players.length,
    bot_count: bots.length,
    difficulty: strongestBotDifficulty(players),
    turn_timer_seconds: turnTimeLimit,
  });
}

function trackAbandonedGame(s: GameStore, reason: 'abort' | 'return_to_menu') {
  if (!s.gameId || s.phase === 'SETUP' || s.phase === 'MENU' || s.phase === 'GAME_OVER') return;
  const bots = s.players.filter((p) => p.isBot);
  track('game_abandoned', {
    game_id: s.gameId,
    game_mode: s.multiplayerMode === 'online' ? 'online' : bots.length > 0 ? 'bot' : 'single',
    phase: s.phase,
    turn_number: s.turn,
    duration_seconds: gameDurationSeconds(s.gameId),
    reason,
  });
  clearGameTiming(s.gameId);
}

function recordableModeFor(s: GameStore): 'bot' | 'daily' | 'online' | null {
  if (s.multiplayerMode === 'online') return 'online';
  if (s.isDailyChallenge) return 'daily';
  return s.players.some((p) => p.isBot) ? 'bot' : null;
}

function recordForfeitLoss(s: GameStore): void {
  if (!s.gameId || s.phase === 'SETUP' || s.phase === 'MENU' || s.phase === 'GAME_OVER') return;
  const mode = recordableModeFor(s);
  if (!mode) return;

  const ownerId = s.multiplayerMode === 'online' ? s.localPlayerId : s.players[0]?.id ?? null;
  if (!ownerId) return;

  const owner = s.players.find((p) => p.id === ownerId) ?? null;
  const bots = s.players.filter((p) => p.isBot);
  const securedStates = Object.values(s.securedBy).filter((pid) => pid === ownerId).length;
  const coalitionsDominated = Object.values(s.stateGroupDominance).filter((pid) => pid === ownerId).length;
  const electoralVotes = tallyElectoralVotes(s).evByPlayer[ownerId] ?? 0;
  const botDifficulty = strongestBotDifficulty(bots);

  if (s.isDailyChallenge) {
    const dateKey = s.dailyChallengeDate ?? dailyDateKey();
    recordDailyChallengeResult(dateKey, false, electoralVotes);
    if (useProfile.getState().userId) void recordDailyResultRemote(dateKey, false, electoralVotes);
  }

  void useProfile.getState().applyGameResult({
    gameId: s.gameId,
    won: false,
    securedStates,
    coalitionsDominated,
    mode,
    botDifficulty,
    botCount: bots.length,
    turns: s.turn,
    electoralVotes,
    candidateId: owner?.candidateId ?? null,
    opponentCount: Math.max(0, s.players.length - 1),
  });
}

/** Rules 3: this planning round is the last one, so its result is settled by the count. */
function finalRound(state: GameState): boolean {
  return state.electionScheduled && rulesFor(state).version === 3;
}

function rollScheduledElectionForTurn<T extends GameState>(state: T, turn = state.turn): boolean {
  return rollElection({ ...state, turn });
}

/**
 * Re-price a plan after something is removed. Removing an ability can raise prices
 * or limits, so moves that no longer fit are dropped instead of being kept wrongly.
 */
function replan(s: GameStore, playerId: string, kept: PendingPurchase[]): Partial<GameStore> {
  const { pending, working } = buildPlan(s, playerId, kept);
  if (!working) return {};
  return {
    pendingByPlayer: { ...s.pendingByPlayer, [playerId]: pending },
    workingCash: { ...s.workingCash, [playerId]: { nationalCash: working.nationalCash, groupWallets: working.groupWallets } },
  };
}

/** Returns the player this device should operate as (local in online; activeIndex in hot-seat). */
function localPlayer(s: GameStore): PlayerState | null {
  if (s.multiplayerMode === 'online' && s.localPlayerId) {
    return s.players.find((p) => p.id === s.localPlayerId && !p.eliminated) ?? null;
  }
  return activePlayers(s.players)[s.activePlayerIndex] ?? null;
}

/**
 * In online mode, all post-resolution phase transitions are server-authoritative
 * (see advanceHostPhase → resolve-turn Edge Function), so the host no longer
 * computes them locally and pushes. Returns true if the transition was delegated
 * to the server (caller should not run local logic); false for single/bot, where
 * the caller applies the transition locally.
 */
function delegatePhaseIfOnline(
  s: GameStore,
  action: 'confirmResolution' | 'resolveElection' | 'completeTally',
  apply: (resolved: LobbyGameState) => void,
): boolean {
  if (s.multiplayerMode !== 'online') return false;
  // Only the host triggers the server transition; guests wait for Realtime.
  if (s.localPlayerId === s.hostPlayerId && s.lobbyId) {
    void advanceHostPhase(s.lobbyId, action, apply);
  }
  return true;
}

// ── Store ─────────────────────────────────────────────────────────────────────

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => {
      const initial = createInitialGameState();

      return {
        ...initial,
        phase: 'SETUP',
        activePlayerIndex: 0,
        pendingByPlayer: emptyPending(initial.players),
        workingCash: buildWorkingCash(initial.players),
        submitted: emptySubmitted(initial.players),
        electionResult: null,
        lastIncome: Object.fromEntries(initial.players.map((p) => [p.id, 0])),
        lastTurnReport: null,
        lastRoundPurchases: [],
        prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
        electionTallyProgress: 0,
        resolutionTickerDone: false,
        hasSubmittedLocalTurn: false,
        versusPending: false,
        modifierRevealPending: false,
        isDailyChallenge: false,
        dailyChallengeDate: null,
        isOpeningCampaign: false,
        viewingGame: false,
        updateRequired: false,
        gameId: null,
        multiplayerMode: 'single',
        localPlayerId: null,
        lobbyId: null,
        hostPlayerId: null,
        submittedPlayers: [],
        turnTimeLimit: null,
        turnDeadline: null,
        pausedTurnMs: null,
        handoffAckKey: null,
        electionAlertOpen: false,

        // ── startGame ─────────────────────────────────────────────────────────
        startGame(chosen, turnTimeLimit, botSeats, opts) {
          clearSession();
          const mastery = useProfile.getState().profile.candidateMastery;
          const leveledChosen = chosen.map((candidate) => {
            const base = candidateForRules(candidate, 3, opts?.mode);
            return botSeats?.[candidate.id] || opts?.standardStats ? base : candidateAtMastery(base, mastery, MASTERY_SCALE_V2);
          });
          const gameId = newGameId();
          const fresh = stampRules(createInitialGameState(leveledChosen), opts?.mode ?? 'standard', hashSeed(opts?.seed ?? gameId), 3);
          // Fixes when the election is called, so reloading cannot redraw it. The Daily
          // Race uses its date: everyone faces the same draw. Bots are never shown it.
          fresh.electionSeed = opts?.seed ? hashSeed(`${opts.seed}:call`) : Math.floor(Math.random() * 2 ** 32);
          if (opts?.headlines) fresh.headlines = true;
          // A whole-match modifier is only used when the caller asks for one (Daily Race).
          const modifierIds = opts?.modifierIds ?? [];
          applyRolledModifiers(fresh, modifierIds);
          // Tag computer-controlled seats (Solo). Player ids equal candidate ids
          // here, and every other map keys by id, so this is a safe overlay.
          const players = botSeats
            ? fresh.players.map((p) =>
                botSeats[p.candidateId]
                  ? { ...p, isBot: true, botDifficulty: botSeats[p.candidateId] }
                  : p,
              )
            : fresh.players;
          const nextTurnTimeLimit = turnTimeLimit === undefined ? get().turnTimeLimit : turnTimeLimit;
          trackStartedGame(gameId, players.some((p) => p.isBot) ? 'bot' : 'single', players, nextTurnTimeLimit);
          set({
            ...CLEAR_V2, ...fresh,
            players,
            gameId,
            phase: 'PLANNING',
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(fresh.players),
            workingCash: buildWorkingCash(fresh.players),
            submitted: emptySubmitted(fresh.players),
            electionResult: null,
            lastIncome: Object.fromEntries(fresh.players.map((p) => [p.id, 0])),
            lastTurnReport: null,
            lastRoundPurchases: [],
            prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            turnTimeLimit: nextTurnTimeLimit,
            turnDeadline: null,
            pausedTurnMs: null,
            electionAlertOpen: false,
            electionTallyProgress: 0,
            multiplayerMode: 'single',
            localPlayerId: null,
            lobbyId: null,
            hostPlayerId: null,
            submittedPlayers: [],
            handoffAckKey: '1:0',
            versusPending: true,
            modifierRevealPending: modifierIds.length > 0,
            isDailyChallenge: false,
            dailyChallengeDate: null,
            isOpeningCampaign: false,
            viewingGame: true,
          });
        },

        // ── startDailyChallenge ─────────────────────────────────────────────────
        startDailyChallenge(playerCandidate, dateKey) {
          const cfg = getDailyChallengeConfig(dateKey);
          const opponents = resolveDailyOpponents(dateKey, playerCandidate.id);
          const chosen = [playerCandidate, ...opponents];
          const botSeats = Object.fromEntries(opponents.map((o) => [o.id, cfg.difficulty]));
          // Reuse the standard solo start path (sets isDailyChallenge:false), then flag it.
          // The Daily always gets ONE deterministic modifier (same for everyone that day).
          get().startGame(chosen, cfg.turnTimeLimit, botSeats, { modifierIds: [dailyModifierId(dateKey)], seed: `daily:${dateKey}`, standardStats: true });
          // The daily modifier is predecided and already shown on the pre-game screen,
          // so skip the slot-machine reveal — it shouldn't feel like a random roll.
          set({ isDailyChallenge: true, dailyChallengeDate: dateKey, modifierRevealPending: false });
        },

        // ── startOpeningCampaign ────────────────────────────────────────────────
        startOpeningCampaign() {
          const human = CANDIDATE_MAP.tooley;
          const opponent = CANDIDATE_MAP.trump;
          // No modifier on the guided first mission — keep onboarding clean.
          get().startGame([human, opponent], null, { [opponent.id]: 'easy' }, { mode: 'standard' });
          track('first_mission_started', { candidate_id: human.id, opponent_id: opponent.id });
          set({ isOpeningCampaign: true });
        },

        // ── clearVersus ───────────────────────────────────────────────────────
        clearVersus() {
          set({ versusPending: false });
        },

        clearModifierReveal() {
          set({ modifierRevealPending: false });
        },

        // ── resumeGame ────────────────────────────────────────────────────────
        // Re-enter a persisted in-progress game from Home. viewingGame is the only
        // gate (never persisted → cold boot shows Home, not the board), so flipping
        // it true drops the player back into their saved game.
        resumeGame() {
          if (!canResumeCampaign(get().phase)) return;
          set({ viewingGame: true });
        },

        // ── minimizeGame ──────────────────────────────────────────────────────
        // Inverse of resumeGame: drop back to Home while the game stays persisted
        // and in progress. Home's Resume CTA re-enters it. Used by the Android
        // hardware back button so backing out never abandons a campaign.
        minimizeGame() {
          const snap = get();
          if (snap.multiplayerMode === 'online' || !canResumeCampaign(snap.phase)) return;
          AudioManager.stop('tick');
          set({
            viewingGame: false,
            turnDeadline: null,
            pausedTurnMs: snap.phase !== 'PLANNING' ? null : snap.turnDeadline == null
              ? snap.pausedTurnMs
              : Math.max(0, snap.turnDeadline - Date.now()),
          });
        },

        // ── allocate ──────────────────────────────────────────────────────────
        allocate(kind, targetId, rungs) {
          const snap = get();
          if (snap.phase !== 'PLANNING') return { ok: false };

          const player = localPlayer(snap);
          if (!player) return { ok: false };
          if (snap.multiplayerMode === 'online' && snap.submittedPlayers.includes(player.id)) return { ok: false };

          const wc = snap.workingCash[player.id];
          if (!wc) return { ok: false };

          const working: PlayerState = { ...player, nationalCash: wc.nationalCash, groupWallets: wc.groupWallets };
          const quote = quoteMove(snap, working, snap.pendingByPlayer[player.id] ?? [], { kind, targetId, rungs });
          if (!quote.ok) return { ok: false, reason: quote.reason };
          const { purchase } = quote;

          const nextWc = {
            nationalCash: wc.nationalCash,
            groupWallets: { ...wc.groupWallets },
          };
          for (const draw of purchase.walletDraw) {
            if (draw.wallet === 'NATIONAL') {
              nextWc.nationalCash -= draw.amount;
            } else {
              nextWc.groupWallets[draw.wallet] = (nextWc.groupWallets[draw.wallet] ?? 0) - draw.amount;
            }
          }

          set((s) => ({
            pendingByPlayer: {
              ...s.pendingByPlayer,
              [player.id]: [...(s.pendingByPlayer[player.id] ?? []), purchase],
            },
            workingCash: { ...s.workingCash, [player.id]: nextWc },
          }));
          return { ok: true };
        },

        // ── cancelAllocation ─────────────────────────────────────────────────
        cancelAllocation(kind, targetId) {
          const snap = get();
          if (snap.phase !== 'PLANNING') return;
          const player = localPlayer(snap);
          if (!player) return;
          if (snap.multiplayerMode === 'online' && snap.submittedPlayers.includes(player.id)) return;

          const pending = snap.pendingByPlayer[player.id] ?? [];
          const kept = pending.filter((p) => !(p.kind === kind && p.targetId === targetId));
          if (kept.length !== pending.length) set(replan(snap, player.id, kept));
        },

        clearPlan() {
          const snap = get();
          if (snap.phase !== 'PLANNING') return;
          const player = localPlayer(snap);
          if (!player || (snap.multiplayerMode === 'online' && snap.submittedPlayers.includes(player.id))) return;
          if (!snap.pendingByPlayer[player.id]?.length) return;
          set({
            pendingByPlayer: { ...snap.pendingByPlayer, [player.id]: [] },
            workingCash: {
              ...snap.workingCash,
              [player.id]: { nationalCash: player.nationalCash, groupWallets: { ...player.groupWallets } },
            },
          });
        },

        // ── retractLastAllocation ────────────────────────────────────────────
        // Pops only the most-recently queued purchase for a target and refunds
        // it (rung-by-rung undo), unlike cancelAllocation which clears the target.
        retractLastAllocation(kind, targetId) {
          const snap = get();
          if (snap.phase !== 'PLANNING') return;
          const player = localPlayer(snap);
          if (!player) return;
          if (snap.multiplayerMode === 'online' && snap.submittedPlayers.includes(player.id)) return;

          const pending = snap.pendingByPlayer[player.id] ?? [];
          let last = -1;
          pending.forEach((p, i) => { if (p.kind === kind && p.targetId === targetId) last = i; });
          if (last >= 0) set(replan(snap, player.id, pending.filter((_, i) => i !== last)));
        },

        setPlan(playerId, pending) {
          const snap = get();
          if (snap.phase !== 'PLANNING' || snap.multiplayerMode === 'online') return;
          set({ pendingByPlayer: { ...snap.pendingByPlayer, [playerId]: pending } });
        },

        // ── submitTurn ───────────────────────────────────────────────────────
        submitTurn() {
          const snap = get();
          if (snap.phase !== 'PLANNING') return;

          // ── Online mode: push pending; host resolves when all submitted ────
          if (snap.multiplayerMode === 'online') {
            const { localPlayerId, lobbyId, hostPlayerId } = snap;
            if (!localPlayerId || !lobbyId) return;
            if (snap.submittedPlayers.includes(localPlayerId)) return;

            const myPending = snap.pendingByPlayer[localPlayerId] ?? [];
            const myIntents = myPending.map(({ kind, targetId, rungs }) => ({ kind, targetId, rungs }));
            const nextSubmitted = [...snap.submittedPlayers, localPlayerId];

            // Optimistic local update so the "Waiting for others…" UI renders immediately
            set({ submittedPlayers: nextSubmitted, hasSubmittedLocalTurn: true });

            // Atomic merge via Postgres RPC (prevents race with simultaneous submits).
            // If it fails, roll back ONLY our own optimistic entry (other players may
            // have legitimately landed via Realtime in the meantime) so the player can
            // re-tap Submit instead of being stuck on "Waiting for others…".
            void pushMySubmission(lobbyId, localPlayerId, myIntents).then((ok) => {
              if (!ok) {
                set((s) => ({
                  submittedPlayers: s.submittedPlayers.filter((id) => id !== localPlayerId),
                  hasSubmittedLocalTurn: false,
                }));
              }
            });

            // If this device is the host AND everyone is now in, resolve immediately
            // without waiting for the Realtime round-trip.
            const allDone = snap.players
              .filter((p) => !p.eliminated && !p.isBot)
              .every((p) => nextSubmitted.includes(p.id));

            if (allDone && localPlayerId === hostPlayerId) {
              void resolveHostTurn(lobbyId, (resolved) => get().syncFromPayload(resolved));
            }
            return;
          }

          // ── Hot-seat mode: original logic ─────────────────────────────────
          const active = activePlayers(snap.players);
          const player = active[snap.activePlayerIndex];
          if (!player) return;

          const nextSubmitted = { ...snap.submitted, [player.id]: true };
          const nextIndex = snap.activePlayerIndex + 1;

          if (nextIndex < active.length) {
            set({ submitted: nextSubmitted, activePlayerIndex: nextIndex, turnDeadline: null });
            return;
          }

          const lastRoundPurchases: RoundPurchase[] = activePlayers(snap.players).flatMap((p) =>
            (snap.pendingByPlayer[p.id] ?? []).map((pp) => ({
              playerId: p.id,
              candidateId: p.candidateId,
              kind: pp.kind,
              targetId: pp.targetId,
              rungsBought: pp.rungs,
              cost: pp.cost,
            }))
          );
          const { state: newState, report } = resolveTurn(snap, snap.pendingByPlayer);
          // Rules 3: after the final campaigning round comes the count, not a recap.
          const night = finalRound(snap);
          set({
            ...newState,
            phase: night ? 'ELECTION' : 'RESOLUTION',
            ...(night ? { electionResult: electionPreview(newState), electionScheduled: false } : {}),
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(newState.players),
            workingCash: buildWorkingCash(newState.players),
            submitted: emptySubmitted(newState.players),
            lastIncome: report.incomeByPlayer,
            lastTurnReport: report,
            lastRoundPurchases,
            prevDominance: snap.stateGroupDominance,
            resolutionTickerDone: false,
          });
        },

        // ── dismissResolutionTicker ──────────────────────────────────────────
        dismissResolutionTicker() {
          set({ resolutionTickerDone: true });
        },

        // ── confirmResolution ────────────────────────────────────────────────
        confirmResolution() {
          const snap = get();
          if (snap.phase !== 'RESOLUTION') return;
          // Online: server-authoritative transition (host triggers, all sync via Realtime).
          if (delegatePhaseIfOnline(snap, 'confirmResolution', (resolved) => get().syncFromPayload(resolved))) return;

          if (snap.electionScheduled) {
            const result = electionPreview(snap);
            set({ electionResult: result, phase: 'ELECTION', electionScheduled: false });
          } else {
            const newDeadline = snap.turnTimeLimit != null ? Date.now() + snap.turnTimeLimit * 1000 : null;
            set((s) => ({
              phase: 'PLANNING',
              turn: s.turn + 1,
              electionScheduled: rollScheduledElectionForTurn(s, s.turn + 1),
              activePlayerIndex: 0,
              pendingByPlayer: emptyPending(s.players),
              workingCash: buildWorkingCash(s.players),
              submitted: emptySubmitted(s.players),
              submittedPlayers: [],
              hasSubmittedLocalTurn: false,
              handoffAckKey: `${s.turn + 1}:0`,
              turnDeadline: newDeadline,
            }));
            AudioManager.play('round_end');
          }
        },

        // ── resolveElection ──────────────────────────────────────────────────
        resolveElection() {
          const snap = get();
          if (snap.phase !== 'ELECTION' || !snap.electionResult) return;
          // Online: server-authoritative election resolution.
          if (delegatePhaseIfOnline(snap, 'resolveElection', (resolved) => get().syncFromPayload(resolved))) return;

          const outcome = engineResolveElection(snap);

          if (outcome.type === 'winner') {
            set({ phase: 'ELECTION_TALLY', electionResult: outcome.result, electionTallyProgress: 0 });
            return;
          }

          if (outcome.type === 'hung') {
            const newDeadline = snap.turnTimeLimit != null ? Date.now() + snap.turnTimeLimit * 1000 : null;
            set((s) => ({
              hungColleges: s.hungColleges + 1,
              electionScheduled: rollScheduledElectionForTurn(s, s.turn + 1),
              ...(outcome.nextState ? { extraRounds: outcome.nextState.extraRounds, calledStates: outcome.nextState.calledStates } : {}),
              electionResult: null,
              phase: 'PLANNING',
              turn: s.turn + 1,
              activePlayerIndex: 0,
              pendingByPlayer: emptyPending(s.players),
              workingCash: buildWorkingCash(s.players),
              submitted: emptySubmitted(s.players),
              submittedPlayers: [],
              hasSubmittedLocalTurn: false,
              handoffAckKey: `${s.turn + 1}:0`,
              turnDeadline: newDeadline,
            }));
            return;
          }

          // Elimination
          const nextState = outcome.nextState!;
          const remaining = activePlayers(nextState.players);

          if (remaining.length <= 1) {
            const winnerId = remaining[0]?.id ?? null;
            set({
              ...nextState,
              electionResult: winnerId
                ? { ...outcome.result, winner: winnerId }
                : outcome.result,
              phase: 'ELECTION_TALLY',
              electionTallyProgress: 0,
            });
            return;
          }

          const elimDeadline = snap.turnTimeLimit != null ? Date.now() + snap.turnTimeLimit * 1000 : null;
          set({
            ...nextState,
            electionResult: null,
            phase: 'PLANNING',
            turn: nextState.turn + 1,
            electionScheduled: rollScheduledElectionForTurn(nextState, nextState.turn + 1),
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(nextState.players),
            workingCash: buildWorkingCash(nextState.players),
            submitted: emptySubmitted(nextState.players),
            handoffAckKey: `${nextState.turn + 1}:0`,
            turnDeadline: elimDeadline,
          });
        },

        // ── advanceTallyProgress ─────────────────────────────────────────────
        advanceTallyProgress() {
          set((s) => ({ electionTallyProgress: s.electionTallyProgress + 1 }));
        },

        // ── completeTally ────────────────────────────────────────────────────
        completeTally() {
          const snap = get();
          // Online: server-authoritative (also flips the lobby to 'finished').
          if (delegatePhaseIfOnline(snap, 'completeTally', (resolved) => get().syncFromPayload(resolved))) return;
          set({ phase: 'GAME_OVER' });
        },

        // ── reset ────────────────────────────────────────────────────────────
        reset() {
          const fresh = createInitialGameState();
          set({
            ...CLEAR_V2, ...fresh,
            phase: 'SETUP',
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(fresh.players),
            workingCash: buildWorkingCash(fresh.players),
            submitted: emptySubmitted(fresh.players),
            electionResult: null,
            lastIncome: Object.fromEntries(fresh.players.map((p) => [p.id, 0])),
            lastTurnReport: null,
            lastRoundPurchases: [],
            prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
            electionTallyProgress: 0,
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            gameId: null,
            multiplayerMode: 'single',
            localPlayerId: null,
            lobbyId: null,
            hostPlayerId: null,
            submittedPlayers: [],
            turnTimeLimit: null,
            turnDeadline: null,
            pausedTurnMs: null,
            viewingGame: false,
            electionAlertOpen: false,
            handoffAckKey: null,
            isDailyChallenge: false,
            dailyChallengeDate: null,
            isOpeningCampaign: false,
          });
        },

        // ── abortGame ────────────────────────────────────────────────────────
        abortGame() {
          AudioManager.stop('tick');
          clearSession();
          const snap = get();
          trackAbandonedGame(snap, 'abort');
          recordForfeitLoss(snap);
          // Forfeit the online lobby (awards wins to remaining players) before leaving
          if (snap.multiplayerMode === 'online' && snap.lobbyId) {
            void rpcForfeitAndFinish(snap.lobbyId);
          }
          const fresh = createInitialGameState();
          set({
            ...CLEAR_V2, ...fresh,
            phase: 'MENU',
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(fresh.players),
            workingCash: buildWorkingCash(fresh.players),
            submitted: emptySubmitted(fresh.players),
            electionResult: null,
            lastIncome: Object.fromEntries(fresh.players.map((p) => [p.id, 0])),
            lastTurnReport: null,
            lastRoundPurchases: [],
            prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
            electionTallyProgress: 0,
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            gameId: null,
            multiplayerMode: 'single',
            localPlayerId: null,
            lobbyId: null,
            hostPlayerId: null,
            submittedPlayers: [],
            turnTimeLimit: null,
            turnDeadline: null,
            pausedTurnMs: null,
            viewingGame: false,
            electionAlertOpen: false,
            handoffAckKey: null,
            isDailyChallenge: false,
            dailyChallengeDate: null,
            isOpeningCampaign: false,
          });
          AudioManager.play('quit');
        },

        // ── returnToMenu ─────────────────────────────────────────────────────
        returnToMenu() {
          AudioManager.stop('tick');
          const snap = get();
          trackAbandonedGame(snap, 'return_to_menu');
          recordForfeitLoss(snap);
          if (snap.multiplayerMode === 'online' && snap.lobbyId) {
            void rpcForfeitAndFinish(snap.lobbyId);
          }
          clearSession();
          const fresh = createInitialGameState();
          set({
            ...CLEAR_V2, ...fresh,
            phase: 'MENU',
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(fresh.players),
            workingCash: buildWorkingCash(fresh.players),
            submitted: emptySubmitted(fresh.players),
            electionResult: null,
            lastIncome: Object.fromEntries(fresh.players.map((p) => [p.id, 0])),
            lastTurnReport: null,
            lastRoundPurchases: [],
            prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
            electionTallyProgress: 0,
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            gameId: null,
            multiplayerMode: 'single',
            localPlayerId: null,
            lobbyId: null,
            hostPlayerId: null,
            submittedPlayers: [],
            turnTimeLimit: null,
            turnDeadline: null,
            pausedTurnMs: null,
            viewingGame: false,
            electionAlertOpen: false,
            handoffAckKey: null,
            isDailyChallenge: false,
            dailyChallengeDate: null,
            isOpeningCampaign: false,
          });
        },

        // ── Multiplayer actions ───────────────────────────────────────────────
        setMultiplayerMeta({ lobbyId, localPlayerId, hostPlayerId }) {
          saveSession({ lobbyId, localPlayerId });
          set({ multiplayerMode: 'online', lobbyId, localPlayerId, hostPlayerId, submittedPlayers: [] });
        },

        syncFromPayload(payload) {
          // A room running rules this build does not know must not be guessed at.
          if (!supportsRules(payload.rulesVersion)) { set({ updateRequired: true }); setUpdateRequiredFromServer(); return; }
          // Defense-in-depth: turn numbers never legitimately decrease, so reject
          // any payload that tries to roll the game backward (a stale Realtime
          // event, or a tampered write). Phase transitions keep the same turn, so
          // only a strict decrease is rejected.
          const cur = get();
          if (
            cur.multiplayerMode === 'online' &&
            cur.phase !== 'SETUP' && cur.phase !== 'MENU' &&
            payload.turn < cur.turn
          ) {
            return;
          }
          // The reveal fires once, when a fresh online game (turn 1) first arrives.
          const startingOnlineGame =
            cur.phase !== 'PLANNING' && payload.phase === 'PLANNING' && payload.turn === 1;
          // One id per room and match, so results are recorded once even after a reload.
          const gameId = cur.lobbyId ? `mp-${cur.lobbyId}` : cur.gameId;
          if (startingOnlineGame && gameId && gameId !== cur.gameId) trackStartedGame(gameId, 'online', payload.players, payload.turnTimeLimitSec ?? null);
          set((s) => ({
            gameId,
            // Core GameState
            turn: payload.turn,
            seqCounter: payload.seqCounter,
            players: payload.players,
            rungs: payload.rungs,
            natRungs: payload.natRungs,
            reachSeq: payload.reachSeq,
            natReachSeq: payload.natReachSeq,
            securedBy: payload.securedBy,
            natSecuredBy: payload.natSecuredBy,
            stateGroupDominance: payload.stateGroupDominance,
            hungColleges: payload.hungColleges,
            electionScheduled: payload.electionScheduled ?? false,
            // Rolled modifiers ride on the synced state so all seats resolve alike.
            modifiers: payload.modifiers,
            activeModifierIds: payload.activeModifierIds,
            rulesVersion: payload.rulesVersion,
            mode: payload.mode,
            matchSeed: payload.matchSeed,
            electionSeed: undefined, // the server draws the call; nobody is sent it
            headlines: payload.headlines,
            extraRounds: payload.extraRounds,
            calledStates: payload.calledStates,
            abilityUsed: payload.abilityUsed,
            evReached: payload.evReached,
            history: payload.history,
            modifierRevealPending: startingOnlineGame
              ? (payload.activeModifierIds?.length ?? 0) > 0
              : s.modifierRevealPending,
            // Phase / UI fields
            phase: payload.phase,
            activePlayerIndex: payload.activePlayerIndex,
            electionResult: payload.electionResult,
            lastIncome: payload.lastIncome,
            lastTurnReport: payload.lastTurnReport,
            lastRoundPurchases: payload.lastRoundPurchases ?? [],
            prevDominance: payload.prevDominance,
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            electionTallyProgress: payload.electionTallyProgress,
            // Rebuild derived state from the new players
            workingCash: buildWorkingCash(payload.players),
            pendingByPlayer: emptyPending(payload.players),
            submitted: emptySubmitted(payload.players),
            // Multiplayer coordination
            submittedPlayers: payload.submittedPlayers ?? [],
            // Preserve this device's session identity — never overwrite from remote
            localPlayerId: s.localPlayerId,
            lobbyId: s.lobbyId,
            hostPlayerId: s.hostPlayerId,
            multiplayerMode: s.multiplayerMode,
            // Pre-ack the handoff so the curtain never shows in online mode
            handoffAckKey: `${payload.turn}:0`,
            turnDeadline: payload.turnDeadlineUtc ?? null,
            // Keep the server-owned per-turn limit in sync (used by the timer UI).
            turnTimeLimit: payload.turnTimeLimitSec ?? s.turnTimeLimit,
          }));
        },

        mergeSubmittedFromRemote(turn, submitted) {
          const s = get();
          // Only mirror submissions for the turn we're actively planning — never
          // touch turn/phase/cash, and ignore stale events from older turns.
          if (s.phase !== 'PLANNING' || s.turn !== turn) return;
          const next = submitted ?? [];
          if (
            next.length === s.submittedPlayers.length &&
            next.every((id) => s.submittedPlayers.includes(id))
          ) {
            return; // no change — avoid a needless re-render
          }
          set({ submittedPlayers: next });
        },

        clearMultiplayerMeta() {
          clearSession();
          set({ multiplayerMode: 'single', localPlayerId: null, lobbyId: null, hostPlayerId: null, submittedPlayers: [] });
        },

        initOnlineGame(players) {
          const fresh = createInitialGameStateFromPlayers(players);
          const gameId = newGameId();
          const tl = get().turnTimeLimit;
          const newDeadline = tl != null ? Date.now() + tl * 1000 : null;
          trackStartedGame(gameId, 'online', fresh.players, tl);
          set({
            ...CLEAR_V2, ...fresh,
            gameId,
            phase: 'PLANNING',
            activePlayerIndex: 0,
            pendingByPlayer: emptyPending(fresh.players),
            workingCash: buildWorkingCash(fresh.players),
            submitted: emptySubmitted(fresh.players),
            electionResult: null,
            lastIncome: Object.fromEntries(fresh.players.map((p) => [p.id, 0])),
            lastTurnReport: null,
            lastRoundPurchases: [],
            prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
            electionTallyProgress: 0,
            resolutionTickerDone: false,
            hasSubmittedLocalTurn: false,
            turnDeadline: newDeadline,
            pausedTurnMs: null,
            handoffAckKey: '1:0',
            versusPending: true,
            isDailyChallenge: false,
            dailyChallengeDate: null,
            isOpeningCampaign: false,
            viewingGame: true,
          });
        },

        // ── Turn-timer actions ────────────────────────────────────────────────
        setTurnTimeLimit(seconds) {
          set({ turnTimeLimit: seconds });
        },

        armTurnDeadline(now = Date.now()) {
          if (!get().viewingGame) return;
          const { phase, turnTimeLimit, turnDeadline, pausedTurnMs } = get();
          if (phase !== 'PLANNING' || turnTimeLimit == null) {
            if (turnDeadline !== null) set({ turnDeadline: null });
            return;
          }
          set({ turnDeadline: now + (pausedTurnMs ?? turnTimeLimit * 1000), pausedTurnMs: null });
        },

        pauseTurnDeadline() {
          if (get().turnDeadline !== null) set({ turnDeadline: null });
        },

        setElectionAlertOpen(open) {
          if (get().electionAlertOpen !== open) set({ electionAlertOpen: open });
        },

        acknowledgeHandoff(now = Date.now()) {
          const { turn, activePlayerIndex, phase, turnTimeLimit, pausedTurnMs } = get();
          set({
            handoffAckKey: `${turn}:${activePlayerIndex}`,
            turnDeadline:
              phase === 'PLANNING' && turnTimeLimit != null ? now + (pausedTurnMs ?? turnTimeLimit * 1000) : null,
            pausedTurnMs: null,
          });
        },
      };
    },
    {
      name: 'election-sim-storage-v5',
      partialize: (state) =>
        Object.fromEntries(
          Object.entries(state).filter(
            ([k]) =>
              k !== 'turnDeadline' &&
              k !== 'handoffAckKey' &&
              k !== 'electionAlertOpen' &&
              k !== 'resolutionTickerDone' &&
              k !== 'hasSubmittedLocalTurn' &&
              k !== 'versusPending' &&
              k !== 'modifierRevealPending' &&
              k !== 'viewingGame' &&
              k !== 'updateRequired' &&
              // Online phase is restored from the server after session validation.
              (k !== 'phase' || state.multiplayerMode === 'single') &&
              k !== 'localPlayerId' &&
              k !== 'lobbyId' &&
              k !== 'hostPlayerId' &&
              k !== 'submittedPlayers',
          ),
        ) as Partial<GameStore>,
      // A save written by a newer build is set aside, not opened under the wrong rules.
      merge: (saved, current) => {
        const save = (saved ?? {}) as Partial<GameStore>;
        if (supportsRules(save.rulesVersion)) return { ...current, ...save };
        try { localStorage.setItem('election-sim-storage-newer', JSON.stringify(save)); } catch { /* full or blocked */ }
        return current;
      },
    },
  ),
);

// ── Selectors ─────────────────────────────────────────────────────────────────

export function useActivePlayer(): PlayerState | null {
  return useGameStore((s) => localPlayer(s));
}

export function usePlayerById(id: string): PlayerState | undefined {
  return useGameStore((s) => s.players.find((p) => p.id === id));
}

export function useStateRungs(stateId: string, playerId: string): number {
  return useGameStore((s) => s.rungs[stateId]?.[playerId] ?? 0);
}

export function useNatRungs(groupId: string, playerId: string): number {
  return useGameStore((s) => s.natRungs[groupId]?.[playerId] ?? 0);
}

export function useActiveNationalCash(): number {
  return useGameStore((s) => {
    const p = localPlayer(s);
    if (!p) return 0;
    return s.workingCash[p.id]?.nationalCash ?? p.nationalCash;
  });
}

export function useActiveGroupWallet(groupId: string): number {
  return useGameStore((s) => {
    const p = localPlayer(s);
    if (!p) return 0;
    return s.workingCash[p.id]?.groupWallets[groupId] ?? p.groupWallets[groupId] ?? 0;
  });
}

export function useActivePending(): PendingPurchase[] {
  return useGameStore((s) => {
    const p = localPlayer(s);
    if (!p) return [];
    return s.pendingByPlayer[p.id] ?? [];
  });
}

export function usePendingRungs(kind: 'state' | 'national', targetId: string): number {
  return useGameStore((s) => {
    const p = localPlayer(s);
    if (!p) return 0;
    return (s.pendingByPlayer[p.id] ?? [])
      .filter((pp) => pp.kind === kind && pp.targetId === targetId)
      .reduce((sum, pp) => sum + pp.rungs, 0);
  });
}

export function useElectoralResult(): ElectoralResult {
  const rungs = useGameStore((s) => s.rungs);
  const securedBy = useGameStore((s) => s.securedBy);
  const players = useGameStore((s) => s.players);
  const modifiers = useGameStore((s) => s.modifiers);
  // The board only changes when one of these does, so read the rest at that moment.
  return useMemo(
    () => tallyElectoralVotes({ ...useGameStore.getState(), rungs, securedBy, players, modifiers }),
    [rungs, securedBy, players, modifiers],
  );
}

export function useSecuredEVs(playerId: string): number {
  return useGameStore((s) =>
    ALL_STATES.reduce(
      (sum, st) => (s.securedBy[st.id] === playerId ? sum + st.electoralVotes : sum),
      0,
    ),
  );
}

export function useDominance(groupId: string): string | null {
  return useGameStore((s) => s.stateGroupDominance[groupId] ?? null);
}

export function useTurnTimeLimit(): number | null {
  return useGameStore((s) => s.turnTimeLimit);
}

export function useTurnDeadline(): number | null {
  return useGameStore((s) => s.turnDeadline);
}

export function useHandoffAckKey(): string | null {
  return useGameStore((s) => s.handoffAckKey);
}

export function usePlayerColors(): Record<string, ResolvedColor> {
  const players = useGameStore((s) => s.players);
  return useMemo(() => assignPlayerColors(players), [players]);
}
