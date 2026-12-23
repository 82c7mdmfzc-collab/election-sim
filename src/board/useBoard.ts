/** Read-only views of the store that every part of the board shares. */
import { useMemo } from 'react';
import { useElectoralResult, useGameStore, usePlayerColors } from '../game/store';
import { STATE_GROUP_MAP, minRungsForDominance } from '../game/config';
import { ALL_STATES } from '../game/statesData';
import { headlineOn, type Headline } from '../game/headlines';
import type { PendingPurchase, PlayerState } from '../game/types';
import type { Tile, Tiles } from './MapView';

const NO_PLAN: PendingPurchase[] = [];

/**
 * Whose campaign this screen shows. While computers take their turns the board
 * stays on the last person who played.
 */
export function useViewer(): PlayerState {
  return useGameStore((s) => {
    if (s.multiplayerMode === 'online' && s.localPlayerId) {
      const me = s.players.find((p) => p.id === s.localPlayerId);
      if (me) return me;
    }
    const active = s.players.filter((p) => !p.eliminated);
    for (let i = Math.min(s.activePlayerIndex, active.length - 1); i >= 0; i--) if (!active[i].isBot) return active[i];
    return active.find((p) => !p.isBot) ?? s.players[0];
  });
}

/** True while this screen's player can still change the plan. */
export function useCanPlan(): boolean {
  return useGameStore((s) => {
    if (s.phase !== 'PLANNING') return false;
    if (s.multiplayerMode === 'online') return !!s.localPlayerId && !s.submittedPlayers.includes(s.localPlayerId) && !s.hasSubmittedLocalTurn;
    return !s.players.filter((p) => !p.eliminated)[s.activePlayerIndex]?.isBot;
  });
}

export function usePlan(playerId: string): PendingPurchase[] {
  return useGameStore((s) => s.pendingByPlayer[playerId] ?? NO_PLAN);
}

export function useFunds(player: PlayerState): { cash: number; reserves: Record<string, number>; total: number } {
  const wc = useGameStore((s) => s.workingCash[player.id]);
  const cash = wc?.nationalCash ?? player.nationalCash;
  const reserves = wc?.groupWallets ?? player.groupWallets;
  return { cash, reserves, total: cash + Object.values(reserves).reduce((a, b) => a + b, 0) };
}

export function useHeadlines(): { now: Headline | null; next: Headline | null } {
  const turn = useGameStore((s) => s.turn);
  return useMemo(() => {
    const s = useGameStore.getState();
    return { now: headlineOn(s, turn), next: headlineOn(s, turn + 1) };
  }, [turn]);
}

/** Map tiles for the live board. `highlight` lights a set of states and dims the rest. */
export function useTiles(plan: PendingPurchase[], highlight: ReadonlySet<string> | null, news?: Headline | null): Tiles {
  const rungs = useGameStore((s) => s.rungs);
  const securedBy = useGameStore((s) => s.securedBy);
  const players = useGameStore((s) => s.players);
  const colors = usePlayerColors();
  const { stateLeaders } = useElectoralResult();
  return useMemo(() => {
    const planned: Record<string, number> = {};
    for (const p of plan) if (p.kind === 'state') planned[p.targetId] = (planned[p.targetId] ?? 0) + p.rungs;
    const out: Tiles = {};
    for (const s of ALL_STATES) {
      const row = rungs[s.id] ?? {};
      const lead = securedBy[s.id] ?? stateLeaders[s.id];
      const mine = lead ? row[lead] ?? 0 : 0;
      const tile: Tile = { level: 0, plan: planned[s.id], dim: highlight ? !highlight.has(s.id) : undefined };
      const ranked = players.filter((p) => !p.eliminated && p.id !== lead && (row[p.id] ?? 0) > 0).sort((a, b) => row[b.id] - row[a.id]);
      if (news?.kind === 'debate' && news.targetId === s.id) tile.news = true;
      if (lead) {
        tile.owner = colors[lead]?.id;
        tile.level = securedBy[s.id] ? 3 : mine >= minRungsForDominance(s.id, s.electoralVotes) ? 2 : 1;
        const near = ranked[0];
        if (near && row[near.id] >= mine - 1) tile.rival = colors[near.id]?.id;
      } else if (ranked.length > 1) {
        tile.owner = colors[ranked[0].id]?.id; tile.level = 1; tile.rival = colors[ranked[1].id]?.id;
      }
      out[s.id] = tile;
    }
    return out;
  }, [rungs, securedBy, players, colors, stateLeaders, plan, highlight, news]);
}

export const coalitionStates = (id: string | null) => (id ? new Set(STATE_GROUP_MAP[id]?.members ?? []) : null);
