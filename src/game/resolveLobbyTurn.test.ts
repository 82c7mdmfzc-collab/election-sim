import { describe, it, expect } from 'vitest';
import { resolveLobbyTurn } from './resolveLobbyTurn';
import { buildLobbyGameStateFromWaiting, buildPendingSubmission } from './lobbySecurity';
import { ALL_STATES } from './statesData';
import { NATIONAL_GROUPS, STATE_GROUPS } from './config';
import type { LobbyGameState, PendingPurchase, PlayerState, WaitingLobbyState } from './types';

function makePlayer(id: string, overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id,
    candidateId: id,
    name: id,
    affinities: {},
    payoutModifiers: {},
    nationalCash: 1000,
    groupWallets: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, 0])),
    eliminated: false,
    ...overrides,
  };
}

function makeLobbyState(overrides: Partial<LobbyGameState> = {}): LobbyGameState {
  const players = [makePlayer('p1'), makePlayer('p2')];
  const stateIds = ALL_STATES.map((s) => s.id);
  const natIds = NATIONAL_GROUPS.map((g) => g.id);
  return {
    turn: 1,
    seqCounter: 0,
    players,
    rungs: Object.fromEntries(stateIds.map((id) => [id, { p1: 0, p2: 0 }])),
    natRungs: Object.fromEntries(natIds.map((id) => [id, { p1: 0, p2: 0 }])),
    reachSeq: Object.fromEntries(stateIds.map((id) => [id, { p1: 0, p2: 0 }])),
    natReachSeq: Object.fromEntries(natIds.map((id) => [id, { p1: 0, p2: 0 }])),
    securedBy: Object.fromEntries(stateIds.map((id) => [id, null])),
    natSecuredBy: Object.fromEntries(natIds.map((id) => [id, null])),
    stateGroupDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
    hungColleges: 0,
    electionScheduled: false,
    phase: 'PLANNING',
    activePlayerIndex: 0,
    electionResult: null,
    lastIncome: { p1: 0, p2: 0 },
    lastTurnReport: null,
    prevDominance: Object.fromEntries(STATE_GROUPS.map((g) => [g.id, null])),
    electionTallyProgress: 0,
    hostPlayerId: 'p1',
    submittedPlayers: ['p1', 'p2'],
    pendingSubmissions: {
      p1: [{ kind: 'state', targetId: 'CA', rungs: 1, cost: 10, walletDraw: [{ wallet: 'NATIONAL', amount: 10 }] }],
      p2: [],
    },
    ...overrides,
  };
}

