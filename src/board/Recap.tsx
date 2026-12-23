/** What just happened, played on the map in a few seconds, then the books. */
import { useEffect, useMemo, useState } from 'react';
import { ABILITIES, ARCHETYPES, abilityOf } from '../game/abilities';
import { CANDIDATE_MAP } from '../game/candidates';
import { NATIONAL_GROUP_MAP, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import { roundBeats, type Beat } from '../game/story';
import { STATE_MAP } from '../game/statesData';
import { useElectoralResult, useGameStore, usePlayerColors } from '../game/store';
import type { PlayerState } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { motionReduced } from '../utils/appearance';
import { haptic } from '../utils/haptics';
import { Portrait } from '../components/Portrait';
import { brightOf, inkOf, money } from '../ui/ink';
import type { Tile, Tiles } from './MapView';

const BEAT_MS = 1050;

const list = (names: string[], max = 2) => {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] ?? '';
};
const net = (id: string) => groupDisplayName(NATIONAL_GROUP_MAP[id] ?? { id });
const states = (ids: string[], max?: number) => list([...ids].sort((a, b) => STATE_MAP[b].electoralVotes - STATE_MAP[a].electoralVotes).map((s) => STATE_MAP[s].name), max);

function words(b: Beat, me: string, players: PlayerState[]): { who: string | null; head: string; body?: string; ability?: string } {
  const name = (id: string | null) => (id === me ? 'You' : players.find((p) => p.id === id)?.name.split(' ').slice(-1)[0] ?? 'Someone');
  const v = (id: string | null, you: string, they: string) => (id === me ? you : they);
  switch (b.kind) {
    case 'ability': {
      const p = players.find((x) => x.id === b.playerId)!;
      const a = abilityOf(p);
      return { who: b.playerId, head: a.name, body: `${name(b.playerId)}${b.states.length ? ` in ${states(b.states)}` : ''}. ${ARCHETYPES[a.archetype].label}.`, ability: ABILITIES[p.candidateId]?.archetype };
    }
    case 'clash': return { who: null, head: `Collision in ${b.states.length ? states(b.states) : list(b.networks.map(net))}`, body: b.playerIds.includes(me) ? `You matched a rival exactly. Nobody advances${b.refund ? ' and half the money comes back' : ''}.` : 'Rival campaigns matched each other. Nobody advances.' };
    case 'blocked': return { who: b.byId, head: `${states(b.states)} holds`, body: `${name(b.playerId)} ${v(b.playerId, 'were', 'was')} turned away.` };
    case 'flip': return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'take', 'takes')} ${states(b.states)}`, body: `${b.ev} electoral votes` };
    case 'secure': return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'secure', 'secures')} ${list([...b.states.map((s) => STATE_MAP[s].name), ...b.networks.map(net)])}`, body: 'Locked for the rest of the campaign' };
    case 'coalition': {
      const g = list(b.groups.map((id) => groupDisplayName(STATE_GROUP_MAP[id])));
      return b.playerId
        ? { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'win', 'wins')} ${g}`, body: b.lostBy ? `Taken from ${b.lostBy === me ? 'you' : name(b.lostBy)}, with its Reserve gone` : 'Pays into Reserves every round' }
        : { who: b.lostBy, head: `${name(b.lostBy)} ${v(b.lostBy, 'lose', 'loses')} ${g}`, body: 'Its Reserve is gone' };
    }
    case 'headline': return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'win', 'wins')} the debate`, body: `${states(b.states)} pays ${money(b.amount)}` };
  }
}

const FX: Record<Beat['kind'], Tile['fx'] | undefined> = { ability: 'call', clash: 'clash', blocked: 'clash', flip: 'flip', secure: 'secure', coalition: undefined, headline: 'call' };
const SOUND: Record<Beat['kind'], string> = { ability: 'dominate', clash: 'clash', blocked: 'clash', flip: 'buy', secure: 'confirm', coalition: 'income', headline: 'income' };

/** Drives the recap. The caller draws `tiles` on the map and `panel` in the rail. */
export function useRecap(me: PlayerState, live: Tiles): { tiles: Tiles; at: number; beats: Beat[]; done: boolean; skip: () => void } {
  const report = useGameStore((s) => s.lastTurnReport);
  const colors = usePlayerColors();
  const beats = useMemo(() => (report ? roundBeats(report, me.id) : []), [report, me.id]);
  const [at, setAt] = useState(() => (motionReduced() ? beats.length : 0));
  const done = at >= beats.length;

  useEffect(() => {
    if (done) { AudioManager.play('round_end'); return; }
    const b = beats[at];
    AudioManager.play(SOUND[b.kind]);
    if (b.kind === 'clash' && b.playerIds.includes(me.id)) haptic('error');
    const t = window.setTimeout(() => setAt((n) => n + 1), BEAT_MS);
    return () => window.clearTimeout(t);
  }, [at, done, beats, me.id]);

  const tiles = useMemo(() => {
    const out: Tiles = { ...live };
    // States that have not been announced yet still show who held them before.
    beats.forEach((b, i) => {
      if (b.kind !== 'flip' || i <= at) return;
      for (const s of b.states) { const from = b.from[s]; out[s] = from ? { owner: colors[from]?.id, level: 1 } : { level: 0 }; }
    });
    const now = beats[at];
    if (now && 'states' in now) for (const s of now.states) out[s] = { ...out[s], fx: FX[now.kind], beat: at };
    if (now?.kind === 'coalition') for (const g of now.groups) for (const s of STATE_GROUP_MAP[g]?.members ?? []) out[s] = { ...out[s], lit: true };
    return out;
  }, [live, beats, at, colors]);
  return { tiles, at, beats, done, skip: () => setAt(beats.length) };
}

