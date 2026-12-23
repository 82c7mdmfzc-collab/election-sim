import { beforeEach, describe, expect, it } from 'vitest';
import { CANDIDATE_MAP } from '../game/candidates';
import { createInitialGameState } from '../game/statesData';
import { getCareer, recordCampaign, saveSetup, topRival } from './career';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

let n = 0;
const finished = (winner: string | null, over: Record<string, unknown> = {}, difficulty = 'hard', rivals = ['trump']) => {
  const s = createInitialGameState(['harris', ...rivals].map((i) => CANDIDATE_MAP[i]));
  return {
    ...s, turn: 8, mode: 'quick' as const, gameId: `game-${n++}`, multiplayerMode: 'single' as const, localPlayerId: null, isDailyChallenge: false,
    players: s.players.map((p, i) => (i ? { ...p, isBot: true, botDifficulty: difficulty as 'hard' } : p)),
    electionResult: { winner, evByPlayer: { harris: winner === 'harris' ? 300 : 238, trump: winner === 'harris' ? 238 : 300 }, stateLeaders: {}, hung: false },
    ...over,
  } as unknown as Parameters<typeof recordCampaign>[0];
};

describe('career', () => {
  beforeEach(() => store.clear());

  it('awards a medal once, for the candidate and difficulty actually beaten', () => {
    expect(recordCampaign(finished('harris'), 1).medals).toEqual(['hard']);
    expect(recordCampaign(finished('harris'), 2).medals).toEqual([]);
    expect(getCareer().medals).toEqual({ harris: ['hard'] });
  });
  it('gives no medal for a defeat or for a rival who quit', () => {
    expect(recordCampaign(finished('trump'), 1).medals).toEqual([]);
    const f = finished('harris'); f.electionResult = { ...f.electionResult!, forfeitVictors: ['harris'] };
    expect(recordCampaign(f, 2).medals).toEqual([]);
    expect(getCareer()).toMatchObject({ played: 2, won: 1, medals: {} });
  });
  it('counts one campaign once, however often the results page opens', () => {
    const f = finished('harris');
    recordCampaign(f, 1); recordCampaign(f, 2);
    expect(getCareer().played).toBe(1); expect(getCareer().versus).toEqual({ trump: { w: 1, l: 0 } });
  });
  it('keeps pass and play out of the record', () => {
    const f = finished('harris'); f.players = f.players.map((p) => ({ ...p, isBot: false }));
    recordCampaign(f, 1);
    expect(getCareer().played).toBe(0);
  });
  it('scores an online match for the seat on this device', () => {
    const f = finished('trump', { multiplayerMode: 'online', localPlayerId: 'trump' }); f.players = f.players.map((p) => ({ ...p, isBot: false }));
    recordCampaign(f, 1);
    expect(getCareer().games[0]).toMatchObject({ kind: 'online', candidateId: 'trump', won: true, difficulty: null });
  });
  it('survives damaged storage and older saves', () => {
    store.set('elector-career-v1', '{not json'); expect(getCareer().played).toBe(0);
    store.set('elector-career-v1', JSON.stringify({ played: 3 })); expect(getCareer()).toMatchObject({ played: 3, medals: {}, setup: { mode: 'quick' } });
  });
  it('remembers the last setup without touching the record', () => {
    recordCampaign(finished('harris'), 1); saveSetup({ candidateId: 'trump', opponents: 3, difficulty: 'impossible', mode: 'standard', timer: 60 });
    expect(getCareer()).toMatchObject({ played: 1, setup: { candidateId: 'trump', opponents: 3 } });
    expect(topRival(getCareer())).toBeNull();
  });
});
