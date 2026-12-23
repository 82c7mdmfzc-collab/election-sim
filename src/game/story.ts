/**
 * story.ts: turns engine results into what the player should be told, in order
 * (pure, testable). Used by the round recap, election night and the results page.
 */
import { holdAt } from './rules';
import { ALL_STATES, STATE_MAP } from './statesData';
import type { CountStage, ElectoralResult, GameState, PlayerId, RoundBooks, RoundRecord, StateId, TurnEvent, TurnReport } from './types';

export type Beat =
  | { kind: 'ability'; playerId: PlayerId; states: StateId[] }
  | { kind: 'clash'; playerIds: PlayerId[]; states: StateId[]; networks: string[]; refund: number }
  | { kind: 'blocked'; playerId: PlayerId; byId: PlayerId; states: StateId[] }
  | { kind: 'flip'; playerId: PlayerId; states: StateId[]; ev: number; from: Record<StateId, PlayerId | null> }
  | { kind: 'secure'; playerId: PlayerId; states: StateId[]; networks: string[] }
  | { kind: 'coalition'; playerId: PlayerId | null; lostBy: PlayerId | null; groups: string[]; /** Rules 3, from the round's own events ($1k). */ forfeited?: number; lostPay?: number; newPay?: number }
  | { kind: 'headline'; playerId: PlayerId; states: StateId[]; amount: number };

export const MAX_BEATS = 5;

function eventsOf(report: TurnReport): readonly TurnEvent[] {
  if (report.events) return report.events;
  // A pre-2.0 match has no event list; its report still names the big moments.
  return [
    ...report.newlySecured.map((s): TurnEvent => ({ type: 'secure', playerId: s.playerId, targetId: s.targetId, national: s.kind === 'national' })),
    ...report.clashedStates.map((id): TurnEvent => ({ type: 'clash', targetId: id, national: false, playerIds: [], refund: 0, lost: 0 })),
  ];
}

/** The few moments worth showing, most important kept, in the order they happen. */
export function roundBeats(report: TurnReport, me: PlayerId | null): Beat[] {
  const beats: { beat: Beat; weight: number }[] = [];
  const evs = (ids: StateId[]) => ids.reduce((a, id) => a + (STATE_MAP[id]?.electoralVotes ?? 0), 0);
  const events = eventsOf(report);

  for (const e of events) if (e.type === 'ability') beats.push({ beat: { kind: 'ability', playerId: e.playerId, states: e.targetId ? [e.targetId] : [] }, weight: 90 });

  const clashes = events.filter((e): e is Extract<TurnEvent, { type: 'clash' }> => e.type === 'clash');
  if (clashes.length) {
    const mine = clashes.filter((c) => !me || c.playerIds.includes(me));
    const shown = mine.length ? mine : clashes;
    const states = shown.filter((c) => !c.national).map((c) => c.targetId);
    beats.push({
      beat: { kind: 'clash', playerIds: [...new Set(shown.flatMap((c) => c.playerIds))], states, networks: shown.filter((c) => c.national).map((c) => c.targetId), refund: shown.reduce((a, c) => a + c.refund, 0) },
      weight: mine.length ? 60 + evs(states) : 12,
    });
  }
  const blocked = new Map<string, Extract<Beat, { kind: 'blocked' }>>();
  for (const e of events) {
    if (e.type !== 'blocked') continue;
    const k = `${e.playerId}:${e.byId}`;
    const b = blocked.get(k) ?? { kind: 'blocked', playerId: e.playerId, byId: e.byId, states: [] };
    b.states.push(e.targetId);
    blocked.set(k, b);
  }
  for (const b of blocked.values()) beats.push({ beat: b, weight: 65 });

  const flips = new Map<PlayerId, Extract<Beat, { kind: 'flip' }>>();
  for (const e of events) {
    if (e.type !== 'flip') continue;
    const b = flips.get(e.to) ?? { kind: 'flip', playerId: e.to, states: [], ev: 0, from: {} };
    b.states.push(e.targetId); b.ev += e.ev; b.from[e.targetId] = e.from;
    flips.set(e.to, b);
  }
  for (const b of flips.values()) beats.push({ beat: b, weight: 50 + b.ev + (b.playerId === me ? 20 : 0) });

  const secured = new Map<PlayerId, Extract<Beat, { kind: 'secure' }>>();
  for (const e of events) {
    if (e.type !== 'secure') continue;
    const b = secured.get(e.playerId) ?? { kind: 'secure', playerId: e.playerId, states: [], networks: [] };
    (e.national ? b.networks : b.states).push(e.targetId);
    secured.set(e.playerId, b);
  }
  for (const b of secured.values()) beats.push({ beat: b, weight: 45 + evs(b.states) * 2 });

  const groups = new Map<string, Extract<Beat, { kind: 'coalition' }>>();
  for (const e of events) {
    if (e.type !== 'coalition') continue;
    const k = `${e.to}:${e.from}`;
    const b = groups.get(k) ?? { kind: 'coalition', playerId: e.to, lostBy: e.from, groups: [] };
    b.groups.push(e.groupId);
    if (e.forfeited != null) {
      b.forfeited = (b.forfeited ?? 0) + e.forfeited;
      b.lostPay = (b.lostPay ?? 0) + (e.lostPay ?? 0);
      b.newPay = (b.newPay ?? 0) + (e.newPay ?? 0);
    }
    groups.set(k, b);
  }
  for (const b of groups.values()) beats.push({ beat: b, weight: (b.playerId === me || b.lostBy === me ? 58 : 24) + b.groups.length * 4 + (b.lostBy === me && b.forfeited ? 25 : 0) });
  for (const e of events) if (e.type === 'headline') beats.push({ beat: { kind: 'headline', playerId: e.playerId, states: [e.targetId], amount: e.amount }, weight: 40 });

  const keep = new Set([...beats].sort((a, b) => b.weight - a.weight).slice(0, MAX_BEATS));
  return beats.filter((b) => keep.has(b)).map((b) => b.beat);
}

