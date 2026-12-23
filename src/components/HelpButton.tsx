/**
 * HelpButton — a persistent "?" affordance that opens the rules reference from the
 * match menu.
 */

import { useState } from 'react';
import { Modal } from './ui/Modal';
import { AudioManager } from '../utils/audioManager';
import { HowToPlayPanel } from './HowToPlayPanel';

export function HelpButton() {
  const [open, setOpen] = useState(false);

  function show() { AudioManager.play('click'); setOpen(true); }
  function hide() { AudioManager.play('quit'); setOpen(false); }

  return (
    <>
      <button type="button" className="menu-btn" onClick={show}>How to play</button>
      {open && <Modal label="How to play" onClose={hide} panelClassName="help-overlay__panel">
            <HowToPlayPanel onClose={hide} /></Modal>}
    </>
  );
}
