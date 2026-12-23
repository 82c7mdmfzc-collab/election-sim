import { buildPlan } from './plan';
import { CANDIDATE_MAP } from './candidates';
import { candidateForRules } from './candidateRules';
import { stampRules, supportsRules } from './rules';
import { createInitialGameStateFromPlayers, playerFromCandidate } from './statesData';
import { STATE_GROUPS } from './config';
import type { LobbyGameState, PendingPurchase, PlayerState, PurchaseIntent, WaitingLobbyState } from './types';

const MAX_INTENTS_PER_TURN = 100;
const ALLOWED_TURN_LIMITS = new Set([30, 60, 90, 120]);
const ALLOWED_BOT_DIFFICULTIES = new Set(['easy', 'medium', 'hard', 'impossible']);

function isPlanKind(v: unknown): v is PurchaseIntent['kind'] {
  return v === 'state' || v === 'national' || v === 'ability';
}

/** Actions carry no influence; purchases carry 1 to 16. */
function validRungs(kind: PurchaseIntent['kind'], rungs: unknown): boolean {
  if (kind === 'ability') return rungs === 0;
  return Number.isInteger(rungs) && (rungs as number) >= 1 && (rungs as number) <= 16;
}

export function normalizePurchaseIntents(raw: unknown): PurchaseIntent[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_INTENTS_PER_TURN) return null;
  const intents: PurchaseIntent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const rec = item as Record<string, unknown>;
    if (!isPlanKind(rec.kind)) return null;
    if (typeof rec.targetId !== 'string' || rec.targetId.length > 64 || (rec.targetId.length < 1 && rec.kind !== 'ability')) {
      return null;
    }
    if (!validRungs(rec.kind, rec.rungs)) {
      return null;
    }
    intents.push({ kind: rec.kind, targetId: rec.targetId, rungs: rec.rungs as number });
  }
  return intents;
}

export function buildPendingSubmission(
  state: LobbyGameState,
  playerId: string,
  intents: readonly PurchaseIntent[],
): { pending: PendingPurchase[]; error?: string } {
  if (state.phase !== 'PLANNING') return { pending: [], error: 'not planning' };
  if (intents.length > MAX_INTENTS_PER_TURN) return { pending: [], error: 'too many purchases' };
  for (const intent of intents) {
    if (!isPlanKind(intent.kind)) return { pending: [], error: 'invalid purchase kind' };
    if (!validRungs(intent.kind, intent.rungs)) return { pending: [], error: 'invalid rung count' };
  }
  const { pending, error } = buildPlan(state, playerId, intents, true);
  return error ? { pending: [], error } : { pending };
}

export function sanitizePendingSubmissions(
  state: LobbyGameState,
): Record<string, PendingPurchase[]> {
  const sanitized: Record<string, PendingPurchase[]> = {};
  for (const player of state.players.filter((p) => !p.eliminated)) {
    const raw = state.pendingSubmissions[player.id] ?? [];
    const intents = normalizePurchaseIntents(raw.map((p) => ({
      kind: p?.kind,
      targetId: p?.targetId,
      rungs: p?.rungs,
    })));
    if (!intents) {
      sanitized[player.id] = [];
      continue;
    }
    sanitized[player.id] = buildPendingSubmission(state, player.id, intents).pending;
  }
  return sanitized;
}

export function normalizeTurnTimeLimit(raw: unknown): number | null {
  if (raw == null) return null;
  if (!Number.isInteger(raw) || !ALLOWED_TURN_LIMITS.has(raw as number)) return null;
  return raw as number;
}

export function buildLobbyGameStateFromWaiting(
  waiting: WaitingLobbyState,
  nowMs = Date.now(),
  turnTimeLimitSec: number | null = null,
  matchSeed = 0,
): LobbyGameState | null {
  // Rules this server does not know are refused, never downgraded.
  if (!supportsRules(waiting.rulesVersion)) return null;
  const version = waiting.rulesVersion ?? 1;
  if (!Array.isArray(waiting.players) || waiting.players.length < 2 || waiting.players.length > 4) {
    return null;
  }
  if (!waiting.players.some((p) => p.id === waiting.hostPlayerId && p.isHost)) return null;

  const seenCandidates = new Set<string>();
  const players: PlayerState[] = [];
  for (const wp of waiting.players) {
    const candidate = CANDIDATE_MAP[wp.candidateId];
    if (!candidate || seenCandidates.has(wp.candidateId)) return null;
    if (typeof wp.id !== 'string' || typeof wp.name !== 'string') return null;
    seenCandidates.add(wp.candidateId);
    const base = playerFromCandidate(candidateForRules(candidate, version, waiting.mode), { id: wp.id, name: wp.name });
    if (wp.isBot) {
      if (!wp.botDifficulty || !ALLOWED_BOT_DIFFICULTIES.has(wp.botDifficulty)) return null;
      players.push({ ...base, isBot: true, botDifficulty: wp.botDifficulty });
    } else {
      players.push(base);
    }
  }

  const core = createInitialGameStateFromPlayers(players);
  if (version > 1) stampRules(core, waiting.mode === 'quick' ? 'quick' : 'standard', matchSeed, version === 3 ? 3 : 2);
  const limit = normalizeTurnTimeLimit(turnTimeLimitSec);
  return {
    ...core,
    phase: 'PLANNING',
    activePlayerIndex: 0,
    electionResult: null,
    lastIncome: Object.fromEntries(players.map((p) => [p.id, 0])),
    lastTurnReport: null,
    lastRoundPurchases: [],
    prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
    electionTallyProgress: 0,
    hostPlayerId: waiting.hostPlayerId,
    submittedPlayers: [],
    pendingSubmissions: {},
    turnDeadlineUtc: limit != null ? nowMs + limit * 1000 : null,
    turnTimeLimitSec: limit,
  };
}