// ── Election night ───────────────────────────────────────────────────────────

export type Call =
  | { kind: 'secured'; states: StateId[] }
  | { kind: 'batch'; states: StateId[] }
  | { kind: 'close'; states: [StateId]; margin: number; deciding: boolean }
  /** Last place drops out and its states move to each state's next choice. */
  | { kind: 'transfer'; out: PlayerId; states: StateId[] };

/** One step of the night plus the running map after it. */
export interface NightStep { call: Call; leaders: Record<StateId, PlayerId | null>; ev: Record<PlayerId, number>; ms: number }

const CLOSE_CALLS = 5;

/**
 * Order the count so the suspense is real: secured states, then safe ones from
 * east to west, then the closest races, ending on the state that crosses the line
 * (or that one and whatever was still out)
 * whenever the night is close enough to have one.
 */
export function nightScript(state: Pick<GameState, 'rungs' | 'securedBy' | 'players'>, result: ElectoralResult, longitude: (id: StateId) => number, line = 270): NightStep[] {
  const stages: readonly CountStage[] = result.stages?.length ? result.stages : [{ evByPlayer: result.evByPlayer, stateLeaders: result.stateLeaders }];
  const leaders: Record<StateId, PlayerId | null> = {};
  const ev: Record<PlayerId, number> = Object.fromEntries(state.players.map((p) => [p.id, 0]));
  const steps: NightStep[] = [];
  const take = (call: Call, map: Record<StateId, PlayerId | null>, ms: number) => {
    for (const id of call.states) {
      const votes = STATE_MAP[id].electoralVotes;
      const was = leaders[id], now = map[id];
      if (was) ev[was] -= votes;
      if (now) ev[now] += votes;
      leaders[id] = now;
    }
    steps.push({ call, leaders: { ...leaders }, ev: { ...ev }, ms });
  };

  const first = stages[0].stateLeaders;
  const margin = (id: StateId) => {
    const row = Object.values(state.rungs[id] ?? {}).sort((a, b) => b - a);
    return (row[0] ?? 0) - (row[1] ?? 0);
  };
  const awarded = ALL_STATES.map((s) => s.id).filter((id) => first[id]);
  const secured = awarded.filter((id) => state.securedBy[id]);
  const open = awarded.filter((id) => !state.securedBy[id]);
  // Hold back the winner's closest states until the line is crossed on the last call.
  const winner = stages.length === 1 ? result.winner : null;
  const contested = open.filter((id) => Object.values(state.rungs[id] ?? {}).filter((n) => n > 0).length > 1);
  const rank = (list: StateId[]) => [...list].sort((a, b) => margin(a) - margin(b) || STATE_MAP[b].electoralVotes - STATE_MAP[a].electoralVotes);
  const finale: StateId[] = [];
  /** Already decided by the time they report. */
  const rest: StateId[] = [];
  if (winner) {
    let without = stages[0].evByPlayer[winner] ?? 0;
    for (const id of rank(contested.filter((x) => first[x] === winner)).slice(0, 3)) {
      if (without < line) break;
      finale.push(id); without -= STATE_MAP[id].electoralVotes;
    }
    if (without >= line) finale.length = 0; // a landslide: do not pretend otherwise
    // Biggest last, so the line is crossed as late as the numbers honestly allow.
    finale.sort((a, b) => STATE_MAP[a].electoralVotes - STATE_MAP[b].electoralVotes);
    let run = without;
    const at = finale.findIndex((id) => (run += STATE_MAP[id].electoralVotes) >= line);
    rest.push(...finale.splice(at + 1));
  }
  const close = rank(contested.filter((id) => !finale.includes(id) && !rest.includes(id) && margin(id) <= 1)).slice(0, CLOSE_CALLS - finale.length).reverse();
  const slow = [...close, ...finale];
  const safe = open.filter((id) => !slow.includes(id) && !rest.includes(id)).sort((a, b) => longitude(b) - longitude(a));

  if (secured.length) take({ kind: 'secured', states: secured }, first, 1500);
  const waves = Math.min(4, Math.max(1, Math.ceil(safe.length / 9)));
  for (let i = 0; i < waves; i++) {
    const part = safe.slice(Math.floor((i * safe.length) / waves), Math.floor(((i + 1) * safe.length) / waves));
    if (part.length) take({ kind: 'batch', states: part }, first, 950);
  }
  slow.forEach((id, i) => {
    const deciding = i === slow.length - 1 && finale.length > 0;
    take({ kind: 'close', states: [id], margin: margin(id), deciding }, first, deciding ? 2300 : 1300);
  });
  if (rest.length) take({ kind: 'batch', states: rest }, first, 950);
  for (let i = 1; i < stages.length; i++) {
    const out = stages[i - 1].eliminated;
    if (!out) continue;
    const moved = ALL_STATES.map((s) => s.id).filter((id) => stages[i].stateLeaders[id] !== leaders[id]);
    take({ kind: 'transfer', out, states: moved }, stages[i].stateLeaders, 2600);
  }
  return steps;
}

