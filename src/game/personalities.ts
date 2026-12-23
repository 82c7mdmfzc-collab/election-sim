/** Six ways a computer campaign can play. Shown to the player before the match. */
export type PersonalityId = 'groundswell' | 'dealmaker' | 'bulldog' | 'fortress' | 'heavyweight' | 'closer';

export interface Personality {
  readonly id: PersonalityId;
  readonly name: string;
  readonly blurb: string;
  /** Multipliers on what the planner values. */
  readonly spread: number;     // cheap leads in many states
  readonly coalition: number;  // coalition income
  readonly deny: number;       // states a rival leads
  readonly secure: number;     // locking states for good
  readonly big: number;        // megastates
  readonly national: number;   // networks, Rules 3 only
  /** Share of cash held back until the last three rounds. */
  readonly save: number;
}

const base = { spread: 1, coalition: 1, deny: 1, secure: 1, big: 1, national: 1, save: 0 };
export const PERSONALITIES: Record<PersonalityId, Personality> = {
  groundswell: { ...base, id: 'groundswell', name: 'Groundswell', blurb: 'Turns up everywhere, holds nothing deeply.', spread: 1.3 },
  dealmaker: { ...base, id: 'dealmaker', name: 'Dealmaker', blurb: 'Builds coalitions first and spends the income.', coalition: 1.5 },
  bulldog: { ...base, id: 'bulldog', name: 'Bulldog', blurb: 'Goes after whatever you just won.', deny: 1.35 },
  fortress: { ...base, id: 'fortress', name: 'Fortress', blurb: 'Locks states down and never gives them back.', secure: 1.6 },
  heavyweight: { ...base, id: 'heavyweight', name: 'Heavyweight', blurb: 'Wants the biggest states on the map.', big: 1.3 },
  closer: { ...base, id: 'closer', name: 'Closer', blurb: 'Saves cash and floods the final rounds.', save: 0.15 },
};

const BY_CANDIDATE: Record<string, PersonalityId> = {
  tooley: 'groundswell', trump: 'heavyweight', harris: 'dealmaker', lincoln: 'fortress', joe_biden: 'fortress',
  ronald_reagan: 'closer', washington: 'dealmaker', starmer: 'dealmaker', farage: 'bulldog', jfk: 'closer',
};
export function personalityOf(candidateId: string): Personality {
  return PERSONALITIES[BY_CANDIDATE[candidateId] ?? 'groundswell'];
}
