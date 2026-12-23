/**
 * HowToPlayPanel — a self-contained rules reference rendered from HOW_TO_PLAY.
 *
 * Shared by the in-game "?" help overlay (HelpButton) and the tutorial's recap
 * step, so the rules read identically everywhere and only need editing in one
 * place (src/game/tips.ts).
 */

import { HOW_TO_PLAY, HOW_TO_PLAY_V2 } from '../game/tips';
import { useGameStore } from '../game/store';

interface HowToPlayPanelProps {
  /** Optional dismiss handler — when present, renders a Close button. */
  onClose?: () => void;
  /** Heading text. Defaults to "How to play". */
  title?: string;
}

export function HowToPlayPanel({ onClose, title = 'How to play' }: HowToPlayPanelProps) {
  // A match in progress explains the rules it was started with.
  const older = useGameStore((s) => s.phase !== 'SETUP' && s.phase !== 'MENU' && s.players.length > 0 && (s.rulesVersion ?? 1) < 3);
  return (
    <div className="howto">
      <div className="howto__head">
        <h2 className="howto__title">{title}</h2>
        {onClose && (
          <button type="button" className="howto__close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        )}
      </div>
      <div className="howto__sections">
        {(older ? HOW_TO_PLAY_V2 : HOW_TO_PLAY).map((s) => (
          <section key={s.title} className="howto__section">
            <h3 className="howto__section-title">{s.title}</h3>
            <p className="howto__section-body">{s.body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
