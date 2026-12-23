import { describe, expect, it } from 'vitest';
import { costToHold, incomeForecast, notices, routeToBreak, routeToWin, standing, swingOf } from './advice';
import { planBot } from './campaign';
import { CANDIDATES, CANDIDATE_MAP } from './candidates';
import { candidateForRules } from './candidateRules';
import { BRIEFS } from './briefs';
import { STATE_GROUPS } from './config';
import { fullCount, resolveTurn, tallyElectoralVotes } from './engine';
import { nextTip, type TipContext } from './onboarding';
import { cloneWorking, quoteMove } from './plan';
import { electionOutlook, holdAt, stampRules, type CampaignMode } from './rules';
import { ALL_STATES, STATE_MAP, createInitialGameState } from './statesData';
import { booksTotal, decisiveStates, lessons } from './story';
import type { GameState, PendingPurchase, PlayerState, TurnReport } from './types';

const start = (ids: string[], seed = 9, mode: CampaignMode = 'standard'): GameState => {
  const s = stampRules(createInitialGameState(ids.map((i) => candidateForRules(CANDIDATE_MAP[i], 3, mode))), mode, seed, 3);
  return { ...s, players: s.players.map((p) => ({ ...p, isBot: true, botDifficulty: 'medium' as const })) };
};
/** Every position of a real bot match, with the round report that led to it. */
function positions(ids: string[], rounds: number, seed?: number, mode?: CampaignMode) {
  let s = start(ids, seed, mode);
  const out: { s: GameState; last: TurnReport | null }[] = [{ s, last: null }];
  for (let t = 1; t <= rounds; t++) {
    const { state, report } = resolveTurn(s, Object.fromEntries(s.players.map((p) => [p.id, planBot(s, p)])));
    s = { ...state, turn: t + 1 };
    out.push({ s, last: report });
  }
  return out;
}
const games = [positions(['harris', 'trump', 'lincoln'], 12), positions(['tooley', 'trump'], 12, 4), positions(['jfk', 'ronald_reagan'], 7, 2, 'quick')];
const all = games.flat();
const owners = (s: GameState) => Object.fromEntries(STATE_GROUPS.map((g) => [g.id, s.stateGroupDominance[g.id] ?? null]));
/** The board if `who` alone bought these steps, by the engine's own resolution. */
function buying(s: GameState, who: PlayerState, steps: { id: string; add: number }[]): GameState {
  const rungs = { ...s.rungs };
  for (const x of steps) rungs[x.id] = { ...rungs[x.id], [who.id]: (rungs[x.id]?.[who.id] ?? 0) + x.add };
  return resolveTurn({ ...s, rungs }, Object.fromEntries(s.players.map((p) => [p.id, []]))).state;
}

