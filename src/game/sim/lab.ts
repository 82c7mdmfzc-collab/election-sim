/**
 * lab.ts: experiment runner for Rules 2.0. Dev-only, never shipped.
 * `scripts/e2/lab.mjs` bundles this and fans jobs out over worker threads.
 */
import { buildPlan } from '../plan';
import { fullCount, resolveElection, resolveTurn, rollElection, tallyElectoralVotes } from '../engine';
import { ALL_STATES, createInitialGameStateFromPlayers, playerFromCandidate } from '../statesData';
import type { CandidateDef } from '../candidates';
import { rulesFor, type Ruleset } from '../rules';
import type { GameState, PlayerState, PurchaseIntent } from '../types';
import { hashSeed, mulberry32 } from './runGame';

export type LabStrategy = (state: GameState, playerId: string, rng: () => number) => PurchaseIntent[];
export interface LabSeat { label: string; candidate: CandidateDef; strategy: LabStrategy }
export interface LabOptions { version: 1 | 2; mode?: 'standard' | 'quick'; rules?: Partial<Ruleset>; maxTurns?: number }

export interface LabResult {
  winner: string;
  winnerSeat: number;
  rounds: number;
  timedOut: boolean;
  /** Extra election rounds beyond the first vote. */
  extra: number;
  /** Winner had 270 on the first count, before transfers, runoffs or tiebreaks. */
  outright: boolean;
  decidedBy: string;
  tiebreak?: string;
  /** When the lead last changed hands, as a share of the match. */
  lastLead: number;
  /** Winner was behind two thirds of the way through. */
  comeback: boolean;
  margin: number;
  unclaimed: number;
  clashes: number;
  secured: number;
  /** Largest number of votes that moved in one of the last two rounds. */
  lateSwing: number;
  /** Different places a campaign spends in per round: a stand-in for how long a turn takes. */
  stops: number;
}

export function playMatch(seats: LabSeat[], seed: number, opts: LabOptions): LabResult {
  const players: PlayerState[] = seats.map((s, i) => playerFromCandidate(s.candidate, { id: `p${i}`, name: s.label }));
  let state: GameState = createInitialGameStateFromPlayers(players);
  if (opts.version === 2) {
    state = { ...state, rulesVersion: 2, mode: opts.mode ?? 'standard', matchSeed: hashSeed(`m${seed}`), rulesOverride: opts.rules };
    const rules = rulesFor(state);
    state.players = state.players.map((p) => ({ ...p, nationalCash: Math.round(p.nationalCash * rules.startingCashMult) }));
  }
  const rng = mulberry32(hashSeed(`g${seed}`));
  const maxTurns = opts.maxTurns ?? 40;
  const leaders: (string | null)[] = [];
  const history: Record<string, number>[] = [];
  let clashes = 0;
  let stops = 0, turns = 0;
  let result: ReturnType<typeof tallyElectoralVotes> | null = null;
  let extra = 0;
  let turn = 1;
  for (; turn <= maxTurns; turn++) {
    state = { ...state, turn };
    state.electionScheduled = rollElection(state, rng);
    const plans: Record<string, ReturnType<typeof buildPlan>['pending']> = {};
    state.players.forEach((p, i) => {
      if (p.eliminated) return;
      plans[p.id] = buildPlan(state, p.id, seats[i].strategy(state, p.id, rng)).pending;
      stops += new Set(plans[p.id].map((m) => m.kind + m.targetId)).size; turns++;
    });
    const out = resolveTurn(state, plans);
    state = out.state;
    clashes += out.report.clashedStates.length + out.report.clashedNational.length;
    const { evByPlayer } = tallyElectoralVotes(state);
    history.push(evByPlayer);
    const sorted = Object.entries(evByPlayer).sort((a, b) => b[1] - a[1]);
    leaders.push(sorted.length > 1 && sorted[0][1] === sorted[1][1] ? leaders[leaders.length - 1] ?? null : sorted[0][0]);
    if (state.electionScheduled) {
      const outcome = resolveElection(state);
      if (outcome.type === 'winner') { result = outcome.result; break; }
      extra++;
      state = outcome.nextState ?? { ...state, hungColleges: state.hungColleges + 1 };
      if (state.players.filter((p) => !p.eliminated).length === 1) break;
    }
  }
  const timedOut = !result;
  const final = result ?? fullCount(state);
  const winner = final.winner!;
  const rounds = Math.min(turn, maxTurns);
  let last = 0;
  for (let i = 1; i < leaders.length; i++) if (leaders[i] !== leaders[i - 1] && leaders[i - 1]) last = i + 1;
  const ev = Object.values(final.evByPlayer).sort((a, b) => b - a);
  const swing = (i: number) => (i < 1 ? 0 : Math.max(0, ...Object.keys(history[i]).map((id) => (history[i][id] ?? 0) - (history[i - 1][id] ?? 0))));
  return {
    winner: seats[Number(winner.slice(1))].label, winnerSeat: Number(winner.slice(1)), rounds, timedOut, extra,
    outright: extra === 0 && !timedOut && (final.stages?.length ?? 1) === 1 && (final.evByPlayer[winner] ?? 0) >= 270,
    decidedBy: final.decidedBy ?? 'majority', tiebreak: final.tiebreak,
    lastLead: last / rounds, comeback: leaders[Math.floor((rounds * 2) / 3) - 1] !== winner,
    margin: ev[0] - (ev[1] ?? 0), unclaimed: 538 - ev.reduce((a, b) => a + b, 0), clashes,
    secured: ALL_STATES.filter((s) => state.securedBy[s.id]).length,
    stops: stops / Math.max(1, turns),
    lateSwing: Math.max(swing(history.length - 1), swing(history.length - 2)),
  };
}
