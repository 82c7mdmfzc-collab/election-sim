/** The front door: one poster, one button. Sign-in is offered, never required. */
import { useState } from 'react';
import { Poster } from '../ui/Art';
import { SignInButtons } from './SignInButtons';
import { Modal } from './ui/Modal';

export function Landing({ onContinueAsGuest, primaryLabel }: { onContinueAsGuest: () => void; primaryLabel: string }) {
  const [signingIn, setSigningIn] = useState(false);
  return (
    <div className="hm hm--front">
      <Poster candidateId="lincoln" ribbon="Elector" className="hm-poster" eager />
      <section className="hm-play">
        <h1>Fifty states.<br />One number: 270.</h1>
        <button type="button" className="hm-main landing__guest" onClick={onContinueAsGuest}><strong>{primaryLabel}</strong></button>
        <button type="button" className="hm-second title-scene__signin" onClick={() => setSigningIn(true)}><strong>Sign in</strong><span>Keep progress and play online</span></button>
      </section>
      <p className="hm-legal">Satire. Not affiliated with any person or party shown.</p>
      {signingIn && (
        <Modal onClose={() => setSigningIn(false)} label="Sign in" panelClassName="title-account">
          <div className="title-account__head"><h2>Sign in</h2><button type="button" onClick={() => setSigningIn(false)} aria-label="Close sign in">×</button></div>
          <p>Keep your roster, progress and online campaigns on every device.</p>
          <SignInButtons />
        </Modal>
      )}
    </div>
  );
}
