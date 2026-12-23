import { describe, expect, it } from 'vitest';
import { CANDIDATE_MAP } from './candidates';
import { planBot } from './campaign';
import { fullCount, resolveTurn, tallyElectoralVotes } from './engine';
import { electionDay, stampRules } from './rules';
import { ALL_STATES, STATE_MAP, createInitialGameState } from './statesData';
import { MAX_BEATS, lessons, nightScript, roundBeats, turningPoint } from './story';
import type { GameState } from './types';

const start = (ids: string[], seed = 9): GameState => {
  const s = stampRules(createInitialGameState(ids.map((i) => CANDIDATE_MAP[i])), 'quick', seed);
  return { ...s, players: s.players.map((p) => ({ ...p, isBot: true, botDifficulty: 'medium' as const })) };
};
/** A real match, played by bots to Election Day. */
function campaign(ids: string[], seed?: number) {
  let s = start(ids, seed);
  const reports = [];
  for (let t = 1; t <= electionDay(s)!; t++) {
    const { state, report } = resolveTurn(s, Object.fromEntries(s.players.map((p) => [p.id, planBot(s, p)])));
    reports.push({ report, before: s, after: state });
    s = { ...state, turn: t + 1 };
  }
  return { s, reports, result: fullCount(s) };
}
const east = (id: string) => id.charCodeAt(0);

describe('round recap', () => {
  const { reports } = campaign(['harris', 'trump', 'lincoln']);
  it('is short, and only ever says what happened', () => {
    for (const { report, before, after } of reports) {
      const beats = roundBeats(report, 'harris');
      expect(beats.length).toBeLessThanOrEqual(MAX_BEATS);
      const was = tallyElectoralVotes(before).stateLeaders, now = tallyElectoralVotes(after).stateLeaders;
      for (const b of beats) {
        if (b.kind === 'flip') for (const id of b.states) { expect(now[id]).toBe(b.playerId); expect(was[id] ?? null).toBe(b.from[id] ?? null); }
        if (b.kind === 'secure') for (const id of b.states) expect(after.securedBy[id]).toBe(b.playerId);
      }
    }
  });
  it('keeps the player’s own collision over smaller news', () => {
    const report = { ...reports[0].report, events: [
      ...['WY', 'VT', 'AK', 'ND', 'SD'].map((id) => ({ type: 'flip' as const, targetId: id, from: null, to: id, ev: 3 })),
      { type: 'clash' as const, targetId: 'PA', national: false, playerIds: ['harris', 'trump'], refund: 40, lost: 40 },
    ] };
    expect(roundBeats(report, 'harris').some((b) => b.kind === 'clash')).toBe(true);
  });
});

describe('election night', () => {
  it.each([['two', ['harris', 'trump']], ['four', ['harris', 'trump', 'lincoln', 'tooley']]])('calls every awarded state and ends on the real totals (%s campaigns)', (_, ids) => {
    for (const seed of [1, 2, 3, 4]) {
      const { s, result } = campaign(ids, seed);
      const steps = nightScript(s, result, east);
      const last = steps[steps.length - 1];
      const final = result.stages?.length ? result.stages[result.stages.length - 1] : result;
      expect(Object.fromEntries(Object.entries(last.leaders).filter(([, p]) => p))).toEqual(Object.fromEntries(ALL_STATES.map((x) => [x.id, final.stateLeaders[x.id]]).filter(([, p]) => p)));
      for (const p of s.players) expect(last.ev[p.id]).toBe(final.evByPlayer[p.id] ?? 0);
      expect(steps.reduce((a, x) => a + x.ms, 0)).toBeLessThanOrEqual(20_000);
    }
  });
  it('crosses 270 on the call it names as deciding when the race was close', () => {
    let close = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { s, result } = campaign(['harris', 'trump'], seed);
      const steps = nightScript(s, result, east), i = steps.findIndex((x) => x.call.kind === 'close' && x.call.deciding);
      if (i < 0 || !result.winner) continue;
      close++;
      expect(steps[i - 1].ev[result.winner]).toBeLessThan(270);
      expect(steps[i].ev[result.winner]).toBeGreaterThanOrEqual(270);
      expect(steps.length - 1 - i).toBeLessThanOrEqual(1);
    }
    expect(close).toBeGreaterThan(0);
  });
});

describe('what decided it', () => {
  const h = (round: number, a: number, b: number) => ({ round, ev: { a, b }, flips: [] });
  it('finds the round the winner took the lead for good', () => {
    expect(turningPoint([h(1, 5, 9), h(2, 12, 9), h(3, 20, 21), h(4, 30, 22)], 'a')?.round).toBe(4);
    expect(turningPoint([h(1, 5, 1), h(2, 12, 9)], 'a')).toBeNull();
  });
  it('judges the lead by the totals the board showed, and never claims one that was not there', () => {
    const { s, result } = campaign(['harris', 'trump'], 3);
    const w = result.winner!; const l = w === 'harris' ? 'trump' : 'harris';
    const rec = (round: number, mine: number, theirs: number) => ({ round, ev: { [w]: 300, [l]: 0 }, held: { [w]: mine, [l]: theirs }, flips: [] });
    const first = (history: ReturnType<typeof rec>[], by = result.decidedBy) => lessons({ ...s, history } as GameState, { ...result, decidedBy: by }, l)[0].title;
    expect(first([rec(1, 3, 0), rec(2, 9, 4)])).toBe('Never behind');
    expect(first([rec(1, 0, 4), rec(2, 9, 4)])).toBe('Turning point: round 2');
    expect(first([rec(1, 3, 0), rec(2, 4, 9)])).toBe('Won on the night');
    expect(first([rec(1, 0, 0)], 'tiebreak')).toBe('Level to the end');
  });
  it('gives at most three reasons, true for the person reading', () => {
    const { s, result } = campaign(['harris', 'trump'], 3);
    for (const p of s.players) {
      const out = lessons(s, result, p.id);
      expect(out.length).toBeGreaterThan(0); expect(out.length).toBeLessThanOrEqual(3);
      for (const l of out.filter((x) => x.title === 'So close')) for (const id of l.states!) { expect(result.stateLeaders[id]).not.toBe(p.id); expect(STATE_MAP[id]).toBeDefined(); }
    }
  });
});

it('Snap Election brings the date forward three rounds, never before round 5', () => {
  const s = start(['harris', 'trump']);
  expect(electionDay(s)).toBe(8);
  expect(electionDay({ ...s, modifiers: { electionStartTurn: 5 } })).toBe(5);
  expect(electionDay({ ...s, mode: 'standard', modifiers: { electionStartTurn: 5 } })).toBe(9);
});
