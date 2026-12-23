/**
 * candidateRules.ts: how candidates enter a Rules 2.0 match (pure, edge-safe).
 * Perks stay as printed on the card; round income is what evens the field, so a
 * narrow or perk-light candidate is simply better funded.
 */
import type { CandidateDef } from './candidates';
import type { CampaignMode } from './rules';

/** Cash per round before the ruleset multiplier ($1k). Set by simulation; see docs/elector-2/BALANCE.md. */
export const ROUND_INCOME: Record<string, number> = {
  tooley: 283, trump: 264, harris: 241, lincoln: 277, joe_biden: 243,
  ronald_reagan: 233, washington: 291, starmer: 230, farage: 257, jfk: 253,
};

/** Quick campaigns are worth less in coalitions and more in cash, so they need their own evening-out. */
export const QUICK_INCOME: Record<string, number> = {
  tooley: 275, trump: 260, harris: 260, lincoln: 261, joe_biden: 249,
  ronald_reagan: 239, washington: 283, starmer: 244, farage: 252, jfk: 249,
};

export function candidateForRules(c: CandidateDef, version: 1 | 2 | undefined, mode?: CampaignMode): CandidateDef {
  if (version !== 2) return c;
  return { ...c, startingCash: 270 + (c.startingCash - 250), baseIncome: (mode === 'quick' ? QUICK_INCOME : ROUND_INCOME)[c.id] ?? 250 };
}
