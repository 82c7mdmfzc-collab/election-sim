/** Election night: the count, played on the map. Nothing gives the result away early. */
import { useEffect, useMemo, useState } from 'react';
import { nightScript, isCarried, type NightStep } from '../game/story';
import { STATE_MAP } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import { MapView, type Tiles } from '../board/MapView';
import { SHAPES } from '../board/mapData';
import { useViewer } from '../board/useBoard';
import { bustOf, headOf } from '../ui/cast';
import { inkVars } from '../ui/ink';
import { Mark } from '../ui/Wordmark';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { motionReduced } from '../utils/appearance';
import type { ElectoralResult } from '../game/types';
import './night.css';

const TIEBREAK: Record<string, string> = {
  states: 'Level on votes. More states won decides it.', influence: 'Level on votes and states. Total influence decides it.',
  earliest: 'Level on everything but time. The first campaign to reach that total wins.', draw: 'Level in every way. The House draws lots.',
};

export function ElectionNight({ result, onDone }: { result: ElectoralResult; onDone: () => void }) {
  const store = useGameStore();
  const me = useViewer();
  const colors = usePlayerColors();
  const line = store.modifiers?.winThreshold ?? 270;
  const steps = useMemo(() => nightScript(store, result, (id) => SHAPES[id].x, line),
    // The board is frozen while votes are counted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result]);
  // -1 = title card, steps.length = the result
  const [at, setAt] = useState(() => (motionReduced() ? steps.length : -1));
  const over = at >= steps.length;
  const step: NightStep | undefined = steps[Math.min(Math.max(at, 0), steps.length - 1)];

  useEffect(() => {
    if (at === -1) AudioManager.play('election_warning');
    else if (over) {
      const won = result.winner === me.id;
      AudioManager.play(won ? 'victory' : result.winner ? 'dominate' : 'round_end');
      haptic(won ? 'success' : 'warning');
      return;
    } else {
      const c = steps[at].call;
      AudioManager.play(c.kind === 'close' ? (c.deciding ? 'dominate' : 'confirm') : c.kind === 'transfer' ? 'clash' : 'buy');
    }
    const t = window.setTimeout(() => setAt((n) => n + 1), at === -1 ? 1500 : steps[at].ms);
    return () => window.clearTimeout(t);
  }, [at, over, steps, result, me.id]);

  // Close races hold their breath before the colour lands.
  const [landed, setLanded] = useState(-1);
  const suspense = !over && at >= 0 && steps[at].call.kind === 'close' && landed !== at;
  useEffect(() => {
    if (!suspense) return;
    const t = window.setTimeout(() => setLanded(at), Math.round(steps[at].ms * 0.42));
    return () => window.clearTimeout(t);
  }, [suspense, at, steps]);
  const shown = suspense ? steps[at - 1] : step;

  const tiles = useMemo(() => {
    const out: Tiles = {};
    if (at < 0) return out;
    for (const id of Object.keys(SHAPES)) {
      const owner = shown?.leaders[id];
      out[id] = owner ? { owner: colors[owner]?.id, level: store.securedBy[id] === owner ? 3 : isCarried(store, id, owner) ? 2 : 1 } : { level: 0 };
      if (out[id].level === 1) out[id].level = 2; // a called state is called, however thin the lead
    }
    if (!over && step) for (const id of step.call.states) out[id] = { ...out[id], fx: suspense ? undefined : 'flip', beat: at, lit: suspense };
    return out;
  }, [at, over, step, shown, suspense, colors, store]);

  const ev = (id: string) => (at < 0 ? 0 : shown?.ev[id] ?? 0);
  const live = store.players.filter((p) => !p.eliminated);
  const winner = store.players.find((p) => p.id === result.winner);
  const name = (id?: string | null) => (id ? store.players.find((p) => p.id === id)?.name ?? '' : '');

  let title = 'The polls are closed', text = '';
  if (over) {
    title = winner ? `${winner.name} wins` : 'Nobody reached the line';
    text = result.decidedBy === 'tiebreak' ? TIEBREAK[result.tiebreak ?? 'draw'] : result.decidedBy === 'transfer' ? 'Decided on second choices' : result.decidedBy === 'plurality' && winner ? `Nobody reached ${line}. ${result.evByPlayer[winner.id]} electoral votes is the most` : winner ? `${result.evByPlayer[winner.id]} electoral votes${live.length > 1 ? `, ${result.evByPlayer[winner.id] - Math.max(0, ...live.filter((p) => p.id !== winner.id).map((p) => result.evByPlayer[p.id] ?? 0))} ahead` : ''}` : 'The campaign goes on';
  } else if (at >= 0 && step) {
    const c = step.call;
    if (c.kind === 'secured') { title = 'Secured states'; text = `${c.states.length} states, locked before the vote`; }
    if (c.kind === 'batch') { title = `${c.states.length} states called`; text = c.states.slice(0, 5).map((s) => STATE_MAP[s].name).join(', ') + (c.states.length > 5 ? '…' : ''); }
    if (c.kind === 'transfer') { title = `${name(c.out)} is out`; text = `Nobody has ${line}. ${c.states.length} states go to their next choice.`; }
    if (c.kind === 'close') {
      const s = STATE_MAP[c.states[0]];
      const to = step.leaders[c.states[0]];
      title = suspense ? `${s.name}: too close to call` : `${s.name} goes to ${name(to)}`;
      text = suspense ? `${s.electoralVotes} electoral votes` : c.deciding ? `That is ${line}` : `${s.electoralVotes} votes, by ${c.margin || 'a hair'}${c.margin ? ' influence' : ''}`;
    }
  }
  const closeInk = !over && !suspense && step?.call.kind === 'close' ? step.leaders[step.call.states[0]] : over ? result.winner : null;

  return (
    <div className={`night${over ? ' is-over' : ''}`} onClick={() => { if (!over) setAt(steps.length); }}>
      <header className="night-race">
        {live.map((p) => {
          return (
            <div key={p.id} className={`night-seat${ev(p.id) >= line ? ' is-over-line' : ''}`} style={inkVars(colors[p.id]?.id)}>
              <img className="night-face" src={headOf(p.candidateId)} alt="" />
              <span className="night-name">{p.name.split(' ').slice(-1)[0]}</span><b>{ev(p.id)}</b>
              <span className="night-bar"><i style={{ width: `${Math.min(100, (ev(p.id) / line) * 100)}%` }} /></span>
            </div>
          );
        })}
        <div className="night-line"><b>{line}</b><small>to win</small></div>
      </header>
      <div className="night-map"><MapView tiles={tiles} quiet /></div>
      {at === -1 && <div className="night-title"><Mark size={46} /><span>Election night</span></div>}
      {over && winner && (
        <div className="night-winner" style={inkVars(colors[winner.id]?.id)}><img src={bustOf(winner.candidateId)} alt="" /></div>
      )}
      <footer className={`night-third${closeInk ? ' has-ink' : ''}`} key={`${at}${suspense}`} role="status" style={closeInk ? inkVars(colors[closeInk]?.id) : undefined}>
        <div><strong>{title}</strong><span>{text}</span></div>
        {over ? <button type="button" onClick={onDone}>{winner ? 'Results' : 'Keep campaigning'}</button> : <small>Tap to skip</small>}
      </footer>
    </div>
  );
}
