import { useEffect } from 'react';
import { supabase } from '../utils/supabaseClient';
import { loadSession, clearSession } from '../utils/sessionStore';
import { useGameStore } from '../game/store';
import type { LobbyGameState } from '../game/types';

/**
 * Mount-once hook that restores an interrupted online session after a page refresh.
 * Only fires when multiplayerMode is 'online' but localPlayerId is null — the exact
 * condition after a refresh wipes session identity from the excluded Zustand fields.
 */
export function useSessionRestore(): void {
  const setMultiplayerMeta = useGameStore((s) => s.setMultiplayerMeta);
  const syncFromPayload = useGameStore((s) => s.syncFromPayload);
  const clearMultiplayerMeta = useGameStore((s) => s.clearMultiplayerMeta);

  useEffect(() => {
    const snap = useGameStore.getState();
    if (snap.multiplayerMode !== 'online' || snap.localPlayerId !== null) return;

    const session = loadSession();
    if (!session) {
      clearMultiplayerMeta();
      return;
    }

    let cancelled = false;

    // Restore with one retry, so a transient network error doesn't silently
    // discard an in-progress game on refresh.
    async function restore(attempt = 0): Promise<void> {
      const { data, error } = await supabase
        .from('lobbies')
        .select('game_state, status')
        .eq('id', session!.lobbyId)
        .single();

      if (cancelled) return;

      // Network/transient error: retry once before giving up.
      if (error && attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        if (!cancelled) await restore(1);
        return;
      }

      if (error || !data || data.status !== 'in_progress') {
        clearSession();
        clearMultiplayerMeta();
        return;
      }
      const gs = data.game_state as LobbyGameState;
      if (!gs.players.find((p) => p.id === session!.localPlayerId)) {
        clearSession();
        clearMultiplayerMeta();
        return;
      }
      // Repair the participant binding in case it was lost (best-effort). With a
      // durable account this is a no-op; it only helps if the row went missing.
      await supabase.rpc('ensure_participant', {
        p_lobby_id: session!.lobbyId,
        p_player_id: session!.localPlayerId,
      });
      if (cancelled) return;
      setMultiplayerMeta({
        lobbyId: session!.lobbyId,
        localPlayerId: session!.localPlayerId,
        hostPlayerId: gs.hostPlayerId,
      });
      syncFromPayload(gs);
      // Others may be waiting on a clock, so go straight back to the table.
      useGameStore.setState({ viewingGame: true });
    }

    restore().catch((e) => {
      console.error('[multiplayer] session restore failed:', e);
      clearSession();
      clearMultiplayerMeta();
    });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
