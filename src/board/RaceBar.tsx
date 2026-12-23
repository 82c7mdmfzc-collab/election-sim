/** Votes, the line to win, and how close the election is. */
import { CANDIDATE_MAP } from '../game/candidates';
import { WIN_THRESHOLD } from '../game/engine';
import { electionDay, electionOutlook, rulesFor, settledFor } from '../game/rules';
import { useGameStore, usePlayerColors } from '../game/store';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { Portrait } from '../components/Portrait';
import { MenuIcon } from '../components/icons';
import { headOf } from '../ui/cast';
import { inkVars } from '../ui/ink';
import type { PlayerState } from '../game/types';
import { useRace, type Tally } from './useBoard';

const TOTAL = 538;
const pc = (n: number, of = TOTAL) => `${Math.min(100, (n / of) * 100)}%`;

function Seat({ p, t, counted, side, need, style, onClick }: { p: PlayerState; t: Tally; counted: number; side: 'l' | 'r' | 'n'; need: number; style: React.CSSProperties; onClick: () => void }) {
  const shown = Math.round(useAnimatedNumber(counted, 450));
  const c = CANDIDATE_MAP[p.candidateId];
  return (
    <button type="button" className={`rb-seat rb-seat--${side}`} style={style} onClick={onClick}
      aria-label={`${p.name}: ${counted} electoral votes held, ${t.secured} secured. View campaign`}>
      <Portrait className="rb-face" src={headOf(p.candidateId)} initials={c?.portrait ?? p.name.slice(0, 2)} name="" />
      <span className="rb-num">{shown}</span>
      {side === 'n' && <span className="rb-mini" aria-hidden><i style={{ width: pc(t.projected, need) }} /><b style={{ width: pc(counted, need) }} /><u style={{ width: pc(t.secured, need) }} /></span>}
    </button>
  );
}

/** When the election comes, in as few words as possible. */
function Outlook({ onUntouched, active }: { onUntouched: () => void; active: boolean }) {
  const state = useGameStore();
  const v3 = rulesFor(state).version === 3;
  const look = v3 ? electionOutlook(state) : null;
  const day = electionDay(state);
  const left = day == null ? null : Math.max(0, day - state.turn);
  if (state.electionScheduled || left === 0) return <div className="rb-day is-last" role="status"><strong>Final round</strong><span>{v3 && settledFor(state) ? '270 votes secured' : 'Then the vote'}</span></div>;
  if (look) {
    const next = state.turn >= look.limit - 1 && look.limit > state.turn;
    return (
      <button type="button" className={`rb-day${look.live ? ' is-live' : ''}`} aria-pressed={active} onClick={onUntouched}
        aria-label={look.live ? `Round ${state.turn}. Every state is claimed: ${Math.round(look.chance * 100)} percent chance the next round is the last` : `Round ${state.turn}. ${look.entered} of 51 states claimed. Show untouched states`}>
        <strong>{look.live ? next ? 'Last round next' : `${Math.round(look.chance * 100)}% election` : `${look.entered}/51 claimed`}</strong>
        <span>{look.live ? 'after this round' : `Round ${state.turn}`}</span>
      </button>
    );
  }
  return <div className="rb-day"><strong>{day == null ? `Round ${state.turn}` : `Round ${state.turn} of ${day}`}</strong><span>{day == null ? 'Race to the line' : 'Then the vote'}</span></div>;
}

export function RaceBar({ me, onPlayer, onMenu, onUntouched, untouched = false }: { me: string; onPlayer: (id: string) => void; onMenu: () => void; onUntouched?: () => void; untouched?: boolean }) {
  const players = useGameStore((s) => s.players);
  const modifiers = useGameStore((s) => s.modifiers);
  const v3 = useGameStore((s) => rulesFor(s).version === 3);
  const colors = usePlayerColors();
  const race = useRace();
  const need = modifiers?.winThreshold ?? WIN_THRESHOLD;
  // Rules 3 counts a state once it is held. Before that, being ahead was enough.
  const counted = (id: string) => (v3 ? race[id].held : race[id].projected);
  // The viewer is always on the left, so "mine" never changes sides.
  const order = players.filter((p) => !p.eliminated).sort((a, b) => Number(b.id === me) - Number(a.id === me));
  const seat = (p: PlayerState, side: 'l' | 'r' | 'n') => <Seat key={p.id} p={p} t={race[p.id]} counted={counted(p.id)} side={side} need={need} style={inkVars(colors[p.id]?.id)} onClick={() => onPlayer(p.id)} />;

  return (
    <header className="rb">
      <button type="button" className="rb-menu" onClick={onMenu} aria-label="Menu"><MenuIcon size={20} /></button>
      {order.length === 2 ? (
        <>
          {seat(order[0], 'l')}
          <div className="rb-track" role="img" aria-label={`${need} electoral votes win`}>
            {order.map((p, i) => (
              <span key={p.id} className={`rb-side rb-side--${i ? 'r' : 'l'}`} style={inkVars(colors[p.id]?.id)}>
                <i style={{ width: pc(race[p.id].projected) }} /><b style={{ width: pc(counted(p.id)) }} /><u style={{ width: pc(race[p.id].secured) }} />
              </span>
            ))}
            {need === WIN_THRESHOLD
              ? <span className="rb-line" style={{ left: '50%' }}><em>{need}</em></span>
              : [need, TOTAL - need].map((v, i) => <span key={i} className="rb-line" style={{ left: pc(v) }}><em>{need}</em></span>)}
          </div>
          {seat(order[1], 'r')}
        </>
      ) : <div className="rb-many">{order.map((p) => seat(p, 'n'))}</div>}
      <Outlook active={untouched} onUntouched={onUntouched ?? (() => {})} />
    </header>
  );
}
