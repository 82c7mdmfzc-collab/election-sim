import { useEffect, useState } from 'react';
import { Poster } from '../ui/Art';

/**
 * Full-screen "rotate your device" gate. Elector is landscape-only.
 *
 * We block ONLY touch / coarse-pointer devices held in portrait — desktop and
 * laptop users (fine pointer) are never gated, even in a narrow window. On
 * installed/fullscreen PWAs that support it we also best-effort lock the native
 * orientation; everywhere else this overlay is the enforcement.
 */
function isBlockedPortrait(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const portrait = window.matchMedia('(orientation: portrait)').matches;
  return coarse && portrait;
}

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
};

export function OrientationGate() {
  const [blocked, setBlocked] = useState(isBlockedPortrait);

  useEffect(() => {
    const update = () => setBlocked(isBlockedPortrait());
    const mq = window.matchMedia('(orientation: portrait)');
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);

    // Best-effort native lock (no-ops / rejects where unsupported — that's fine).
    const orientation = screen.orientation as LockableOrientation | undefined;
    orientation?.lock?.('landscape').catch(() => {});

    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  if (!blocked) return null;

  return (
    <div className="orient-gate" role="dialog" aria-modal="true" aria-label="Rotate your device">
      <div className="orient-gate__inner">
        <Poster candidateId="tooley" ribbon="Elector" eager />
        <h2 className="orient-gate__title">Turn your phone sideways</h2>
        <p className="orient-gate__text">
          The whole country fits better that way.
        </p>
      </div>
    </div>
  );
}