export function RecapRail({ me, at, beats, done, skip, onNext, waiting }: { me: PlayerState; at: number; beats: Beat[]; done: boolean; skip: () => void; onNext: () => void; waiting: boolean }) {
  const players = useGameStore((s) => s.players);
  const report = useGameStore((s) => s.lastTurnReport);
  const history = useGameStore((s) => s.history);
  const turn = useGameStore((s) => s.turn);
  const final = useGameStore((s) => s.electionScheduled);
  const colors = usePlayerColors();
  const result = useElectoralResult();
  const [ledger, setLedger] = useState(false);
  const before = history && history.length > 1 ? history[history.length - 2].ev : {};
  const live = players.filter((p) => !p.eliminated).sort((a, b) => (result.evByPlayer[b.id] ?? 0) - (result.evByPlayer[a.id] ?? 0));
  const gains = (report?.events ?? []).flatMap((e) => (e.type === 'gain' ? [e] : []));
  const mine = live.find((p) => p.id === me.id);
  const earned = report?.incomeByPlayer[me.id] ?? 0;
  const ink = (id: string | null) => (id ? { ['--ink' as string]: inkOf(colors[id]?.id ?? 'blue'), ['--bright' as string]: brightOf(colors[id]?.id ?? 'blue') } : {});

  return (
    <aside className="rl rc" aria-label={`Round ${turn} results`} onClick={done ? undefined : skip}>
      <div className="rc-title"><strong>Round {turn}</strong>{!done && <span>Tap to skip</span>}</div>
      {!ledger ? (
        <ol className="rl-scroll rc-feed" aria-live="polite">
          {beats.length === 0 && <li className="rc-beat rc-beat--quiet"><span><strong>A quiet round</strong><small>No state changed hands</small></span></li>}
          {beats.slice(0, at + 1).map((b, i) => {
            const w = words(b, me.id, players);
            const p = players.find((x) => x.id === w.who);
            return (
              <li key={i} className={`rc-beat rc-beat--${b.kind}${i === at ? ' is-now' : ''}`} style={ink(w.who)}>
                {w.ability ? <i className={`sig sig--${w.ability}`} aria-hidden /> : p ? <Portrait className="rc-face" src={CANDIDATE_MAP[p.candidateId]?.portraitUrl ?? ''} initials={p.name.slice(0, 2)} name="" /> : <i className="rc-bang" aria-hidden>!</i>}
                <span><strong>{w.head}</strong>{w.body && <small>{w.body}</small>}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <ul className="rl-scroll rc-ledger">
          {gains.map((g, i) => (
            <li key={i} style={ink(g.playerId)}><i /><span>{g.national ? net(g.targetId) : STATE_MAP[g.targetId].name}</span><b>{g.from}→{g.to}</b><small>{money(g.cost)}</small></li>
          ))}
          {gains.length === 0 && <li><span>No moves went through this round.</span></li>}
        </ul>
      )}
      {done && (
        <div className="rc-sum">
          <div className="rc-votes">
            {live.map((p) => {
              const ev = result.evByPlayer[p.id] ?? 0, d = ev - (before[p.id] ?? 0);
              return <span key={p.id} style={ink(p.id)}><small>{p.id === me.id ? 'You' : p.name.split(' ').slice(-1)[0]}</small><b>{ev}</b><em className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d > 0 ? `+${d}` : d === 0 ? '0' : d}</em></span>;
            })}
          </div>
          <button type="button" className="rc-books" onClick={() => { AudioManager.play('click'); setLedger(!ledger); }}>
            <span>{mine ? <>{earned >= 0 ? 'Up' : 'Down'} {money(Math.abs(earned))} to <b>{money(mine.nationalCash)}</b></> : 'You are out of the race'}</span><u>{ledger ? 'Highlights' : 'Every move'}</u>
          </button>
          <button type="button" className={`commit is-ready${final ? ' is-final' : ''}`} disabled={waiting} onClick={onNext}>
            <span>{waiting ? 'Waiting for host' : final ? 'Count the votes' : `Round ${turn + 1}`}</span>
          </button>
        </div>
      )}
    </aside>
  );
}