describe('advice', () => {
  it('describes the board exactly as the engine sees it', () => {
    for (const { s } of all) for (const g of STATE_GROUPS) {
      const st = standing(s, g.id, s.players[0]);
      expect(st.owner).toBe(owners(s)[g.id]);
      if (st.owner) expect(st.votes[st.owner]).toBeGreaterThanOrEqual(st.need);
    }
  });

  it('routes to win and to break really win and break', () => {
    let wins = 0, breaks = 0;
    for (const { s } of all) for (const g of STATE_GROUPS) for (const p of s.players) {
      const win = routeToWin(s, g.id, p);
      if (win?.steps.length) { wins++; expect(owners(buying(s, p, win.steps))[g.id], `${p.id} wins ${g.id}`).toBe(p.id); }
      const cut = routeToBreak(s, g.id, p), owner = owners(s)[g.id];
      if (cut?.steps.length) { breaks++; expect(owners(buying(s, p, cut.steps))[g.id], `${p.id} breaks ${g.id}`).not.toBe(owner); }
    }
    expect(wins).toBeGreaterThan(50); expect(breaks).toBeGreaterThan(20);
  });

  it('forecasts the income the engine then pays', () => {
    for (const { s } of all) {
      const { state } = resolveTurn(s, Object.fromEntries(s.players.map((p) => [p.id, []])));
      for (const p of s.players) {
        const money = (x: PlayerState) => x.nationalCash + Object.values(x.groupWallets).reduce((a, b) => a + b, 0);
        expect(money(state.players.find((q) => q.id === p.id)!) - money(p)).toBe(incomeForecast(s, p.id).total);
      }
    }
  });

  it('never looks at anyone’s pending plan', () => {
    const { s } = games[0][8];
    const spy = new Proxy(s, { get: (t, k, r) => { if (/pending|submitted|workingCash/i.test(String(k))) throw new Error(`advice read ${String(k)}`); return Reflect.get(t, k, r); } });
    for (const p of s.players) { expect(() => notices(spy, p.id, 9)).not.toThrow(); costToHold(spy, p, 'PA'); swingOf(spy, 'PA', p, 2); }
  });

  it('says which coalitions a purchase would win or break', () => {
    let seen = 0;
    for (const { s } of all) for (const id of ['PA', 'TX', 'GA', 'IA']) {
      const p = s.players[0], step = costToHold(s, p, id);
      if (!step?.add) continue;
      const after = owners(buying(s, p, [step])), before = owners(s), swing = swingOf(s, id, p, step.add);
      for (const g of STATE_GROUPS.filter((x) => x.members.includes(id))) {
        expect(swing.gains.includes(g.id)).toBe(before[g.id] !== p.id && after[g.id] === p.id);
        if (swing.gains.includes(g.id) || swing.breaks.includes(g.id)) { seen++; expect(after[g.id]).not.toBe(before[g.id]); }
      }
    }
    expect(seen).toBeGreaterThan(5);
  });
});

describe('first campaign tips', () => {
  const context = (me: PlayerState, plan: PendingPurchase[], last: TurnReport | null, view = 'plan'): TipContext & { working: PlayerState } => {
    const working = cloneWorking(me);
    for (const p of plan) for (const d of p.walletDraw) { if (d.wallet === 'NATIONAL') working.nationalCash -= d.amount; else working.groupWallets[d.wallet] -= d.amount; }
    return { view, plan, cash: working.nationalCash, reserves: working.groupWallets, last, working };
  };

  it('only ever points at a state the player can legally afford right now', () => {
    let pointed = 0;
    for (const { s, last } of all) for (const me of s.players) {
      const seen = new Set<string>();
      let plan: PendingPurchase[] = [];
      // Read every tip this position can give, taking each piece of advice as it comes.
      for (let i = 0; i < 20; i++) {
        const x = context(me, plan, last), t = nextTip(s, me, x, seen);
        if (!t) break;
        for (const id of t.states ?? []) {
          const q = quoteMove(s, x.working, plan, { kind: 'state', targetId: id, rungs: 1 });
          expect(q.ok, `${t.id} suggested ${id} in round ${s.turn}`).toBe(true);
          pointed++;
          if (q.ok) plan = [...plan, q.purchase];
        }
        seen.add(t.id);
      }
    }
    expect(pointed).toBeGreaterThan(40);
  });

  it('never repeats a tip that was dismissed, and is silent when all are', () => {
    const { s, last } = games[1][6];
    const me = s.players[0], seen = new Set<string>();
    for (let i = 0; i < 30; i++) { const t = nextTip(s, me, context(me, [], last), seen); if (!t) break; expect(seen.has(t.id)).toBe(false); seen.add(t.id); }
    expect(nextTip(s, me, context(me, [], last), seen)).toBeNull();
  });

  it('starts with a real move and keeps every tip short', () => {
    const { s } = games[1][0];
    const first = nextTip(s, s.players[0], context(s.players[0], [], null), new Set());
    expect(first?.states).toHaveLength(1);
    for (const { s: p, last } of all) for (const me of p.players) {
      const seen = new Set<string>();
      for (let t = nextTip(p, me, context(me, [], last), seen); t; t = nextTip(p, me, context(me, [], last), seen)) { seen.add(t.id); expect(`${t.title} ${t.text}`.length, t.id).toBeLessThanOrEqual(190); }
    }
  });

  it('says nothing in campaigns saved under older rules', () => {
    const old = stampRules(createInitialGameState([CANDIDATE_MAP.harris, CANDIDATE_MAP.trump]), 'standard', 1, 2);
    expect(nextTip(old, old.players[0], context(old.players[0], [], null), new Set())).toBeNull();
  });
});

