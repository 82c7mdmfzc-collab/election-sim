import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CANDIDATE_MAP } from './candidates';
import { NATIONAL_GROUPS, STATE_GROUPS } from './config';
import { canResumeCampaign, hasUnfinishedCampaign } from './savedCampaign';
import { useGameStore } from './store';
import { getDailyChallengeLocal } from '../utils/localPrefs';

vi.mock('../utils/audioManager', () => ({
  AudioManager: { play: vi.fn(), stop: vi.fn() },
}));
vi.mock('../utils/analytics', () => ({
  track: vi.fn(), markGameStarted: vi.fn(), clearGameTiming: vi.fn(), gameDurationSeconds: () => 0,
}));
vi.mock('../hooks/useProfile', () => ({
  useProfile: { getState: () => ({ profile: { candidateMastery: {} }, applyGameResult: vi.fn() }) },
}));
vi.mock('../utils/sessionStore', () => ({ clearSession: vi.fn(), saveSession: vi.fn() }));
vi.mock('../utils/supabaseClient', () => ({ rpcForfeitAndFinish: vi.fn() }));
vi.mock('./profile', () => ({ recordDailyResultRemote: vi.fn() }));
vi.mock('../utils/multiplayerActions', () => ({
  advanceHostPhase: vi.fn(), pushMySubmission: vi.fn(), resolveHostTurn: vi.fn(),
}));

const saved = vi.hoisted(() => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', { localStorage: storage });
  return data;
});

