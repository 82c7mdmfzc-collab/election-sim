import { describe, expect, it } from 'vitest';
import { buildLobbyGameStateFromWaiting } from './lobbySecurity';
import { QUICK_INCOME, ROUND_INCOME } from './candidateRules';
import { CANDIDATE_MAP } from './candidates';
import { rulesFor } from './rules';

const waiting = (extra: object = {}) => ({
  phase: 'WAITING', hostPlayerId: 'a',
  players: [
    { id: 'a', name: 'Ann', candidateId: 'harris', isHost: true, isReady: true },
    { id: 'b', name: 'Bo', candidateId: 'trump', isHost: false, isReady: true },
  ],
  ...extra,
}) as unknown as Parameters<typeof buildLobbyGameStateFromWaiting>[0];

describe('starting an online match from its lobby', () => {
  it('keeps a lobby with no stamp on the original rules', () => {
    const g = buildLobbyGameStateFromWaiting(waiting(), 1, null, 7)!;
    expect(g.rulesVersion ?? 1).toBe(1);
    expect(rulesFor(g).version).toBe(1);
    expect(g.players[0].baseIncome).toBe(CANDIDATE_MAP.harris.baseIncome ?? g.players[0].baseIncome);
    expect(g.players[0].baseIncome).not.toBe(ROUND_INCOME.harris);
  });
  it('starts a stamped lobby on Rules 2.0 with its length, seed and incomes', () => {
    const full = buildLobbyGameStateFromWaiting(waiting({ rulesVersion: 2 }), 1, null, 7)!;
    expect([full.rulesVersion, full.mode, full.matchSeed]).toEqual([2, 'standard', 7]);
    expect(full.players[0].baseIncome).toBe(ROUND_INCOME.harris);
    const quick = buildLobbyGameStateFromWaiting(waiting({ rulesVersion: 2, mode: 'quick' }), 1, null, 7)!;
    expect(quick.mode).toBe('quick');
    expect(rulesFor(quick).electionRound).toBe(8);
    expect(quick.players[0].baseIncome).toBe(QUICK_INCOME.harris);
  });
  it('treats an unknown length as standard and ignores a length without the stamp', () => {
    expect(buildLobbyGameStateFromWaiting(waiting({ rulesVersion: 2, mode: 'blitz' }), 1, null, 1)!.mode).toBe('standard');
    const old = buildLobbyGameStateFromWaiting(waiting({ mode: 'quick' }), 1, null, 1)!;
    expect(rulesFor(old).version).toBe(1);
  });
  it('accepts the 90 second timer and refuses one the server does not offer', () => {
    expect(buildLobbyGameStateFromWaiting(waiting(), 1, 90, 1)!.turnTimeLimitSec).toBe(90);
    expect(buildLobbyGameStateFromWaiting(waiting(), 1, 5, 1)!.turnTimeLimitSec ?? null).toBeNull();
  });
  it('refuses duplicate candidates, unknown candidates and a missing host', () => {
    const w = waiting({ rulesVersion: 2 }) as unknown as { players: { candidateId: string }[] };
    w.players[1].candidateId = 'harris';
    expect(buildLobbyGameStateFromWaiting(w as never, 1, null, 1)).toBeNull();
    w.players[1].candidateId = 'nobody';
    expect(buildLobbyGameStateFromWaiting(w as never, 1, null, 1)).toBeNull();
    expect(buildLobbyGameStateFromWaiting(waiting({ hostPlayerId: 'zz' }), 1, null, 1)).toBeNull();
  });
});