describe('candidate briefs', () => {
  it('covers every candidate with openings they can afford together in round one', () => {
    for (const mode of ['standard', 'quick'] as const) for (const c of CANDIDATES) {
      expect(BRIEFS[c.id], c.id).toBeDefined();
      const s = start([c.id, c.id === 'trump' ? 'harris' : 'trump'], 1, mode);
      const working = cloneWorking(s.players[0]);
      const plan: PendingPurchase[] = [];
      for (const id of BRIEFS[c.id].start) {
        expect(STATE_MAP[id], `${c.id} ${id}`).toBeDefined();
        const q = quoteMove(s, working, plan, { kind: 'state', targetId: id, rungs: 1 });
        expect(q.ok, `${c.id} opens in ${id} (${mode})`).toBe(true);
        if (q.ok) { plan.push(q.purchase); for (const d of q.purchase.walletDraw) if (d.wallet === 'NATIONAL') working.nationalCash -= d.amount; else working.groupWallets[d.wallet] -= d.amount; }
      }
    }
  });
});

describe('results facts', () => {
  it('keeps the held votes the board showed, apart from undecided states', () => {
    let apart = 0;
    for (const { s } of all.filter((x) => x.s.history?.length)) {
      const h = s.history![s.history!.length - 1];
      for (const p of s.players) {
        const want = ALL_STATES.filter((st) => {
          const row = s.rungs[st.id] ?? {}; const mine = row[p.id] ?? 0;
          return s.securedBy[st.id] === p.id || (mine >= holdAt(s, st) && !s.players.some((o) => o.id !== p.id && ((row[o.id] ?? 0) > mine || ((row[o.id] ?? 0) === mine && (s.reachSeq[st.id]?.[o.id] ?? 0) <= (s.reachSeq[st.id]?.[p.id] ?? 0)))));
        }).reduce((a, st) => a + st.electoralVotes, 0);
        expect(h.held![p.id]).toBe(want);
        if (want !== h.ev[p.id]) apart++;
      }
    }
    expect(apart).toBeGreaterThan(10);
  });

  const { s } = games[0][games[0].length - 1];
  const result = fullCount(s);

  it('adds up the books of every round', () => {
    const sum = booksTotal(s.history ?? [])!;
    for (const p of s.players) expect(sum[p.id].coalition).toBe((s.history ?? []).reduce((a, h) => a + (h.books?.[p.id]?.coalition ?? 0), 0));
    expect(booksTotal([])).toBeNull();
  });

  it('names decisive states only when losing them would lose the majority', () => {
    for (const { s: x } of all) {
      const r = tallyElectoralVotes(x); if (!r.winner) continue;
      const ids = decisiveStates(x, r);
      if (!ids.length) continue;
      expect(ids.every((id) => r.stateLeaders[id] === r.winner && x.securedBy[id] !== r.winner)).toBe(true);
      expect(r.evByPlayer[r.winner] - ids.reduce((a, id) => a + STATE_MAP[id].electoralVotes, 0)).toBeLessThan(270);
    }
  });

  it('writes lessons about states that exist', () => {
    const list = lessons(s, result, s.players[0].id);
    expect(list.length).toBeGreaterThan(0);
    for (const l of list) for (const id of l.states ?? []) expect(STATE_MAP[id]).toBeDefined();
  });

  it('reports the claimed counter from the same facts as the election rule', () => {
    for (const { s: x } of games[0]) {
      const look = electionOutlook(x)!;
      expect(look.entered + look.untouched.length).toBe(51);
      expect(look.live).toBe(look.untouched.length === 0);
      expect(holdAt(x, STATE_MAP.WY)).toBeGreaterThan(1);
    }
  });
});
