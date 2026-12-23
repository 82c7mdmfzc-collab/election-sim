/**
 * campaign.ts: the few steps the app and the server must take identically, for
 * either rules version (pure, edge-safe).
 */
import { planBotTurn } from './bot';
import { planBotTurnV2, toBotView } from './botV2';
import { planBotTurnV3 } from './botV3';
import { resolveElection, tallyElectoralVotes } from './engine';
import { buildPlan } from './plan';
import { rulesFor } from './rules';
import type { ElectoralResult, GameState, PendingPurchase, PlayerState } from './types';

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A bot's finished, priced plan. Bots only ever receive a public view, so they
 * cannot see plans that have not been revealed. Seeded: the same match state
 * always gives the same plan, unless the server adds a `salt` players never see.
 */
export function planBot(state: GameState, bot: PlayerState, salt = ''): PendingPurchase[] {
  const difficulty = bot.botDifficulty ?? 'medium';
  const view = toBotView(state);
  const rng = seededRandom(hashSeed(`${state.matchSeed ?? state.players[0]?.id}:${state.turn}:${bot.id}:${difficulty}${salt}`));
  const { version } = rulesFor(state);
  const intents = version === 3 ? planBotTurnV3(view, bot.id, difficulty, rng)
    : version === 2 ? planBotTurnV2(view, bot.id, difficulty, rng)
    : planBotTurn(view, bot.id, difficulty, rng);
  return buildPlan(state, bot.id, intents).pending;
}

/** The result to present on election night. Rules 2.0 settles it in full here. */
export function electionPreview(state: GameState): ElectoralResult {
  return rulesFor(state).version >= 2 ? resolveElection(state).result : tallyElectoralVotes(state);
}