// ── Afterwards ───────────────────────────────────────────────────────────────

export interface Lesson { title: string; text: string; states?: StateId[] }

/** Index of the last round the winner did not lead outright, by the totals the board showed. -1 if they always led. */
function lastBehind(history: readonly RoundRecord[], winner: PlayerId): number {
  let at = -1;
  history.forEach((h, i) => {
    const votes = h.held ?? h.ev; const mine = votes[winner] ?? 0;
    if (Object.entries(votes).some(([id, v]) => id !== winner && v >= mine)) at = i;
  });
  return at;
}

/** Round in which the winner went ahead for good, or null if there was none before the count. */
export function turningPoint(history: readonly RoundRecord[], winner: PlayerId): RoundRecord | null {
  const at = lastBehind(history, winner);
  return at < 0 ? null : history[at + 1] ?? null;
}

/** Each campaign's money over the whole race, or null for older rules that kept no books. */
export function booksTotal(history: readonly RoundRecord[]): Record<PlayerId, RoundBooks> | null {
  const out: Record<PlayerId, RoundBooks> = {};
  for (const h of history) for (const [id, b] of Object.entries(h.books ?? {})) {
    const sum = out[id] ?? (out[id] = { spent: 0, base: 0, coalition: 0, network: 0, wasted: 0, forfeited: 0 });
    for (const k of Object.keys(sum) as (keyof RoundBooks)[]) sum[k] += b[k] ?? 0;
  }
  return Object.keys(out).length ? out : null;
}

/** The winner's narrowest states that together were worth the whole margin over the line. Empty when it took more than three. */
export function decisiveStates(state: Pick<GameState, 'rungs' | 'securedBy'>, result: ElectoralResult, line = 270): StateId[] {
  const w = result.winner;
  if (!w || result.decidedBy === 'transfer') return [];
  const lead = (id: StateId) => { const row = Object.entries(state.rungs[id] ?? {}); return (state.rungs[id]?.[w] ?? 0) - Math.max(0, ...row.filter(([p]) => p !== w).map(([, n]) => n)); };
  const contested = ALL_STATES.filter((s) => result.stateLeaders[s.id] === w && state.securedBy[s.id] !== w && Object.values(state.rungs[s.id] ?? {}).filter((n) => n > 0).length > 1)
    .sort((a, b) => lead(a.id) - lead(b.id) || b.electoralVotes - a.electoralVotes);
  let votes = result.evByPlayer[w] ?? 0;
  const out: StateId[] = [];
  for (const s of contested) { if (votes < line || out.length === 3) break; out.push(s.id); votes -= s.electoralVotes; }
  return votes < line ? out : [];
}

