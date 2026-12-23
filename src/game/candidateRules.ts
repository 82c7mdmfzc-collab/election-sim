/**
 * candidateRules.ts: how candidates enter a Rules 2.0 match (pure, edge-safe).
 * Perks stay as printed on the card; round income is what evens the field, so a
 * narrow or perk-light candidate is simply better funded.
 */
import type { CandidateDef } from './candidates';
import type { CampaignMode } from './rules';
import type { RulesVersion } from './types';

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

/** Rules 3: money at the start and each round before modifiers ($1k). */
export const START_V3 = { standard: 400, quick: 450 } as const;
export const INCOME_V3: Record<CampaignMode, Record<string, number>> = {
  standard: { tooley: 295, trump: 250, harris: 240, lincoln: 260, joe_biden: 240, ronald_reagan: 225, washington: 300, starmer: 220, farage: 250, jfk: 230 },
  quick: { tooley: 325, trump: 280, harris: 300, lincoln: 275, joe_biden: 265, ronald_reagan: 285, washington: 340, starmer: 220, farage: 325, jfk: 270 },
};

export function candidateForRules(c: CandidateDef, version: RulesVersion | undefined, mode: CampaignMode = 'standard'): CandidateDef {
  if (version === 3) return { ...c, startingCash: START_V3[mode] + (c.startingCash - 250), baseIncome: INCOME_V3[mode][c.id] ?? 250 };
  if (version !== 2) return c;
  return { ...c, startingCash: 270 + (c.startingCash - 250), baseIncome: (mode === 'quick' ? QUICK_INCOME : ROUND_INCOME)[c.id] ?? 250 };
}
