/**
 * candidateRules.ts: how candidates enter a Rules 2.0 match (pure, edge-safe).
 * Perks stay as printed on the card; round income is what evens the field, so a
 * narrow or perk-light candidate is simply better funded.
 */
import type { CandidateDef } from './candidates';

/** Cash per round before the ruleset multiplier ($1k). Set by simulation; see docs/elector-2/BALANCE.md. */
export const ROUND_INCOME: Record<string, number> = {
  tooley: 283, trump: 264, harris: 241, lincoln: 277, joe_biden: 243,
  ronald_reagan: 233, washington: 293, starmer: 228, farage: 259, jfk: 253,
};

export function candidateForRules(c: CandidateDef, version: 1 | 2 | undefined): CandidateDef {
  if (version !== 2) return c;
  return { ...c, startingCash: 270 + (c.startingCash - 250), baseIncome: ROUND_INCOME[c.id] ?? 250 };
}
