/** What just happened, played on the map in a few seconds, then the books. */
import { useState } from 'react';
import { abilityOf } from '../game/abilities';
import { NATIONAL_GROUP_MAP, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import { isCarried, type Beat } from '../game/story';
import { STATE_MAP } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import type { PlayerState } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { Portrait } from '../components/Portrait';
import { AlertIcon } from '../components/icons';
import { headOf } from '../ui/cast';
import { inkVars, money } from '../ui/ink';
import { rulesFor, electionOutlook } from '../game/rules';
import { useRace } from './useBoard';

const list = (names: string[], max = 2) => {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] ?? '';
};
const netName = (id: string) => groupDisplayName(NATIONAL_GROUP_MAP[id] ?? { id });
const states = (ids: string[], max?: number) => list([...ids].sort((a, b) => STATE_MAP[b].electoralVotes - STATE_MAP[a].electoralVotes).map((s) => STATE_MAP[s].name), max);

function words(b: Beat, me: string, players: PlayerState[], holds: (s: string, p: string) => boolean): { who: string | null; head: string; body?: string; cost?: string } {
  const name = (id: string | null) => (id === me ? 'You' : players.find((p) => p.id === id)?.name.split(' ').slice(-1)[0] ?? 'Someone');
  const v = (id: string | null, you: string, they: string) => (id === me ? you : they);
  switch (b.kind) {
    case 'ability': {
      const p = players.find((x) => x.id === b.playerId)!;
      const a = abilityOf(p);
      return { who: b.playerId, head: a.name, body: `${b.states.length ? `${states(b.states)}. ` : ''}${b.playerId === me ? 'Your campaign' : name(b.playerId)} ${a.call[0].toLowerCase()}${a.call.slice(1)}.`};
    }
    case 'clash': return { who: null, head: `Collision in ${b.states.length ? states(b.states) : list(b.networks.map(netName))}`, body: b.playerIds.includes(me) ? `You matched a rival exactly. Nobody advances${b.refund ? `. ${money(b.refund)} refunded` : ''}` : 'Two rivals matched each other. Nobody advances.' };
    case 'blocked': return { who: b.byId, head: `${states(b.states)} holds`, body: `${name(b.playerId)} ${v(b.playerId, 'were', 'was')} turned away.` };
    case 'flip': if (!b.states.some((s) => holds(s, b.playerId))) return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'lead', 'leads')} in ${states(b.states)}`, body: `${b.ev} votes, not held yet` };
      return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'take', 'takes')} ${states(b.states)}`, body: `${b.ev} electoral votes` };
    case 'secure': return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'secure', 'secures')} ${list([...b.states.map((s) => STATE_MAP[s].name), ...b.networks.map(netName)])}`, body: `${v(b.playerId, 'Yours', 'Theirs')} for the rest of the campaign` };
    case 'coalition': {
      const g = list(b.groups.map((id) => groupDisplayName(STATE_GROUP_MAP[id])));
      const mineLost = b.lostBy === me;
      // Every figure here comes from the round's own events.
      const cost = b.lostBy && (b.forfeited || b.lostPay) ? `${b.forfeited ? `${money(b.forfeited)} in unspent reserves lost. ` : ''}${b.lostPay ? `−${money(b.lostPay)} income a round` : ''}` : undefined;
      if (b.playerId === me || (b.playerId && !mineLost)) return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'win', 'wins')} ${g}`, body: `${b.newPay ? `+${money(b.newPay)} a round` : 'Pays into reserves every round'}${b.lostBy ? `, taken from ${name(b.lostBy)}` : ''}`, ...(b.lostBy && b.forfeited ? { cost: `${name(b.lostBy)} ${v(b.lostBy, 'lose', 'loses')} ${money(b.forfeited)} unspent` } : {}) };
      return { who: b.lostBy, head: `${name(b.lostBy)} ${v(b.lostBy, 'lose', 'loses')} ${g}`, body: b.playerId ? `Taken by ${name(b.playerId)}` : undefined, cost };
    }
    case 'headline': return { who: b.playerId, head: `${name(b.playerId)} ${v(b.playerId, 'win', 'wins')} the debate`, body: `${states(b.states)} pays ${money(b.amount)}` };
  }
}

