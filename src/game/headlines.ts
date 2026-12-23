/**
 * headlines.ts: seeded events (pure, edge-safe). Every headline is announced one
 * round before it applies and affects all campaigns equally.
 */
import { STATE_GROUPS, groupDisplayName } from './config';
import { rulesFor } from './rules';
import type { GameState } from './types';

export type HeadlineKind = 'sale' | 'payday' | 'debate';
export interface Headline {
  readonly kind: HeadlineKind;
  readonly round: number;
  /** Coalition id for sale/payday, state id for debate. */
  readonly targetId: string;
  readonly title: string;
  readonly detail: string;
  /** Fits on two lines of the command rail. */
  readonly short: string;
}

export const SALE_MULT = 0.75;
export const DEBATE_PRIZE = 150;
const DEBATE_STATES = ['PA', 'OH', 'GA', 'NC', 'MI', 'IL', 'VA', 'NJ', 'WA', 'AZ'];
const DEBATE_NAMES: Record<string, string> = {
  PA: 'Pennsylvania', OH: 'Ohio', GA: 'Georgia', NC: 'North Carolina', MI: 'Michigan',
  IL: 'Illinois', VA: 'Virginia', NJ: 'New Jersey', WA: 'Washington', AZ: 'Arizona',
};

function mix(seed: number, salt: number): number {
  let h = Math.imul((seed | 0) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The headline in force on `round`, or null. Deterministic in the match seed. */
export function headlineOn(state: GameState, round: number): Headline | null {
  const rounds = rulesFor(state).headlineRounds;
  const slot = rounds.indexOf(round);
  if (slot < 0) return null;
  const seed = state.matchSeed ?? 1;
  const kinds: HeadlineKind[] = ['sale', 'payday', 'debate'];
  // Rotate through the kinds so one match never repeats a kind.
  const kind = kinds[(Math.floor(mix(seed, 11) * 3) + slot) % 3];
  if (kind === 'debate') {
    const targetId = DEBATE_STATES[Math.floor(mix(seed, 101 + slot) * DEBATE_STATES.length)];
    return { kind, round, targetId, title: `Debate night in ${DEBATE_NAMES[targetId]}`, detail: `Whoever leads ${DEBATE_NAMES[targetId]} after this round raises $${DEBATE_PRIZE}k.`, short: `${DEBATE_NAMES[targetId]} debate: the leader raises $${DEBATE_PRIZE}k` };
  }
  const group = STATE_GROUPS[Math.floor(mix(seed, 211 + slot) * STATE_GROUPS.length)];
  const name = groupDisplayName(group);
  return kind === 'sale'
    ? { kind, round, targetId: group.id, title: `${name} is listening`, detail: `Influence in ${name} states costs 25% less this round.`, short: `${name} states cost 25% less` }
    : { kind, round, targetId: group.id, title: `${name} opens its wallet`, detail: `The ${name} coalition pays double this round.`, short: `${name} coalition pays double` };
}
