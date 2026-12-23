/** Votes, the 270 line and the countdown to Election Day. */
import { CANDIDATE_MAP } from '../game/candidates';
import { WIN_THRESHOLD } from '../game/engine';
import { electionDay, rulesFor } from '../game/rules';
import { useElectoralResult, useGameStore, usePlayerColors } from '../game/store';
import { ALL_STATES } from '../game/statesData';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { Portrait } from '../components/Portrait';
import { brightOf, inkOf } from '../ui/ink';
import type { PlayerState } from '../game/types';

const TOTAL = 538;

function Seat({ p, ev, secured, ink, bright, active, side, need, onClick }: {
  p: PlayerState; ev: number; secured: number; ink: string; bright: string; active: boolean; side: 'l' | 'r' | 'n'; need: number; onClick: () => void;
}) {
  const shown = Math.round(useAnimatedNumber(ev, 500));
  const c = CANDIDATE_MAP[p.candidateId];
  return (
    <button type="button" className={`rb-seat rb-seat--${side}${active ? ' is-me' : ''}${ev >= need ? ' is-winning' : ''}`} style={{ ['--ink' as string]: ink, ['--bright' as string]: bright }}
      onClick={onClick} aria-label={`${p.name}: ${ev} electoral votes, ${secured} secured. View campaign`}>
      <Portrait className="rb-face" src={c?.portraitUrl ?? ''} initials={c?.portrait ?? p.name.slice(0, 2)} name="" />
      <span className="rb-num">{shown}</span>
      {side === 'n' && <span className="rb-mini" aria-hidden><i style={{ width: `${Math.min(100, (ev / need) * 100)}%` }} /><b style={{ width: `${Math.min(100, (secured / need) * 100)}%` }} /></span>}
    </button>
  );
}

export function RaceBar({ me, onPlayer, onMenu }: { me: string; onPlayer: (id: string) => void; onMenu: () => void }) {
  const players = useGameStore((s) => s.players);
  const turn = useGameStore((s) => s.turn);
  const securedBy = useGameStore((s) => s.securedBy);
  const modifiers = useGameStore((s) => s.modifiers);
  const early = useGameStore((s) => s.electionScheduled);
  const colors = usePlayerColors();
  const result = useElectoralResult();
  const need = modifiers?.winThreshold ?? WIN_THRESHOLD;
  const live = players.filter((p) => !p.eliminated);
  const ev = (id: string) => result.evByPlayer[id] ?? 0;
  const locked = (id: string) => ALL_STATES.reduce((a, s) => (securedBy[s.id] === id ? a + s.electoralVotes : a), 0);
  const seat = (p: PlayerState, side: 'l' | 'r' | 'n') => (
    <Seat key={p.id} p={p} ev={ev(p.id)} secured={locked(p.id)} ink={inkOf(colors[p.id]?.id ?? 'blue')} bright={brightOf(colors[p.id]?.id ?? 'blue')} active={p.id === me} side={side} need={need} onClick={() => onPlayer(p.id)} />
  );
  // The viewer is always on the left, so "mine" never changes sides.
  const order = [...live].sort((a, b) => Number(b.id === me) - Number(a.id === me));
  const duel = order.length === 2;
  const state = useGameStore.getState();
  const day = rulesFor(state).version === 2 ? electionDay(state) : null;
  const left = day == null ? null : Math.max(0, day - turn);
  const last = left === 0 || early;

  return (
    <header className="rb">
      <button type="button" className="rb-menu" onClick={onMenu} aria-label="Menu"><i /><i /><i /></button>
      {duel ? (
        <>
          {seat(order[0], 'l')}
          <div className="rb-track" role="img" aria-label={`${need} electoral votes win`}>
            {order.map((p, i) => (
              <span key={p.id} className={`rb-fill rb-fill--${i ? 'r' : 'l'}`} style={{ width: `${(ev(p.id) / TOTAL) * 100}%`, ['--ink' as string]: inkOf(colors[p.id]?.id ?? 'blue') }}>
                <b style={{ width: `${ev(p.id) ? (locked(p.id) / ev(p.id)) * 100 : 0}%` }} />
              </span>
            ))}
            {need === WIN_THRESHOLD
              ? <span className="rb-line" style={{ left: '50%' }}><em>{need}</em></span>
              : [need, TOTAL - need].map((v, i) => <span key={i} className="rb-line" style={{ left: `${(v / TOTAL) * 100}%` }}><em>{need}</em></span>)}
          </div>
          {seat(order[1], 'r')}
        </>
      ) : <div className="rb-many">{order.map((p) => seat(p, 'n'))}</div>}
      <div className={`rb-day${last ? ' is-last' : left != null && left <= 2 ? ' is-near' : ''}`}>
        <span>{day == null ? 'Round' : last ? 'Final round' : 'Election in'}</span>
        <strong>{day == null ? turn : last ? 'Vote next' : `${left} ${left === 1 ? 'round' : 'rounds'}`}</strong>
      </div>
    </header>
  );
}
