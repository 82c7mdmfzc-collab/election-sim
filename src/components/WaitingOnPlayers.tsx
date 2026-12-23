import { useGameStore, usePlayerColors } from '../game/store';
import { inkOf } from '../ui/ink';
import { headOf } from '../ui/cast';

/** Who has ended their turn. Sits low so the map stays open to study while you wait. */
export function WaitingOnPlayers() {
  const waiting = useGameStore((s) => s.multiplayerMode === 'online' && s.phase === 'PLANNING' && s.hasSubmittedLocalTurn);
  const players = useGameStore((s) => s.players);
  const submitted = useGameStore((s) => s.submittedPlayers);
  const colors = usePlayerColors();
  if (!waiting) return null;
  return (
    <div className="wait" role="status" aria-live="polite">
      <strong>Turn sent</strong>
      <ul>{players.filter((p) => !p.eliminated).map((p) => {
        const isIn = p.isBot || submitted.includes(p.id);
        return <li key={p.id} className={isIn ? 'is-in' : ''} style={{ ['--ink' as string]: inkOf(colors[p.id]?.id ?? 'blue') }}><img src={headOf(p.candidateId)} alt="" />{isIn ? 'Ready' : 'Planning'}</li>;
      })}</ul>
    </div>
  );
}
