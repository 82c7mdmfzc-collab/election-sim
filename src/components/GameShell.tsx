/** Map-led game stage with one shared command HUD and contextual drawers. */

import { useState } from 'react';
import { Board } from '../board/Board';
import '../board/board.css';
import { HandoffCurtain } from './HandoffCurtain';
import { WaitingOnPlayers } from './WaitingOnPlayers';
import { ConfirmDialog } from './ConfirmDialog';
import { useGameStore } from '../game/store';
import { useTurnTimer } from '../game/useTurnTimer';
import { useBotDriver } from '../hooks/useBotDriver';
import { useConnectionStatus } from '../utils/connectionStatus';


// Slim banner over the board while the Realtime channel is re-establishing, so
// a connection blip reads as "reconnecting" instead of a silently frozen turn.
function ConnectionBanner() {
  const state = useConnectionStatus((s) => s.state);
  if (state !== 'reconnecting') return null;
  return (
    <div className="conn-banner" role="status" aria-live="polite">
      <span className="conn-banner__dot" aria-hidden />
      Reconnecting to game…
    </div>
  );
}

export function GameShell({ onHome, onNewGame }: { onHome: () => void; onNewGame: () => void }) {
  const abortGame = useGameStore((s) => s.abortGame);
  const multiplayerMode = useGameStore((s) => s.multiplayerMode);
  const timer = useTurnTimer();
  useBotDriver();
  const [confirmExit, setConfirmExit] = useState<'abandon' | 'new' | null>(null);

  return (
    <div className="shell" data-sfx="none">
      {multiplayerMode === 'online' && <ConnectionBanner />}

      <Board timer={timer} menu={{ onHome, onAbandon: () => setConfirmExit('abandon'), onNewGame: () => setConfirmExit('new') }} />

      <WaitingOnPlayers />
      <HandoffCurtain />
      {confirmExit && (
        <ConfirmDialog
          message={multiplayerMode === 'online'
            ? 'Leave this online game? You will forfeit the match.'
            : confirmExit === 'new' ? 'Start a new campaign? This one ends here and cannot be resumed.' : 'Concede? This campaign ends here. To finish it later, choose Save and leave instead.'}
          confirmLabel={confirmExit === 'new' ? 'Start new' : 'Concede'}
          cancelLabel="Keep playing"
          onCancel={() => setConfirmExit(null)}
          onConfirm={() => {
            abortGame();
            if (confirmExit === 'new') onNewGame();
            else onHome();
          }}
        />
      )}
    </div>
  );
}
