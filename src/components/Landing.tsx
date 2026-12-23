/** The front door: the first match-up, one button. Sign-in is offered, never required. */
import { useState } from 'react';
import { MapView, type Tiles } from '../board/MapView';
import { bustOf } from '../ui/cast';
import { inkVars } from '../ui/ink';
import { Wordmark } from '../ui/Wordmark';
import { SignInButtons } from './SignInButtons';
import { Modal } from './ui/Modal';

/** An early board, so the first thing anyone sees is the game itself. */
const SCENE: Tiles = Object.fromEntries([
  ...['WA', 'OR', 'NY', 'VT', 'MA', 'IL', 'MD', 'DC'].map((s) => [s, { owner: 'blue', level: 2 }]), ...['CA', 'VA', 'CO'].map((s) => [s, { owner: 'blue', level: 1 }]),
  ...['TX', 'OK', 'IN', 'KY', 'WV', 'ID', 'LA'].map((s) => [s, { owner: 'red', level: 2 }]), ...['OH', 'FL', 'MO'].map((s) => [s, { owner: 'red', level: 1 }]),
]) as Tiles;

export function Landing({ onContinueAsGuest, primaryLabel }: { onContinueAsGuest: () => void; primaryLabel: string }) {
  const [signingIn, setSigningIn] = useState(false);
  return (
    <div className="hm hm--front">
      <section className="hm-desk">
        <Wordmark size={30} />
        <h1>Build a coalition. Hold the map. Get to 270.</h1>
        <button type="button" className="hm-main landing__guest" onClick={onContinueAsGuest}><strong>{primaryLabel}</strong></button>
        <button type="button" className="hm-second title-scene__signin" onClick={() => setSigningIn(true)}><strong>Sign in</strong><span>Keep progress and play online</span></button>
        <p className="hm-legal">Satire. Not affiliated with any person or party shown.</p>
      </section>
      <section className="hm-scene" aria-hidden>
        <div className="hm-map"><MapView tiles={SCENE} /></div>
        <div className="hm-duel"><i style={inkVars('blue')}><img src={bustOf('harris')} alt="" /></i><i style={inkVars('red')}><img src={bustOf('trump')} alt="" /></i></div>
      </section>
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