export function RecapRail({ me, at, beats, done, skip, onNext, waiting }: { me: PlayerState; at: number; beats: Beat[]; done: boolean; skip: () => void; onNext: () => void; waiting: boolean }) {
  const store = useGameStore();
  const { players, turn } = store;
  const report = store.lastTurnReport;
  const v3 = rulesFor(store).version === 3;
  const colors = usePlayerColors();
  const race = useRace();
  const [ledger, setLedger] = useState(false);
  const votes = (id: string) => (v3 ? race[id].held : race[id].projected);
  const live = players.filter((p) => !p.eliminated).sort((a, b) => votes(b.id) - votes(a.id));
  const events = report?.events ?? [];
  const gains = events.flatMap((e) => (e.type === 'gain' ? [e] : []));
  const mine = live.find((p) => p.id === me.id);
  const income = events.find((e) => e.type === 'income' && e.playerId === me.id);
  const earned = income?.type === 'income' ? income.base + Object.values(income.coalitions).reduce((a, b) => a + b, 0) + Object.values(income.networks).reduce((a, b) => a + b, 0) : null;
  const net = report?.incomeByPlayer[me.id] ?? 0;
  const reserves = mine ? Object.values(mine.groupWallets).reduce((a, b) => a + b, 0) : 0;
  const look = v3 ? electionOutlook(store) : null;
  const final = store.electionScheduled && !v3;
  const ink = (id: string | null) => (id ? inkVars(colors[id]?.id) : {});

  return (
    <aside className="rl rc" aria-label={`Round ${turn} results`} onClick={done ? undefined : skip}>
      <div className="rc-title"><strong>Round {turn}</strong>{!done && <span>Tap to skip</span>}</div>
      {!ledger ? (
        <ol className="rl-scroll rc-feed" aria-live="polite">
          {beats.length === 0 && <li className="rc-beat"><span><strong>A quiet round</strong><small>No state changed hands</small></span></li>}
          {beats.slice(0, at + 1).map((b, i) => {
            const w = words(b, me.id, players, (s, p) => !v3 || isCarried(store, s, p));
            const p = players.find((x) => x.id === w.who);
            return (
              <li key={i} className={`rc-beat rc-beat--${b.kind}${i === at ? ' is-now' : ''}`} style={ink(w.who)}>
                {p ? <Portrait className="rc-face" src={headOf(p.candidateId)} initials={p.name.slice(0, 2)} name="" /> : <i className="rc-bang" aria-hidden><AlertIcon size={18} /></i>}
                <span><strong>{w.head}</strong>{w.body && <small>{w.body}</small>}{w.cost && <small className="rl-risk">{w.cost}</small>}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <ul className="rl-scroll rc-ledger">
          {gains.map((g, i) => (
            <li key={i} style={ink(g.playerId)}><i /><span>{g.national ? netName(g.targetId) : STATE_MAP[g.targetId].name}</span><b>{g.from} to {g.to}</b><small>{money(g.cost)}</small></li>
          ))}
          {gains.length === 0 && <li><span>No moves went through this round.</span></li>}
        </ul>
      )}
      {done && (
        <div className="rc-sum">
          <div className="rc-votes">
            {live.map((p) => <span key={p.id} style={ink(p.id)}><small>{p.id === me.id ? 'You' : p.name.split(' ').slice(-1)[0]}</small><b>{votes(p.id)}</b></span>)}
          </div>
          {look?.live && <p className="rc-call">Every state is claimed. {Math.round(look.chance * 100)}% chance the election is called now.</p>}
          <button type="button" className="rc-books" onClick={() => { AudioManager.play('click'); setLedger(!ledger); }}>
            <span>{!mine ? 'You are out of the race' : earned != null ? <>Income <b>+{money(earned)}</b> · Cash {money(mine.nationalCash)}{reserves > 0 && <>, reserves {money(reserves)}</>}</> : <>Cash {net >= 0 ? '+' : '−'}{money(Math.abs(net))} · <b>{money(mine.nationalCash)}</b></>}</span><u>{ledger ? 'Highlights' : 'Every move'}</u>
          </button>
          <button type="button" className="commit is-ready" disabled={waiting} onClick={onNext}>
            <span>{waiting ? 'Waiting for host' : final ? 'Count the votes' : `Round ${turn + 1}`}</span>
          </button>
        </div>
      )}
    </aside>
  );
}