/** Two or three plain reasons for the result, written to the player reading them. */
export function lessons(state: GameState, result: ElectoralResult, me: PlayerId): Lesson[] {
  const out: Lesson[] = [];
  const winner = result.winner;
  const name = (id: PlayerId) => (id === me ? 'You' : state.players.find((p) => p.id === id)?.name ?? 'A rival');
  const history = state.history ?? [];
  const biggest = (ids: StateId[]) => [...ids].sort((a, b) => STATE_MAP[b].electoralVotes - STATE_MAP[a].electoralVotes);
  if (winner && history.length) {
    const turn = turningPoint(history, winner);
    if (turn) {
      const took = biggest(turn.flips.filter(([, p]) => p === winner).map(([s]) => s)).slice(0, 2);
      out.push({ title: `Turning point: round ${turn.round}`, text: took.length ? `${name(winner)} moved ahead in ${took.map((s) => STATE_MAP[s].name).join(' and ')} and led the race from then on.` : `${name(winner)} moved ahead and stayed there.`, states: took });
    } else if (lastBehind(history, winner) < 0) out.push({ title: 'Never behind', text: `${name(winner)} led from the first round.` });
    else if (result.decidedBy === 'tiebreak') out.push({ title: 'Level to the end', text: 'Nothing separated the leaders, so it went to a tiebreak.' });
    else out.push({ title: 'Won on the night', text: `${name(winner)} did not lead when the count began. ${result.decidedBy === 'transfer' ? 'States passed on from campaigns that dropped out made the difference.' : 'States nobody held made the difference.'}` });
  }
  const close = decisiveStates(state, result, state.modifiers?.winThreshold ?? 270);
  if (close.length) out.push({ title: 'Decided by', text: `${close.map((s) => STATE_MAP[s].name).join(', ')}. Without ${close.length > 1 ? 'them' : 'it'}, no majority.`, states: close });
  const books = booksTotal(history);
  if (books && winner) {
    const lead = Object.keys(books).sort((a, b) => books[b].coalition - books[a].coalition)[0];
    if (books[lead].coalition > 0) out.push({ title: 'The money', text: `${name(lead)} earned $${Math.round(books[lead].coalition).toLocaleString('en-US')}k from coalitions, the most of anyone.${lead !== me && books[me] ? ` You earned $${Math.round(books[me].coalition).toLocaleString('en-US')}k.` : ''}${(books[me]?.forfeited ?? 0) > 0 ? ` You lost $${Math.round(books[me].forfeited)}k in reserves.` : ''}` });
  }
  if (winner && winner !== me) {
    // The states that slipped away by the least, biggest first.
    const lost = ALL_STATES.filter((s) => {
      const row = state.rungs[s.id] ?? {};
      const mine = row[me] ?? 0;
      return mine > 0 && result.stateLeaders[s.id] && result.stateLeaders[s.id] !== me && !state.securedBy[s.id] && (row[result.stateLeaders[s.id]!] ?? 0) - mine <= 1;
    }).sort((a, b) => b.electoralVotes - a.electoralVotes).slice(0, 2);
    if (lost.length) out.push({ title: 'So close', text: `One or two more influence in ${lost.map((s) => s.name).join(' or ')} would have been worth ${lost.reduce((a, s) => a + s.electoralVotes, 0)} votes.`, states: lost.map((s) => s.id) });
    const idle = state.players.find((p) => p.id === me);
    if (idle && idle.nationalCash > 200) out.push({ title: 'Money left over', text: `You finished with $${Math.round(idle.nationalCash)}k unspent. Cash wins nothing on Election Day.` });
  } else if (winner === me) {
    const held = biggest(ALL_STATES.filter((s) => state.securedBy[s.id] === me).map((s) => s.id));
    if (held.length) out.push({ title: 'Locked in', text: `Securing ${held.slice(0, 2).map((s) => STATE_MAP[s].name).join(' and ')} meant ${held.reduce((a, s) => a + STATE_MAP[s].electoralVotes, 0)} votes nobody could take back.`, states: held });
  }
  const flipsOf: Record<StateId, number> = {};
  for (const h of history) for (const [s] of h.flips) flipsOf[s] = (flipsOf[s] ?? 0) + 1;
  const hot = Object.entries(flipsOf).sort((a, b) => b[1] - a[1] || STATE_MAP[b[0]].electoralVotes - STATE_MAP[a[0]].electoralVotes)[0];
  if (hot && hot[1] >= 3) out.push({ title: `Battleground: ${STATE_MAP[hot[0]].name}`, text: `It changed hands ${hot[1]} times.`, states: [hot[0]] });
  return out.slice(0, books ? 5 : 3);
}

export const isCarried = (state: Pick<GameState, 'rungs' | 'rulesVersion' | 'mode' | 'rulesOverride' | 'headlines'>, id: StateId, p: PlayerId) => (state.rungs[id]?.[p] ?? 0) >= holdAt(state, STATE_MAP[id]);
