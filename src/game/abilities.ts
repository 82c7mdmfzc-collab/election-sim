/**
 * abilities.ts: signature abilities (pure, edge-safe). Five archetypes; every
 * candidate presents theirs under a unique name. One use per campaign.
 */
import type { PlayerState } from './types';

export type AbilityArchetype = 'rally' | 'passage' | 'machine' | 'hold' | 'ground';

export interface AbilityDef {
  readonly archetype: AbilityArchetype;
  readonly name: string;
  /** One line shown when the ability is revealed. */
  readonly call: string;
}

export interface ArchetypeDef {
  readonly label: string;
  readonly effect: string;
  readonly counter: string;
  /** 'state' = pick a state; 'none' = applies to the whole campaign. */
  readonly target: 'state' | 'none';
}

export const RALLY_DISCOUNT = 0.4;
export const GROUND_STATES = 3;
/** Machine Politics also collects this many coalition payouts on the spot. */
export const MACHINE_PAYOUTS = 1;

export const ARCHETYPES: Record<AbilityArchetype, ArchetypeDef> = {
  rally: {
    label: 'Rally', target: 'state',
    effect: 'Influence in one state costs 40% less this round.',
    counter: 'It is one state. Contest it, or win two others.',
  },
  passage: {
    label: 'Safe Passage', target: 'state',
    effect: 'Your spending in one state cannot be cancelled by a collision this round.',
    counter: 'It adds no influence. Simply outspend it.',
  },
  machine: {
    label: 'Machine Politics', target: 'none',
    effect: 'Turn every Reserve into Cash and collect your coalition payouts again.',
    counter: 'Break their coalitions first. Reserves are public.',
  },
  hold: {
    label: 'Hold the Line', target: 'state',
    effect: 'Rivals cannot gain influence in one state you lead this round. They get half their money back.',
    counter: 'It lasts one round and covers one state. Spread your attack.',
  },
  ground: {
    label: 'Ground Game', target: 'none',
    effect: 'No first-visit limit in the first three new states you invest in this round.',
    counter: 'It spreads cash thin. Hit back in one of the three.',
  },
};

/** Rules 3 changes one of them: restricted money may never become cash. */
export function archetypeFor(archetype: AbilityArchetype, version: number | undefined): ArchetypeDef {
  return version === 3 && archetype === 'machine'
    ? { ...ARCHETYPES.machine, effect: 'Every coalition you control pays its reserve twice this round.' }
    : ARCHETYPES[archetype];
}

export const ABILITIES: Record<string, AbilityDef> = {
  trump: { archetype: 'rally', name: 'Stadium Rally', call: 'Packs the stadium' },
  farage: { archetype: 'rally', name: 'Saloon Bar Tour', call: 'Buys the first round' },
  lincoln: { archetype: 'passage', name: 'House United', call: 'Rises above the fight' },
  washington: { archetype: 'passage', name: 'Delaware Crossing', call: 'Crosses by night' },
  harris: { archetype: 'machine', name: 'Coalition Call', call: 'Calls in every favour' },
  starmer: { archetype: 'machine', name: 'Budget Review', call: 'Finds money in the budget' },
  joe_biden: { archetype: 'hold', name: 'Scranton Stand', call: 'Will not give an inch' },
  ronald_reagan: { archetype: 'hold', name: 'Morning Broadcast', call: 'Speaks to the nation' },
  tooley: { archetype: 'ground', name: 'Whistle-Stop Blitz', call: 'Stops at every station' },
  jfk: { archetype: 'ground', name: 'New Frontier', call: 'Opens a new frontier' },
};

export function abilityOf(player: Pick<PlayerState, 'candidateId'>): AbilityDef {
  return ABILITIES[player.candidateId] ?? ABILITIES.tooley;
}
