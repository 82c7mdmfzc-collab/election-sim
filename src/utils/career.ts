/**
 * career.ts: this device's campaign record. Medals, history, rivalries, personal
 * bests and candidate challenges. It never affects gameplay and holds no currency.
 */
import { CHALLENGES } from '../game/challenges';
import type { BotDifficulty, ElectoralResult, GameState } from '../game/types';
import type { CampaignMode } from '../game/rules';

const KEY = 'elector-career-v1';
const KEEP = 40;
export const MEDALS: readonly BotDifficulty[] = ['easy', 'medium', 'hard', 'impossible'];

export interface CampaignRecord {
  id: string; at: number; candidateId: string; won: boolean; ev: number; margin: number; rounds: number;
  kind: CampaignMode | 'daily' | 'online'; rivals: string[]; difficulty: BotDifficulty | null;
}
export interface Setup { candidateId: string; opponents: number; difficulty: BotDifficulty; mode: CampaignMode; timer: number | null }
export interface CareerData {
  games: CampaignRecord[];
  medals: Record<string, BotDifficulty[]>;
  challenges: string[];
  versus: Record<string, { w: number; l: number }>;
  best: { ev: number; fastest: number | null; closest: number | null };
  played: number; won: number;
  setup: Setup;
}
const EMPTY: CareerData = {
  games: [], medals: {}, challenges: [], versus: {}, best: { ev: 0, fastest: null, closest: null }, played: 0, won: 0,
  setup: { candidateId: 'harris', opponents: 1, difficulty: 'easy', mode: 'quick', timer: null },
};

export function getCareer(): CareerData {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<CareerData> | null;
    return saved ? { ...EMPTY, ...saved, best: { ...EMPTY.best, ...saved.best }, setup: { ...EMPTY.setup, ...saved.setup } } : EMPTY;
  } catch { return EMPTY; }
}
function save(next: CareerData) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: nothing to keep */ }
}
export const saveSetup = (setup: Setup) => save({ ...getCareer(), setup });

export interface CareerNews { medals: BotDifficulty[]; challenge: string | null; records: string[] }
const news = new Map<string, CareerNews>();
const NONE: CareerNews = { medals: [], challenge: null, records: [] };

type Finished = GameState & { electionResult: ElectoralResult | null; gameId: string | null; multiplayerMode: 'single' | 'online'; localPlayerId: string | null; isDailyChallenge: boolean };

/** Record a finished campaign once. Pass and play is not anyone's record, so it is skipped. */
export function recordCampaign(s: Finished, now: number): CareerNews {
  const id = s.gameId;
  const r = s.electionResult;
  if (!id || !r) return NONE;
  const known = news.get(id);
  if (known) return known;
  const c = getCareer();
  const online = s.multiplayerMode === 'online';
  const me = online ? s.localPlayerId : s.players[0]?.id;
  const mine = s.players.find((p) => p.id === me);
  if (!mine || !me || c.games.some((g) => g.id === id) || (!online && s.players.filter((p) => !p.isBot).length > 1)) return NONE;

  const rivals = s.players.filter((p) => p.id !== me);
  const won = r.winner === me || (r.forfeitVictors?.includes(me) ?? false);
  const ev = r.evByPlayer[me] ?? 0;
  const margin = ev - Math.max(0, ...rivals.map((p) => r.evByPlayer[p.id] ?? 0));
  const levels = rivals.flatMap((p) => (p.isBot && p.botDifficulty ? [p.botDifficulty] : []));
  const record: CampaignRecord = {
    id, at: now, candidateId: mine.candidateId, won, ev, margin, rounds: s.turn, kind: online ? 'online' : s.isDailyChallenge ? 'daily' : s.mode ?? 'standard',
    rivals: rivals.map((p) => p.candidateId), difficulty: [...MEDALS].reverse().find((d) => levels.includes(d)) ?? null,
  };
  const out: CareerNews = { medals: [], challenge: null, records: [] };
  const counted = won && !r.forfeitVictors?.length;
  const medals = { ...c.medals };
  if (counted) {
    const had = medals[mine.candidateId] ?? [];
    out.medals = MEDALS.filter((d) => levels.includes(d) && !had.includes(d));
    if (out.medals.length) medals[mine.candidateId] = [...had, ...out.medals];
  }
  const challenge = CHALLENGES[mine.candidateId];
  if (counted && challenge && !c.challenges.includes(mine.candidateId) && challenge.met(s, r, me)) out.challenge = mine.candidateId;
  const best = { ...c.best };
  if (counted && ev > best.ev) { if (best.ev) out.records.push(`Biggest win: ${ev} votes`); best.ev = ev; }
  if (counted && margin > 0 && (best.closest == null || margin < best.closest)) { if (best.closest != null) out.records.push(`Closest win: by ${margin}`); best.closest = margin; }
  if (counted && (best.fastest == null || s.turn < best.fastest)) best.fastest = s.turn;
  const versus = { ...c.versus };
  for (const p of rivals) { const v = versus[p.candidateId] ?? { w: 0, l: 0 }; versus[p.candidateId] = won ? { ...v, w: v.w + 1 } : { ...v, l: v.l + (r.winner === p.id ? 1 : 0) }; }
  save({ ...c, games: [record, ...c.games].slice(0, KEEP), medals, versus, best, played: c.played + 1, won: c.won + (won ? 1 : 0), challenges: out.challenge ? [...c.challenges, out.challenge] : c.challenges });
  news.set(id, out);
  return out;
}

/** The rival met most often, with the record against them. */
export function topRival(c: CareerData): { id: string; w: number; l: number } | null {
  const [top] = Object.entries(c.versus).sort((a, b) => b[1].w + b[1].l - a[1].w - a[1].l);
  return top && top[1].w + top[1].l > 1 ? { id: top[0], ...top[1] } : null;
}
