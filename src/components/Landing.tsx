import { useState } from 'react';
import { BrandMark } from './BrandMark';
import { SignInButtons } from './SignInButtons';
import { HomeAudioControls } from './MuteButton';
import { CampaignScene } from './CampaignScene';
import { Modal } from './ui/Modal';

interface LandingProps {
  onContinueAsGuest: () => void;
  primaryLabel?: string;
}

export function Landing({ onContinueAsGuest, primaryLabel = 'Start Solo' }: LandingProps) {
  const [signingIn, setSigningIn] = useState(false);
  return (
    <div className="landing war-room">
      <HomeAudioControls />
      <div className="title-scene">
        <div className="title-scene__copy">
          <span className="game-eyebrow">THE RACE FOR THE WHITE HOUSE</span>
          <BrandMark />
          <h1>Your campaign.<br /><em>Your path to 270.</em></h1>
          <p>Build your coalition. Outplay your rivals.<br />Win the Electoral College.</p>
          <button type="button" className="landing__guest btn-cta" onClick={onContinueAsGuest}>
            {primaryLabel} <span aria-hidden="true">→</span>
          </button>
          <button type="button" className="title-scene__signin" onClick={() => setSigningIn(true)}>
            Sign in to your campaign
          </button>
        </div>
        <CampaignScene />
      </div>
      <p className="title-scene__legal">A satirical strategy game. Not affiliated with any person or party depicted.</p>
      {signingIn && (
        <Modal onClose={() => setSigningIn(false)} label="Sign in" panelClassName="title-account">
          <div className="title-account__head"><h2>Welcome back</h2><button type="button" onClick={() => setSigningIn(false)} aria-label="Close sign in">×</button></div>
          <p>Sync your roster, progress, and online campaigns.</p>
          <SignInButtons />
        </Modal>
      )}
    </div>
  );
}
