/**
 * useMultiplayerSync — Supabase Realtime subscription for online multiplayer.
 *
 * Subscribes to postgres_changes UPDATE events on the lobbies row for the
 * current lobbyId. On each event:
 *
 *   Host: if remote.phase is still PLANNING and all human players have submitted,
 *         calls resolveHostTurn (guarded by a ref to prevent double-resolution).
 *
 *   All:  for any non-PLANNING phase update, or when a new turn number arrives,
 *         calls syncFromPayload to mirror the host's state locally.
 *
 * Mounted exactly once via <MultiplayerSync /> in App while an
 * online match is open, election night and results included. Unmounts cleanly by removing the channel.
 */

import { useEffect, useRef } from 'react';
import { supabase } from '../utils/supabaseClient';
import { advanceHostPhase, resolveHostTurn } from '../utils/multiplayerActions';
import { setConnectionState } from '../utils/connectionStatus';
import { notifyOnce } from '../utils/toast';
import { useGameStore } from '../game/store';
import type { LobbyGameState } from '../game/types';

/** How long other seats wait for the host's device before stepping in. */
const HOST_GRACE_MS = 8_000;
const RECAP_GRACE_MS = 30_000;

/** Phases of one round, in the order they happen. */
const ORDER = ['MENU', 'SETUP', 'PLANNING', 'RESOLUTION', 'ELECTION', 'ELECTION_TALLY', 'GAME_OVER'];

/** Mounted at the app root so election night and the results keep listening too. */
export function MultiplayerSync() { useMultiplayerSync(); return null; }

