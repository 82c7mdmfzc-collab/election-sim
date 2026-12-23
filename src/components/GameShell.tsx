/** Map-led game stage with one shared command HUD and contextual drawers. */

import { useState } from 'react';
import { Board } from '../board/Board';
import '../ui/theme.css';
import '../board/board.css';
import { HandoffCurtain } from './HandoffCurtain';
import { RoundResolution } from './RoundResolution';
import { ElectionApproachBanner } from './ElectionApproachBanner';
import { SecuredToast } from './SecuredToast';
import { WaitingOnPlayers } from './WaitingOnPlayers';
import { OpeningCampaignMissions } from './OpeningCampaignMissions';
import { OnboardingDriver } from './onboarding/OnboardingDriver';
import { ConfirmDialog } from './ConfirmDialog';
import { isGuidedOnboardingDone } from '../utils/localPrefs';
import { isNativeRuntime } from '../utils/platform';
import { useGameStore } from '../game/store';
import { useTurnTimer } from '../game/useTurnTimer';
import { useMultiplayerSync } from '../hooks/useMultiplayerSync';
import { useBotDriver } from '../hooks/useBotDriver';
import { useConnectionStatus } from '../utils/connectionStatus';

// Null-render wrapper so useMultiplayerSync respects rules-of-hooks
// (hooks cannot be called conditionally, so we conditionally render this component).
function MultiplayerSyncEffect() {
  useMultiplayerSync();
  return null;
}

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
  const isOpeningCampaign = useGameStore((s) => s.isOpeningCampaign);
  // The interactive guided first game replaces the old tips overlay; it runs on
  // native during the Opening Campaign until the player completes or skips it.
  const showGuide = isOpeningCampaign && isNativeRuntime() && !isGuidedOnboardingDone();
  const timer = useTurnTimer();
  useBotDriver();
  const [confirmExit, setConfirmExit] = useState<'abandon' | 'new' | null>(null);

  return (
    <div className="shell" data-sfx="none">
      {multiplayerMode === 'online' && <MultiplayerSyncEffect />}
      {multiplayerMode === 'online' && <ConnectionBanner />}

      <Board timer={timer} menu={{ onHome, onAbandon: () => setConfirmExit('abandon'), onNewGame: () => setConfirmExit('new') }} />

      <WaitingOnPlayers />
      <RoundResolution />
      <ElectionApproachBanner />
      <SecuredToast />
      <HandoffCurtain />
      <OpeningCampaignMissions />
      {showGuide && <OnboardingDriver />}
      {confirmExit && (
        <ConfirmDialog
          message={multiplayerMode === 'online'
            ? 'Leave this online game? You will forfeit the match.'
            : 'Abandon this campaign? Your saved game will be lost. Choose Home to save it for later.'}
          confirmLabel={confirmExit === 'new' ? 'Start new game' : 'Abandon campaign'}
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
