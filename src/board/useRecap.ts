/** Steps through what just happened, one beat at a time, and paints it on the map. */
import { useEffect, useMemo, useState } from 'react';
import { STATE_GROUP_MAP } from '../game/config';
import { roundBeats, type Beat } from '../game/story';
import { useGameStore, usePlayerColors } from '../game/store';
import type { PlayerState } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { motionReduced } from '../utils/appearance';
import { haptic } from '../utils/haptics';
import { inkOf } from '../ui/ink';
import { SHAPES } from './mapData';
import type { Tile, Tiles } from './MapView';

interface Stamp { id: string; ink: string; x: number; y: number }
const BEAT_MS = 1050;
const FX: Record<Beat['kind'], Tile['fx'] | undefined> = { ability: 'call', clash: 'clash', blocked: 'clash', flip: 'flip', secure: 'secure', coalition: undefined, headline: 'call' };
const SOUND: Record<Beat['kind'], string> = { ability: 'dominate', clash: 'clash', blocked: 'clash', flip: 'buy', secure: 'confirm', coalition: 'income', headline: 'income' };

/** Drives the recap. The caller draws `tiles` on the map and `panel` in the rail. */
export function useRecap(me: PlayerState, live: Tiles): { tiles: Tiles; at: number; beats: Beat[]; done: boolean; skip: () => void; stamp: Stamp | null } {
  const report = useGameStore((s) => s.lastTurnReport);
  const colors = usePlayerColors();
  const players = useGameStore((s) => s.players);
  const beats = useMemo(() => (report ? roundBeats(report, me.id) : []), [report, me.id]);
  const [at, setAt] = useState(() => (motionReduced() ? beats.length : 0));
  const done = at >= beats.length;

  useEffect(() => {
    if (done) { AudioManager.play('round_end'); return; }
    const b = beats[at];
    AudioManager.play(SOUND[b.kind]);
    if (b.kind === 'clash' && b.playerIds.includes(me.id)) haptic('error');
    const t = window.setTimeout(() => setAt((n) => n + 1), BEAT_MS);
    return () => window.clearTimeout(t);
  }, [at, done, beats, me.id]);

  const tiles = useMemo(() => {
    const out: Tiles = { ...live };
    // States that have not been announced yet still show who held them before.
    beats.forEach((b, i) => {
      if (b.kind !== 'flip' || i <= at) return;
      for (const s of b.states) { const from = b.from[s]; out[s] = from ? { owner: colors[from]?.id, level: 1 } : { level: 0 }; }
    });
    const now = beats[at];
    if (now && 'states' in now) for (const s of now.states) out[s] = { ...out[s], fx: FX[now.kind], beat: at };
    if (now?.kind === 'coalition') for (const g of now.groups) for (const s of STATE_GROUP_MAP[g]?.members ?? []) out[s] = { ...out[s], lit: true };
    return out;
  }, [live, beats, at, colors]);
  // A signature ability is struck onto the state it was used in, or the middle of the map.
  const now = beats[at];
  const user = now?.kind === 'ability' ? players.find((p) => p.id === now.playerId) : undefined;
  const spot = now?.kind === 'ability' && now.states[0] ? SHAPES[now.states[0]] : null;
  const stamp = user ? { id: user.candidateId, ink: inkOf(colors[user.id]?.id ?? 'blue'), x: spot?.x ?? 450, y: spot?.y ?? 270 } : null;
  return { tiles, at, beats, stamp, done, skip: () => setAt(beats.length) };
}
