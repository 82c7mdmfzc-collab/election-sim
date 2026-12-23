import { CANDIDATE_MAP } from '../game/candidates';
import { useGameStore, usePlayerColors } from '../game/store';
import { inkOf } from '../ui/ink';
import { Portrait } from './Portrait';

/** Who has committed. Sits low so the map stays open to study while you wait. */
export function WaitingOnPlayers() {
  const waiting = useGameStore((s) => s.multiplayerMode === 'online' && s.phase === 'PLANNING' && s.hasSubmittedLocalTurn);
  const players = useGameStore((s) => s.players);
  const submitted = useGameStore((s) => s.submittedPlayers);
  const colors = usePlayerColors();
  if (!waiting) return null;
  return (
    <div className="wait" role="status" aria-live="polite">
      <strong>Committed</strong>
      <ul>{players.filter((p) => !p.eliminated).map((p) => {
        const isIn = p.isBot || submitted.includes(p.id);
        return <li key={p.id} className={isIn ? 'is-in' : ''} style={{ ['--ink' as string]: inkOf(colors[p.id]?.id ?? 'blue') }}><Portrait src={CANDIDATE_MAP[p.candidateId]?.portraitUrl ?? ''} initials={p.name.slice(0, 2)} name="" />{isIn ? 'Ready' : 'Planning'}</li>;
      })}</ul>
    </div>
  );
}
