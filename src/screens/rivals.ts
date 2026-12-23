import { CANDIDATES, type CandidateDef } from '../game/candidates';
import { getCareer } from '../utils/career';

/** Rivals picked for variety: never yourself, and different from last time you look. */
export function pickRivals(me: string, n: number): CandidateDef[] {
  const start = CANDIDATES.findIndex((c) => c.id === me) + 1 + getCareer().played;
  const others = CANDIDATES.map((_, i) => CANDIDATES[(start + i * 3) % CANDIDATES.length]).filter((c, i, a) => c.id !== me && a.indexOf(c) === i);
  return others.slice(0, n);
}
