import { useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { hasUnfinishedCampaign } from '../game/savedCampaign';
import { useGameStore } from '../game/store';

/** Keep the existing save until the player actually confirms a replacement. */
export function useCampaignStart() {
  const [pending, setPending] = useState<{ start: () => void; round: number } | null>(null);

  function requestStart(start: () => void) {
    const game = useGameStore.getState();
    if (hasUnfinishedCampaign(game.phase)) {
      setPending({ start, round: game.turn });
    } else {
      start();
    }
  }

  const confirmation = pending && (
    <ConfirmDialog
      message={`Replace your saved campaign from round ${pending.round}? Your current campaign will be abandoned.`}
      confirmLabel="Replace campaign"
      cancelLabel="Keep saved game"
      onCancel={() => setPending(null)}
      onConfirm={() => {
        useGameStore.getState().abortGame();
        setPending(null);
        pending.start();
      }}
    />
  );

  return { requestStart, confirmation };
}
