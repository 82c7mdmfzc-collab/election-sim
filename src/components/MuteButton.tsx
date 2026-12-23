/**
 * Volume controls:
 *   SfxVolumeBar   — slider + icon for sound effects volume
 *   MusicVolumeBar — slider + icon for music volume
 */

import { useState } from 'react';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import {
  isSfxMuted, setSfxMuted, getSfxVolume, setSfxVolumeLevel,
  isMusicMuted, setMusicMuted, getMusicVolume, setMusicVolumeLevel,
} from '../utils/localPrefs';
import { VolumeOnIcon, VolumeOffIcon } from './icons';

export function SfxVolumeBar() {
  const [volume, setVolumeState] = useState<number>(() => getSfxVolume());
  const [muted, setMutedState] = useState<boolean>(() => isSfxMuted());

  function onSlider(e: React.ChangeEvent<HTMLInputElement>) {
    const v = Number(e.target.value);
    haptic('selection'); // iOS-style tick per 5% step while dragging
    setVolumeState(v);
    setSfxVolumeLevel(v);
    AudioManager.setSfxVolume(v / 100);
    if (v > 0 && muted) {
      setMutedState(false);
      setSfxMuted(false);
      AudioManager.setSfxMuted(false);
    }
  }

  function toggleMute() {
    const next = !muted;
    setMutedState(next);
    setSfxMuted(next);
    AudioManager.setSfxMuted(next);
    if (!next) AudioManager.play('click');
  }

  const effectiveVolume = muted ? 0 : volume;

  return (
    <div className="vol-bar">
      <button
        type="button"
        className="vol-bar__icon"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
        aria-pressed={muted}
      >
        {effectiveVolume === 0 ? <VolumeOffIcon size={18} /> : <VolumeOnIcon size={18} />}
      </button>
      <span className="vol-bar__label">Effects</span>
      <input
        type="range"
        className="vol-bar__slider"
        min="0"
        max="100"
        step="5"
        value={volume}
        onChange={onSlider}
        aria-label="Sound effects volume"
        style={{ '--vol-pct': `${volume}%` } as React.CSSProperties}
      />
    </div>
  );
}

export function MusicVolumeBar() {
  const [volume, setVolumeState] = useState<number>(() => getMusicVolume());
  const [muted, setMutedState] = useState<boolean>(() => isMusicMuted());

  function onSlider(e: React.ChangeEvent<HTMLInputElement>) {
    const v = Number(e.target.value);
    haptic('selection'); // iOS-style tick per 5% step while dragging
    setVolumeState(v);
    setMusicVolumeLevel(v);
    AudioManager.setMusicVolume(v / 100);
    if (v > 0 && muted) {
      setMutedState(false);
      setMusicMuted(false);
      AudioManager.setMusicMuted(false);
    }
  }

  function toggleMute() {
    const next = !muted;
    setMutedState(next);
    setMusicMuted(next);
    AudioManager.setMusicMuted(next);
  }

  const effectiveVolume = muted ? 0 : volume;

  return (
    <div className="vol-bar">
      <button
        type="button"
        className="vol-bar__icon"
        onClick={toggleMute}
        aria-label={muted ? 'Unmute music' : 'Mute music'}
        aria-pressed={muted}
      >
        {effectiveVolume === 0 ? <VolumeOffIcon size={18} /> : <VolumeOnIcon size={18} />}
      </button>
      <span className="vol-bar__label">Music</span>
      <input
        type="range"
        className="vol-bar__slider"
        min="0"
        max="100"
        step="5"
        value={volume}
        onChange={onSlider}
        aria-label="Music volume"
        style={{ '--vol-pct': `${volume}%` } as React.CSSProperties}
      />
    </div>
  );
}

