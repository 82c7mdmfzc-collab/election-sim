/** Small pieces every panel in the rail is built from. */
import { useEffect, useRef, type ReactNode } from 'react';
import type { FunctionComponent } from 'react';
import { CloseIcon, NetConservative, NetGun, NetLabor, NetWomen, NetYouth, NetworkIcon } from '../components/icons';

export type RailView =
  | { kind: 'plan' } | { kind: 'state'; id: string } | { kind: 'coalitions'; id?: string }
  | { kind: 'networks' } | { kind: 'money' } | { kind: 'election' } | { kind: 'player'; id: string } | { kind: 'ability' } | { kind: 'menu' };
export type Go = (v: RailView) => void;

export function Head({ title, sub, onClose }: { title: ReactNode; sub?: ReactNode; onClose: () => void }) {
  return (
    <div className="rl-head">
      <div className="rl-title"><strong>{title}</strong>{sub && <span>{sub}</span>}</div>
      <button type="button" className="rl-x" onClick={onClose} aria-label="Close panel"><CloseIcon size={18} /></button>
    </div>
  );
}

/** Repeats while held, so ten influence is one long press rather than ten taps. */
export function HoldButton({ onStep, disabled, className, children, label }: { onStep: () => boolean; disabled?: boolean; className: string; children: ReactNode; label: string }) {
  const timer = useRef<number>(0);
  const stepRef = useRef(onStep);
  useEffect(() => { stepRef.current = onStep; });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const loop = (wait: number) => { timer.current = window.setTimeout(() => { held.current = true; if (stepRef.current()) loop(130); }, wait); };
  return (
    <button type="button" className={className} disabled={disabled} aria-label={label}
      onPointerDown={() => { held.current = false; loop(400); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onClick={() => { stop(); if (!held.current) onStep(); held.current = false; }}>
      {children}
    </button>
  );
}

const NET_ICONS: Record<string, FunctionComponent<{ size?: number }>> = { 'Gun Lobby': NetGun, 'Youth Vote': NetYouth, 'Big Conservative': NetConservative, Environmental: NetLabor, "Women's Vote": NetWomen };
export function NetIcon({ id }: { id: string }) {
  const I = NET_ICONS[id] ?? NetworkIcon;
  return <I size={20} />;
}