describe('resolveLobbyTurn', () => {
  it('resolves when all active players have submitted and consumes pending', () => {
    const outcome = resolveLobbyTurn(makeLobbyState());
    expect(outcome).not.toBeNull();
    const r = outcome!.resolved;
    expect(r.phase).toBe('RESOLUTION');
    expect(r.submittedPlayers).toEqual([]);
    expect(r.pendingSubmissions).toEqual({});
    // p1's purchased rung was applied
    expect(r.rungs['CA'].p1).toBe(1);
    // ticker log reflects the purchase, host is preserved
    expect(r.lastRoundPurchases).toEqual([
      expect.objectContaining({ playerId: 'p1', targetId: 'CA', rungsBought: 1, cost: 150 }),
    ]);
    expect(r.hostPlayerId).toBe('p1');
  });

  it('returns null when not all players submitted and force is false', () => {
    expect(resolveLobbyTurn(makeLobbyState({ submittedPlayers: ['p1'] }))).toBeNull();
  });

  it('resolves a partial turn when force is true', () => {
    const outcome = resolveLobbyTurn(makeLobbyState({ submittedPlayers: ['p1'] }), true);
    expect(outcome).not.toBeNull();
    expect(outcome!.resolved.phase).toBe('RESOLUTION');
  });

  it('ignores eliminated players when checking submissions', () => {
    const state = makeLobbyState({
      players: [makePlayer('p1'), makePlayer('p2', { eliminated: true })],
      submittedPlayers: ['p1'],
    });
    // p2 is eliminated, so p1 alone counts as "all submitted"
    expect(resolveLobbyTurn(state)).not.toBeNull();
  });

  it('auto-submits server-side bot turns in online games', () => {
    const state = makeLobbyState({
      players: [makePlayer('p1'), makePlayer('p2', { isBot: true, botDifficulty: 'hard' })],
      submittedPlayers: ['p1'],
      pendingSubmissions: { p1: [], p2: [] },
    });
    const outcome = resolveLobbyTurn(state);
    expect(outcome).not.toBeNull();
    expect((outcome!.resolved.lastRoundPurchases ?? []).some((p) => p.playerId === 'p2')).toBe(true);
  });

  it('builds waiting-room bots with independent difficulties', () => {
    const built = buildLobbyGameStateFromWaiting({
      playerCount: 3,
      hostPlayerId: 'host-seat',
      players: [
        { id: 'host-seat', candidateId: 'trump', name: 'Host', isHost: true },
        { id: 'bot-easy', candidateId: 'harris', name: 'AI_1', isHost: false, isBot: true, botDifficulty: 'easy' },
        { id: 'bot-impossible', candidateId: 'lincoln', name: 'AI_2', isHost: false, isBot: true, botDifficulty: 'impossible' },
      ],
    });
    expect(built).not.toBeNull();
    expect(built!.players.find((p) => p.id === 'bot-easy')?.botDifficulty).toBe('easy');
    expect(built!.players.find((p) => p.id === 'bot-impossible')?.botDifficulty).toBe('impossible');
  });

  it('recomputes forged pending purchases before resolution', () => {
    const state = makeLobbyState({
      pendingSubmissions: {
        p1: [{
          kind: 'state',
          targetId: 'CA',
          rungs: 1,
          cost: -9999,
          walletDraw: [{ wallet: 'NATIONAL', amount: -9999 }],
        }],
        p2: [],
      },
    });

    const outcome = resolveLobbyTurn(state);
    expect(outcome).not.toBeNull();
    const p1 = outcome!.resolved.players.find((p) => p.id === 'p1')!;
    expect(p1.nationalCash).toBeLessThan(1000 + 250);
    expect(outcome!.resolved.lastRoundPurchases?.[0]).toEqual(
      expect.objectContaining({ cost: 150, rungsBought: 1 }),
    );
  });

  it('rejects impossible server-built submissions', () => {
    const result = buildPendingSubmission(makeLobbyState(), 'p1', [
      { kind: 'state', targetId: 'CA', rungs: 99 },
    ]);
    expect(result.error).toBeTruthy();
    expect(result.pending).toEqual([]);
  });
});

describe('what only the server knows', () => {
  const waiting = (): WaitingLobbyState => ({ playerCount: 3, hostPlayerId: 'a', rulesVersion: 3, mode: 'standard', players: [
    { id: 'a', candidateId: 'harris', name: 'a', isHost: true }, { id: 'b', candidateId: 'trump', name: 'b', isHost: false },
    { id: 'c', candidateId: 'lincoln', name: 'c', isHost: false, isBot: true, botDifficulty: 'hard' },
  ] });
  const lobby = () => ({ ...buildLobbyGameStateFromWaiting(waiting(), 0, null, 7)!, submittedPlayers: ['a', 'b'] });
  const plan = [{ kind: 'state', targetId: 'OH', rungs: 1, cost: 0, walletDraw: [] }] as unknown as PendingPurchase[];

  it('resolves plans kept outside the shared row, and re-prices them', () => {
    const { resolved } = resolveLobbyTurn(lobby(), false, { plans: { a: plan } })!;
    expect(resolved.rungs.OH.a).toBe(1);
    expect(resolved.lastRoundPurchases!.find((p) => p.playerId === 'a')!.cost).toBeGreaterThan(0);
  });

  it('still resolves rooms whose plans are in the row', () => {
    expect(resolveLobbyTurn({ ...lobby(), pendingSubmissions: { a: plan } })!.resolved.rungs.OH.a).toBe(1);
  });

  it('keeps a computer seat from being predicted out of the public match', () => {
    const bot = (salt?: string) => JSON.stringify(resolveLobbyTurn(lobby(), false, { salt })!.resolved.lastRoundPurchases);
    expect(bot('x')).toBe(bot('x'));
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(bot)).size).toBeGreaterThan(1);
  });
});
