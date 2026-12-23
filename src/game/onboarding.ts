/**
 * onboarding.ts: what a first-time player most needs to hear right now (pure).
 *
 * One idea at a time, said once, when the board shows it. A tip only ever points at
 * a state the player can legally put influence in and afford this round.
 */
import { STATE_GROUP_MAP, groupDisplayName } from './config';
import { calcStateCost, bestAffinityForState, roundModifiers } from './engine';
import { notices, routeToWin, standing } from './advice';
import { STATE_GROUPS } from './config';
import { electionOutlook, holdAt, roundsToElection, rulesFor, secureAt } from './rules';
import { STATE_MAP } from './statesData';
import type { GameState, PendingPurchase, PlayerState, StateId, TurnReport } from './types';

export interface Tip { id: string; title: string; text: string; states?: StateId[] }
export interface TipContext {
  /** What the rail is showing. */
  view: string;
  viewing?: string;
  plan: readonly PendingPurchase[];
  /** Cash and usable reserves left after the plan. */
  cash: number;
  reserves: Record<string, number>;
  /** What the last round did. */
  last?: TurnReport | null;
}

const k = (n: number) => `$${Math.round(n)}k`;

/** Can `me` afford one more influence here, with cash and reserves left after the plan? */
function canAdd(s: GameState, me: PlayerState, id: StateId, x: TipContext): boolean {
  const lock = s.securedBy[id];
  if (lock) return false;
  const planned = x.plan.reduce((a, p) => (p.kind === 'state' && p.targetId === id ? a + p.rungs : a), 0);
  const have = s.rungs[id]?.[me.id] ?? 0;
  const at = have + planned;
  if (at >= secureAt(s, STATE_MAP[id])) return false;
  // A first visit is limited to two influence, three in the largest states.
  if (have === 0 && planned >= 2) return false;
  const usable = x.cash + Object.entries(x.reserves).reduce((a, [g, n]) => a + (STATE_GROUP_MAP[g]?.members.includes(id) ? n : 0), 0);
  return calcStateCost(id, STATE_MAP[id].baseCampaignCost, at, 1, bestAffinityForState(me, id), roundModifiers(s)) <= usable;
}

/** The coalition a newcomer can reach soonest for the money, and its states in buying order. */
export function firstCoalition(s: GameState, me: PlayerState): { id: string; steps: StateId[] } | null {
  let best: { id: string; steps: StateId[]; score: number } | null = null;
  for (const g of STATE_GROUPS) {
    const route = routeToWin(s, g.id, me);
    if (!route?.steps.length) continue;
    const score = standing(s, g.id, me).pay / route.cost;
    if (!best || score > best.score) best = { id: g.id, steps: route.steps.map((x) => x.id), score };
  }
  return best;
}

