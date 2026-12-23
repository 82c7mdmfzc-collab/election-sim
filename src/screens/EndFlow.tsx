/**
 * Owns everything after the last round. Each device plays its own election night at
 * its own pace, even if the host has already moved the online match on.
 */
import { useEffect, useState } from 'react';
import { useGameStore } from '../game/store';
import { ElectionNight } from './ElectionNight';
import { Results } from './Results';

/** Matches whose count has been watched on this device this session. */
const watched = new Set<string>();

export function EndFlow() {
  const phase = useGameStore((s) => s.phase);
  const result = useGameStore((s) => s.electionResult);
  const key = useGameStore((s) => `${s.gameId ?? s.lobbyId}:${s.turn}`);
  const resolveElection = useGameStore((s) => s.resolveElection);
  const completeTally = useGameStore((s) => s.completeTally);
  // A reload on the results page goes straight to the results.
  const [seen, setSeen] = useState(() => watched.has(key) || phase === 'GAME_OVER' || !!result?.forfeitVictors?.length);
  // Keep the night on the count it opened with, whatever arrives while it plays.
  const [counted] = useState(result);

  useEffect(() => {
    if (!seen) return;
    if (phase === 'ELECTION') resolveElection();
    else if (phase === 'ELECTION_TALLY') completeTally();
  }, [seen, phase, resolveElection, completeTally]);

  if (!seen && (counted ?? result)) return <ElectionNight result={(counted ?? result)!} onDone={() => { watched.add(key); setSeen(true); }} />;
  if (phase === 'GAME_OVER') return <Results />;
  return <div className="night" />;
}
