/** Someone new who does only what the screen suggests, then spreads what is left. Used to pitch the Easy bot. */
import { planBot } from '../campaign';
import { CANDIDATE_MAP } from '../candidates';
import { candidateForRules } from '../candidateRules';
import { STATE_GROUPS } from '../config';
import { fullCount, resolveTurn, rollElection } from '../engine';
import { cloneWorking, quoteMove } from '../plan';
import { notices, routeToWin, standing } from '../advice';
import { holdAt, stampRules } from '../rules';
import { ALL_STATES, createInitialGameState, STATE_MAP } from '../statesData';
import type { BotDifficulty, GameState, PendingPurchase, PlayerState } from '../types';
import { mulberry32 } from './runGame';

export function planNovice(s: GameState, me: PlayerState): PendingPurchase[] {
  const w = cloneWorking(me); const plan: PendingPurchase[] = [];
  const buy = (id: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const q = quoteMove(s, w, plan, { kind: 'state', targetId: id, rungs: 1 });
      if (!q.ok) return;
      plan.push(q.purchase);
      for (const d of q.purchase.walletDraw) if (d.wallet === 'NATIONAL') w.nationalCash -= d.amount; else w.groupWallets[d.wallet] -= d.amount;
    }
  };
  if (STATE_GROUPS.some((g) => s.stateGroupDominance[g.id] === me.id)) {
    for (const n of notices(s, me.id, 3)) for (const x of n.route.steps) buy(x.id, x.add);
  } else {
    const best = STATE_GROUPS.map((g) => ({ r: routeToWin(s, g.id, me), pay: standing(s, g.id, me).pay })).filter((x) => x.r?.steps.length).sort((a, b) => b.pay / b.r!.cost - a.pay / a.r!.cost)[0];
    for (const x of best?.r?.steps ?? []) buy(x.id, x.add);
  }
  for (const x of ALL_STATES) { const have = s.rungs[x.id]?.[me.id] ?? 0; if (have > 0 && have < holdAt(s, STATE_MAP[x.id])) buy(x.id, 1); }
  const value = [...ALL_STATES].sort((a, b) => a.baseCampaignCost / a.electoralVotes - b.baseCampaignCost / b.electoralVotes);
  for (const x of value) if (!Object.values(s.rungs[x.id] ?? {}).some((n) => n > 0)) buy(x.id, 1);
  return plan;
}

/** How often the novice, as Tooley, beats one bot. */
export function noviceWins(mode: 'standard' | 'quick', difficulty: BotDifficulty, rivals: string[], games: number, seedBase = 0): number {
  let win = 0;
  for (let i = 0; i < games; i++) {
    const seed = seedBase + i + 1; const rival = rivals[i % rivals.length];
    let s = stampRules(createInitialGameState(['tooley', rival].map((c) => candidateForRules(CANDIDATE_MAP[c], 3, mode))), mode, seed, 3);
    s = { ...s, players: s.players.map((p, k) => ({ ...p, isBot: k > 0, botDifficulty: difficulty })) };
    const rng = mulberry32(seed);
    for (let t = 1; t <= 24; t++) {
      const last = s.electionScheduled || (mode === 'quick' && t === 8);
      s = resolveTurn(s, { tooley: planNovice(s, s.players[0]), [rival]: planBot(s, s.players[1]) }).state;
      if (last) break;
      s = { ...s, turn: t + 1 };
      s = { ...s, electionScheduled: rollElection(s, rng) } as GameState;
    }
    if (fullCount(s).winner === 'tooley') win++;
  }
  return win / games;
}