export function nextTip(s: GameState, me: PlayerState, x: TipContext, seen: ReadonlySet<string>): Tip | null {
  if (rulesFor(s).version !== 3) return null;
  const spent = x.plan.reduce((a, p) => a + p.cost, 0);
  const planned = (id: StateId) => x.plan.some((p) => p.kind === 'state' && p.targetId === id);
  const goal = firstCoalition(s, me);
  const name = goal ? groupDisplayName(STATE_GROUP_MAP[goal.id]) : '';
  const open = (goal?.steps ?? []).filter((id) => canAdd(s, me, id, x));

  if (s.turn === 1) {
    const step: Tip | null =
      !x.plan.length && x.view !== 'state' && open[0]
        ? { id: 'goal', title: 'Win 270 votes.', text: `Every state is worth the number on it. Start with ${STATE_MAP[open[0]].name}.`, states: [open[0]] }
      : !x.plan.length && x.view === 'state'
        ? { id: 'invest', title: 'Buy influence.', text: 'Reach Hold and the state counts for you. Reach Secure and nobody can take it.' }
      : x.cash > spent && open.find((id) => !planned(id))
        ? { id: 'spread', title: 'Build an income.', text: `${name} pays whoever holds the most of it. Add ${STATE_MAP[open.find((id) => !planned(id))!].name}.`, states: [open.find((id) => !planned(id))!] }
      : x.plan.length
        ? { id: 'hidden', title: 'Plans are secret.', text: 'Your rival is choosing now too. End your turn and both are revealed together.' }
        : null;
    return step && !seen.has(step.id) ? step : null;
  }

  const look = electionOutlook(s);
  const row = (id: StateId) => s.rungs[id] ?? {};
  const mine = Object.keys(STATE_MAP).filter((id) => (row(id)[me.id] ?? 0) > 0 && !s.securedBy[id]);
  const bestRival = (id: StateId) => Math.max(0, ...Object.entries(row(id)).filter(([p]) => p !== me.id).map(([, n]) => n));
  const clash = x.last?.events?.find((e) => e.type === 'clash' && !e.national && e.playerIds.includes(me.id));
  const lost = x.last?.events?.find((e) => e.type === 'coalition' && e.from === me.id);
  const own = STATE_GROUPS.filter((g) => s.stateGroupDominance[g.id] === me.id);
  const reserve = Object.entries(x.reserves).find(([g, n]) => n > 0 && s.stateGroupDominance[g] === me.id);
  const need = (id: StateId, level: number) => level - (row(id)[me.id] ?? 0);
  const all: (Tip | null | undefined | false | '')[] = [
    roundsToElection(s) === 1 && { id: 'final', title: 'Last round.', text: 'Money left over is worth nothing. A state nobody holds goes to whoever has most influence there.' },
    look?.live && { id: 'live', title: 'Every state is claimed.', text: `From now on each round has a ${Math.round(look.chance * 100)}% chance of being called as the last.` },
    lost && lost.type === 'coalition' && { id: 'lost', title: 'You lost a coalition.', text: `${lost.forfeited ? `${k(lost.forfeited)} of unspent reserve went with it. ` : ''}Hold more of its votes than anyone to win it back.` },
    clash && clash.type === 'clash' && { id: 'clash', title: 'A collision.', text: clash.opened ? 'You both landed on the same level in an untouched state, so each keeps one influence.' : 'You matched a rival exactly. Neither side advances and half the money comes back.' },
    own.length > 0 && reserve && { id: 'reserve', title: `${groupDisplayName(STATE_GROUP_MAP[reserve[0]])} is paying you.`, text: 'That money can only be spent in its own states, and it is always used first.' },
    // Most of a round's income is still here: newcomers save by accident.
    x.cash > (me.baseIncome ?? 250) * 1.8 && { id: 'spend', title: `You have ${k(x.cash)} to use.`, text: 'Buy in several states every round. Money you keep earns nothing and wins no votes.' },
    ...(() => {
      const id = mine.find((m) => need(m, holdAt(s, STATE_MAP[m])) > 0 && canAdd(s, me, m, x) && bestRival(m) < holdAt(s, STATE_MAP[m]));
      return [!!id && { id: 'hold', title: `${STATE_MAP[id].name} is not held yet.`, text: `${need(id, holdAt(s, STATE_MAP[id]))} more influence holds it. Only held states count for coalitions.`, states: [id] }];
    })(),
    !own.length && open[0] && { id: 'coalition', title: `Go for ${name}.`, text: `Holding ${STATE_MAP[open[0]].name} brings it closer. It pays ${k(standing(s, goal!.id, me).pay)} every round.`, states: [open[0]] },
    own.length > 0 && (() => { const d = notices(s, me.id, 3).find((n) => n.kind === 'defend'); return d && { id: 'risk', title: 'Your income can be attacked.', text: `${groupDisplayName(STATE_GROUP_MAP[d.groupId])} could be broken this round. Lose it and its unspent reserve is gone.` }; })(),
    s.turn >= 4 && { id: 'network', title: 'Networks pay cash.', text: 'Lead one with four influence and it pays money you can spend anywhere. It wins no votes.' },
    s.turn >= 5 && look && !look.live && { id: 'election', title: 'You decide when it ends.', text: `Once all 51 states are claimed, each round has a ${Math.round(look.chance * 100)}% chance of being the last. Tap the counter to see what is left.` },
    s.turn >= 5 && (() => { const id = mine.find((m) => need(m, secureAt(s, STATE_MAP[m])) <= 4 && canAdd(s, me, m, x)); return !!id && { id: 'secure', title: `You are close in ${STATE_MAP[id].name}.`, text: `${need(id, secureAt(s, STATE_MAP[id]))} more influence secures it for the rest of the campaign.`, states: [id] }; })(),
  ];
  for (const t of all) if (t && !seen.has(t.id)) return t;
  return null;
}
