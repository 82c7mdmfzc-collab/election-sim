/** Pre-2.0 matches must resolve exactly as they did before Rules 2.0 existed. */
import { describe, expect, it } from 'vitest';
import { CANDIDATES } from '../candidates';
import { hashSeed, runGame, type Seat } from './runGame';
import { SCRIPTED, botStrategy } from './strategies';

const strategies = { ...SCRIPTED, medium: botStrategy('medium'), hard: botStrategy('hard') };
const names = Object.keys(strategies) as (keyof typeof strategies)[];

function digest(seed: number, size: number): string {
  const seats: Seat[] = Array.from({ length: size }, (_, i) => {
    const label = names[(seed * 3 + i * 2 + size) % names.length];
    return { label: String(label), candidate: CANDIDATES[(seed + i * 3) % CANDIDATES.length], strategy: strategies[label] };
  });
  return hashSeed(JSON.stringify(runGame(seats, seed))).toString(16);
}

describe('v1 golden replays', () => {
  it.each([2, 3, 4])('replays %i-player matches byte for byte', (size) => {
    expect(Array.from({ length: 8 }, (_, seed) => digest(seed + 1, size))).toMatchSnapshot();
  });
});
