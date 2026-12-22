import { useState } from 'react';
import { useActivePending, useActivePlayer, useGameStore } from '../game/store';
import { AudioManager } from '../utils/audioManager';
import { ConfirmDialog } from './ConfirmDialog';

export function ClearPlanButton() {
  const pending = useActivePending();
  const player = useActivePlayer();
  const context = useGameStore((s) => `${s.gameId}:${s.turn}:${s.activePlayerIndex}:${s.phase}`);
  const submitted = useGameStore((s) => s.multiplayerMode === 'online'
    && !!s.localPlayerId && s.submittedPlayers.includes(s.localPlayerId));
  const clearPlan = useGameStore((s) => s.clearPlan);
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!pending.length || !player || submitted) return null;
  const total = pending.reduce((sum, purchase) => sum + purchase.cost, 0);

  return (
    <>
      <button
        type="button"
        className="clear-plan"
        onClick={() => { AudioManager.play('click'); setConfirming(context); }}
      >
        Clear plan
      </button>
      {confirming === context && (
        <ConfirmDialog
          message={`Clear all queued moves and return $${total.toFixed(0)}k to your campaign wallets?`}
          confirmLabel="Clear plan"
          cancelLabel="Keep moves"
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const current = useGameStore.getState();
            if (`${current.gameId}:${current.turn}:${current.activePlayerIndex}:${current.phase}` === confirming) clearPlan();
            setConfirming(null);
          }}
        />
      )}
    </>
  );
}