beforeEach(() => {
  saved.clear();
  useGameStore.setState(useGameStore.getInitialState(), true);
  useGameStore.getState().startGame([CANDIDATE_MAP.tooley, CANDIDATE_MAP.trump], 60, undefined, { modifierIds: [] });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('campaign saves', () => {
  it.each(['PLANNING', 'RESOLUTION', 'ELECTION', 'ELECTION_TALLY', 'GAME_OVER'] as const)(
    'restores %s and queued moves without reopening the board',
    async (phase) => {
      const store = useGameStore.getState();
      expect(store.allocate('state', 'CA', 1).ok).toBe(true);
      useGameStore.setState({ phase, turn: 7 });
      const before = useGameStore.getState();
      const serialized = saved.get('election-sim-storage-v5')!;
      useGameStore.setState(useGameStore.getInitialState(), true);
      saved.set('election-sim-storage-v5', serialized);
      await useGameStore.persist.rehydrate();
      const after = useGameStore.getState();
      expect(after.phase).toBe(phase);
      expect(after.gameId).toBe(before.gameId);
      expect(after.turn).toBe(7);
      expect(after.pendingByPlayer).toEqual(before.pendingByPlayer);
      expect(after.workingCash).toEqual(before.workingCash);
      expect(after.viewingGame).toBe(false);
      expect(after.turnDeadline).toBeNull();
      expect(canResumeCampaign(after.phase)).toBe(true);
      expect(hasUnfinishedCampaign(after.phase)).toBe(phase !== 'GAME_OVER');
      after.resumeGame();
      expect(useGameStore.getState().viewingGame).toBe(true);
    },
  );

  it('pauses a local timer at Home and retains the remaining time across reload', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(100_000);
    useGameStore.getState().armTurnDeadline();
    vi.spyOn(Date, 'now').mockReturnValue(120_000);
    useGameStore.getState().minimizeGame();
    expect(useGameStore.getState().pausedTurnMs).toBe(40_000);
    useGameStore.getState().armTurnDeadline();
    expect(useGameStore.getState().turnDeadline).toBeNull();
    const serialized = saved.get('election-sim-storage-v5')!;
    useGameStore.setState(useGameStore.getInitialState(), true);
    saved.set('election-sim-storage-v5', serialized);
    await useGameStore.persist.rehydrate();
    vi.spyOn(Date, 'now').mockReturnValue(900_000);
    useGameStore.getState().resumeGame();
    useGameStore.getState().armTurnDeadline();
    expect(useGameStore.getState().turnDeadline).toBe(940_000);
    expect(useGameStore.getState().pausedTurnMs).toBeNull();
  });

  it('honours Unlimited after a timed game and clears old multiplayer state', () => {
    useGameStore.setState({ multiplayerMode: 'online', localPlayerId: 'old-seat', pausedTurnMs: 15_000 });
    useGameStore.getState().startOpeningCampaign();
    const state = useGameStore.getState();
    expect(state.turnTimeLimit).toBeNull();
    expect(state.multiplayerMode).toBe('single');
    expect(state.localPlayerId).toBeNull();
    expect(state.pausedTurnMs).toBeNull();
  });

  it('does not minimize an online match or offer an empty save', () => {
    useGameStore.setState({ multiplayerMode: 'online' });
    useGameStore.getState().minimizeGame();
    expect(useGameStore.getState().viewingGame).toBe(true);
    expect(canResumeCampaign('MENU')).toBe(false);
    expect(canResumeCampaign('SETUP')).toBe(false);
    const persisted = JSON.parse(saved.get('election-sim-storage-v5')!).state;
    expect(persisted.phase).toBeUndefined();
    expect(persisted.localPlayerId).toBeUndefined();
  });

  it('keeps a resumed Daily Race attached to its original date', async () => {
    useGameStore.getState().startDailyChallenge(CANDIDATE_MAP.tooley, '2026-10-19');
    useGameStore.getState().minimizeGame();
    const serialized = saved.get('election-sim-storage-v5')!;
    useGameStore.setState(useGameStore.getInitialState(), true);
    saved.set('election-sim-storage-v5', serialized);
    await useGameStore.persist.rehydrate();
    expect(useGameStore.getState().dailyChallengeDate).toBe('2026-10-19');
    useGameStore.getState().abortGame();
    expect(getDailyChallengeLocal().lastPlayedDate).toBe('2026-10-19');
    expect(useGameStore.getState().dailyChallengeDate).toBeNull();
  });
});

describe('plan refunds', () => {
  it('restores national and coalition funds without changing another player’s plan', () => {
    const initial = useGameStore.getState();
    const player = initial.players[0];
    const coalition = STATE_GROUPS.find((group) => group.members.includes('CA'))!;
    const wallets = { ...player.groupWallets, [coalition.id]: 100 };
    const players = initial.players.map((p) => p.id === player.id ? { ...p, groupWallets: wallets } : p);
    useGameStore.setState({
      players,
      workingCash: { ...initial.workingCash, [player.id]: { nationalCash: player.nationalCash, groupWallets: wallets } },
    });
    expect(initial.allocate('state', 'CA', 1).ok).toBe(true);
    expect(initial.allocate('national', NATIONAL_GROUPS[0].id, 1).ok).toBe(true);
    const purchases = useGameStore.getState().pendingByPlayer[player.id];
    expect(purchases.flatMap((p) => p.walletDraw).some((draw) => draw.wallet === coalition.id)).toBe(true);
    expect(purchases.flatMap((p) => p.walletDraw).some((draw) => draw.wallet === 'NATIONAL')).toBe(true);
    initial.submitTurn();
    expect(initial.allocate('state', 'TX', 1).ok).toBe(true);
    const opponentPlan = useGameStore.getState().pendingByPlayer[players[1].id];
    useGameStore.setState({ activePlayerIndex: 0 });
    initial.clearPlan();
    expect(useGameStore.getState().pendingByPlayer[player.id]).toEqual([]);
    expect(useGameStore.getState().pendingByPlayer[players[1].id]).toEqual(opponentPlan);
    expect(useGameStore.getState().workingCash[player.id]).toEqual({
      nationalCash: player.nationalCash, groupWallets: wallets,
    });
    initial.clearPlan();
    expect(useGameStore.getState().workingCash[player.id].nationalCash).toBe(player.nationalCash);
  });

  it('locks every plan-editing action after an online submission', () => {
    const store = useGameStore.getState();
    const id = store.players[0].id;
    store.allocate('state', 'CA', 1);
    useGameStore.setState({ multiplayerMode: 'online', localPlayerId: id, submittedPlayers: [id] });
    const before = useGameStore.getState();
    store.cancelAllocation('state', 'CA');
    store.retractLastAllocation('state', 'CA');
    store.clearPlan();
    expect(store.allocate('state', 'TX', 1).ok).toBe(false);
    expect(useGameStore.getState().pendingByPlayer).toEqual(before.pendingByPlayer);
    expect(useGameStore.getState().workingCash).toEqual(before.workingCash);
  });

  it('cannot clear a plan during resolution', () => {
    useGameStore.getState().allocate('state', 'CA', 1);
    useGameStore.setState({ phase: 'RESOLUTION' });
    const before = useGameStore.getState();
    before.clearPlan();
    expect(useGameStore.getState().pendingByPlayer).toEqual(before.pendingByPlayer);
  });
});
