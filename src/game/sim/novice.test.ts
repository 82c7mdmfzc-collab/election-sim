import { describe, expect, it } from 'vitest';
import { noviceWins } from './novice';

const RIVALS = ['trump', 'harris', 'lincoln', 'joe_biden', 'jfk', 'farage'];
describe('Easy is a fair first opponent', () => {
  it.each(['standard', 'quick'] as const)('%s: following the suggestions wins a good share of games, never all', (mode) => {
    const rate = noviceWins(mode, 'easy', RIVALS, 60, 9000);
    expect(rate).toBeGreaterThan(0.3);
    expect(rate).toBeLessThan(0.75);
  }, 60000);
});
