import type { ReactNode } from 'react';
import { ChevronLeftIcon } from '../components/icons';
import { AudioManager } from '../utils/audioManager';

export function Screen({ title, onBack, right, children, className = '' }: { title: ReactNode; onBack: () => void; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`sc ${className}`}>
      <header className="sc-top">
        <button type="button" className="sc-back" onClick={() => { AudioManager.play('quit'); onBack(); }} aria-label="Back"><ChevronLeftIcon size={24} /></button>
        <h1>{title}</h1>
        <div className="sc-right">{right}</div>
      </header>
      {children}
    </div>
  );
}

export function Pick<T extends string | number | null>({ label, value, options, onPick }: { label: string; value: T; options: readonly { value: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className={`pick${options.reduce((n, o) => n + o.label.length, 0) > 16 ? ' pick--wide' : ''}`} role="group" aria-label={label}>
      <span>{label}</span>
      <div>{options.map((o) => <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => { AudioManager.play('click'); onPick(o.value); }}>{o.label}</button>)}</div>
    </div>
  );
}