export function useMultiplayerSync() {
  const lobbyId     = useGameStore((s) => s.lobbyId);
  const localId     = useGameStore((s) => s.localPlayerId);
  const hostId      = useGameStore((s) => s.hostPlayerId);
  const currentTurn = useGameStore((s) => s.turn);
  const phase       = useGameStore((s) => s.phase);
  const turnDeadline = useGameStore((s) => s.turnDeadline);
  const multiplayerMode = useGameStore((s) => s.multiplayerMode);
  const syncFromPayload = useGameStore((s) => s.syncFromPayload);

  // Tracks which turn the host has already resolved to prevent double-firing
  // if Realtime delivers the same all-submitted event twice (e.g. on reconnect).
  const resolvedForRef = useRef<string | null>(null);
  const forceKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!lobbyId) return;

    // A dropped Realtime channel used to be logged and then left dead, so a guest
    // could sit forever on "Waiting for others…" after a blip. We now auto-reconnect
    // with backoff until the effect unmounts.
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retry = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const apply = (remote: LobbyGameState) => {
      const local = useGameStore.getState();
      const isHost = localId === hostId;

      // ── Host path: detect all-submitted → resolve ──────────────────────
      if (isHost && remote.phase === 'PLANNING') {
        const active = remote.players.filter((p) => !p.eliminated && !p.isBot);
        const allIn  = active.every((p) => remote.submittedPlayers.includes(p.id));
        const key    = `${remote.turn}:resolved`;

        if (allIn && resolvedForRef.current !== key) {
          resolvedForRef.current = key;
          void resolveHostTurn(lobbyId, (resolved) => syncFromPayload(resolved)).then((ok) => {
            if (ok || cancelled) return;
            resolvedForRef.current = null;
            window.setTimeout(() => void catchUp(), 3000);
          });
        } else {
          // Not everyone is in yet — mirror who's ready so the host's waiting
          // list shows each guest flip to "Ready ✓" as their submission lands.
          useGameStore.getState().mergeSubmittedFromRemote(remote.turn, remote.submittedPlayers);
        }
        return;
      }

      // The host's device normally asks for the resolve. If it has gone quiet, any
      // seat may ask: the server checks everyone is in and only resolves once.
      if (remote.phase === 'PLANNING' && remote.players.every((p) => p.eliminated || p.isBot || remote.submittedPlayers.includes(p.id))) {
        window.setTimeout(() => {
          const s = useGameStore.getState();
          if (!cancelled && s.phase === 'PLANNING' && s.turn === remote.turn) void resolveHostTurn(lobbyId, syncFromPayload);
        }, HOST_GRACE_MS);
      }

      // Same turn, same or earlier phase: already seen (a late or repeated copy).
      if (remote.turn === local.turn && ORDER.indexOf(remote.phase) <= ORDER.indexOf(local.phase) && remote.phase !== 'PLANNING') return;

      // ── All clients: apply phase transitions and new turns ─────────────
      // Ignore stale PLANNING events from an already-seen turn, but still
      // mirror the live "who's submitted" list so opponents flip from
      // "Thinking…" to "Ready ✓" as their submissions land this turn.
      if (remote.phase === 'PLANNING' && remote.turn <= local.turn) {
        useGameStore.getState().mergeSubmittedFromRemote(remote.turn, remote.submittedPlayers);
        return;
      }

      syncFromPayload(remote);
    };

    /** Anything sent while the channel was down is gone, so read the row itself. */
    const catchUp = async () => {
      const { data } = await supabase.from('lobbies').select('game_state').eq('id', lobbyId).maybeSingle();
      const remote = data?.game_state as LobbyGameState | undefined;
      if (!cancelled && remote?.phase) apply(remote);
    };

    const connect = () => {
      if (cancelled) return;
      channel = supabase
        .channel(`lobby:${lobbyId}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'lobbies',
            filter: `id=eq.${lobbyId}`,
          },
          (payload) => {
            const remote = (payload.new as { game_state?: LobbyGameState }).game_state;
            if (remote) apply(remote);
          },
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            // Surface the recovery only after an actual drop (retry > 0), not
            // on the initial subscribe.
            if (retry > 0) notifyOnce('info', 'Back online — game synced.');
            retry = 0;
            setConnectionState('connected');
            void catchUp();
            return;
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (cancelled) return;
            console.error(`[multiplayer] Realtime ${status} for lobby ${lobbyId} — reconnecting`);
            setConnectionState('reconnecting');
            if (channel) { supabase.removeChannel(channel); channel = null; }
            if (reconnectTimer) clearTimeout(reconnectTimer);
            const delay = Math.min(800 * 2 ** retry, 8000);
            retry += 1;
            reconnectTimer = setTimeout(connect, delay);
          }
        });
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (channel) supabase.removeChannel(channel);
      setConnectionState('connected'); // never leave a stale banner behind
    };
  // resolvedForRef is stable; omit to avoid unnecessary re-subscriptions.
  }, [lobbyId, localId, hostId, syncFromPayload]);

  // If the host's device disappears after a round, keep the match moving.
  useEffect(() => {
    if (multiplayerMode !== 'online' || !lobbyId || localId === hostId || phase !== 'RESOLUTION') return;
    const t = window.setTimeout(() => void advanceHostPhase(lobbyId, 'confirmResolution', syncFromPayload), RECAP_GRACE_MS);
    return () => clearTimeout(t);
  }, [phase, currentTurn, multiplayerMode, localId, hostId, lobbyId, syncFromPayload]);

  // Force-resolve after turnDeadline + 5s grace (other seats wait longer) if phase is still PLANNING.
  // Handles the case where one or more players disconnect before submitting.
  useEffect(() => {
    if (multiplayerMode !== 'online') return;
    if (!turnDeadline || !lobbyId) return;
    if (phase !== 'PLANNING') return;

    const delay = turnDeadline + (localId === hostId ? 5_000 : 5_000 + HOST_GRACE_MS) - Date.now();
    if (delay <= 0) return;

    const t = window.setTimeout(() => {
      const key = `${currentTurn}:force`;
      if (forceKeyRef.current === key) return;
      forceKeyRef.current = key;
      void resolveHostTurn(lobbyId, syncFromPayload, true);
    }, delay);
    return () => clearTimeout(t);
  }, [turnDeadline, phase, currentTurn, multiplayerMode, localId, hostId, lobbyId, syncFromPayload]);
}
