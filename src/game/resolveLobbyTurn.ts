/**
 * resolveLobbyTurn — environment-agnostic, server-authoritative turn resolution.
 *
 * This is the single source of truth for resolving an online multiplayer turn.
 * It consumes the lobby's hidden `pendingSubmissions` and produces the next
 * RESOLUTION-phase `LobbyGameState`. It is pure (no Supabase / DOM / React deps)
 * so it can run BOTH in the app's test suite and inside the `resolve-turn`
 * Supabase Edge Function (which vendors a Deno-valid copy of src/game via
 * `npm run build:edge`).
 *
 * Running this on the server — instead of in the "host" browser — is what stops
 * a malicious host from doctoring a resolved state for their own lobby.
 */

import { resolveTurn } from './engine';
import { sanitizePendingSubmissions } from './lobbySecurity';
import { electionPreview, planBot } from './campaign';
import { rulesFor } from './rules';
import type { LobbyGameState, RoundPurchase } from './types';

export interface ResolveOutcome {
  resolved: LobbyGameState;
}

/**
 * Resolve one online turn.
 *
 * @param remote  the lobby's current LobbyGameState (phase must be PLANNING).
 * @param force   when true, resolve even if not every active player submitted
 *                (the caller is responsible for only forcing after the turn
 *                deadline has genuinely passed).
 * @param secret  what only the server knows: the submitted plans, kept out of the row
 *                everyone can read, and a salt so computer seats cannot be predicted.
 * @returns the resolved RESOLUTION-phase state, or `null` if the turn should
 *          not be resolved yet (not all active players have submitted, no force).
 */
export function resolveLobbyTurn(
  remote: LobbyGameState,
  force = false,
  secret: { plans?: LobbyGameState['pendingSubmissions']; salt?: string } = {},
): ResolveOutcome | null {
  const active = remote.players.filter((p) => !p.eliminated);
  const activeHumans = active.filter((p) => !p.isBot);
  const allIn = activeHumans.every((p) => remote.submittedPlayers.includes(p.id));
  if (!force && !allIn) return null;

  const pendingSubmissions = sanitizePendingSubmissions(secret.plans ? { ...remote, pendingSubmissions: { ...remote.pendingSubmissions, ...secret.plans } } : remote);
  for (const bot of active.filter((p) => p.isBot)) {
    pendingSubmissions[bot.id] = planBot(remote, bot, secret.salt);
  }

  // Flat purchase log (drives the RESOLUTION ticker overlay on every client).
  const lastRoundPurchases: RoundPurchase[] = active.flatMap((p) =>
    (pendingSubmissions[p.id] ?? []).map((pp) => ({
      playerId: p.id,
      candidateId: p.candidateId,
      kind: pp.kind,
      targetId: pp.targetId,
      rungsBought: pp.rungs,
      cost: pp.cost,
    })),
  );

  const { state: newState, report } = resolveTurn(remote, pendingSubmissions);

  // Rules 3: the final campaigning round is followed by the count, never a recap.
  const night = remote.electionScheduled && rulesFor(remote).version === 3;
  const resolved: LobbyGameState = {
    ...newState,
    phase: night ? 'ELECTION' : 'RESOLUTION',
    ...(night ? { electionScheduled: false } : {}),
    activePlayerIndex: 0,
    electionResult: night ? electionPreview(newState) : null,
    lastIncome: report.incomeByPlayer,
    lastTurnReport: report,
    lastRoundPurchases,
    prevDominance: remote.stateGroupDominance,
    electionTallyProgress: 0,
    hostPlayerId: remote.hostPlayerId,
    submittedPlayers: [],
    pendingSubmissions: {},
    turnTimeLimitSec: remote.turnTimeLimitSec,
  };

  return { resolved };
}
