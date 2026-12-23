/**
 * The command rail: one fixed column that always shows money and Commit, with the
 * middle swapping between the plan, a state, coalitions, networks and campaigns.
 * Nothing ever covers the map.
 */
import { Emblem } from '../ui/Emblem';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ARCHETYPES, abilityOf } from '../game/abilities';
import { CANDIDATE_MAP, groupImageUrl } from '../game/candidates';
import {
  NATIONAL_BONUS_MIN_RUNGS, NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUPS_BY_STATE, STATE_GROUP_MAP,
  groupDisplayName, minRungsForDominance,
} from '../game/config';
import { bestAffinityForState, calcStateCost, groupDominanceProgress, maxBuyableThisTurn } from '../game/engine';
import { planModifiers, quoteMove } from '../game/plan';
import type { Headline } from '../game/headlines';
import { personalityOf } from '../game/personalities';
import { roundsToElection, rulesFor, secureAt } from '../game/rules';
import { STATE_MAP } from '../game/statesData';
import { useElectoralResult, useGameStore, usePlayerColors } from '../game/store';
import type { PendingPurchase, PlanKind, PlayerState } from '../game/types';
import type { TurnTimerState } from '../game/useTurnTimer';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { HelpButton } from '../components/HelpButton';
import { MusicVolumeBar, SfxVolumeBar } from '../components/MuteButton';
import { Portrait } from '../components/Portrait';
import { CloseIcon, UndoIcon, StarIcon } from '../components/icons';
import { brightOf, inkOf, money } from '../ui/ink';
import { reasonText } from './reasons';
import { useCanPlan, useFunds, usePlan } from './useBoard';

export type RailView =
  | { kind: 'plan' } | { kind: 'state'; id: string } | { kind: 'coalitions'; id?: string }
  | { kind: 'networks' } | { kind: 'player'; id: string } | { kind: 'ability' } | { kind: 'menu' };

const first = (name: string) => name.split(' ').slice(-1)[0];

function Head({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children?: ReactNode }) {
  return (
    <div className="rl-head">
      <div className="rl-title"><strong>{title}</strong>{sub && <span>{sub}</span>}</div>
      {children}
      <button type="button" className="rl-x" onClick={onClose} aria-label="Back to plan"><CloseIcon size={18} /></button>
    </div>
  );
}

/** Repeats while held, so ten influence is one long press rather than ten taps. */
function HoldButton({ onStep, disabled, className, children, label }: { onStep: () => boolean; disabled?: boolean; className: string; children: ReactNode; label: string }) {
  const timer = useRef<number>(0);
  const stepRef = useRef(onStep);
  useEffect(() => { stepRef.current = onStep; });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const loop = (wait: number) => { timer.current = window.setTimeout(() => { held.current = true; if (stepRef.current()) loop(150); }, wait); };
  return (
    <button type="button" className={className} disabled={disabled} aria-label={label}
      onPointerDown={() => { held.current = false; loop(420); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onClick={() => { stop(); if (!held.current) onStep(); held.current = false; }}>
      {children}
    </button>
  );
}

function useMove() {
  const allocate = useGameStore((s) => s.allocate);
  return (kind: PlanKind, id: string, n: number): boolean => {
    const r = allocate(kind, id, n);
    if (r.ok) { AudioManager.play('buy'); haptic(n > 1 ? 'medium' : 'light'); } else { haptic('warning'); }
    return r.ok;
  };
}

// ── State ────────────────────────────────────────────────────────────────────

function StateView({ id, me, onClose, onCoalition }: { id: string; me: PlayerState; onClose: () => void; onCoalition: (id: string) => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const can = useCanPlan();
  const move = useMove();
  const s = STATE_MAP[id];
  const top = secureAt(store, s);
  const carry = minRungsForDominance(id, s.electoralVotes);
  const row = store.rungs[id] ?? {};
  const have = row[me.id] ?? 0;
  const planned = plan.reduce((a, p) => (p.kind === 'state' && p.targetId === id ? a + p.rungs : a), 0);
  const at = have + planned;
  const rivals = store.players.filter((p) => !p.eliminated && p.id !== me.id).sort((a, b) => (row[b.id] ?? 0) - (row[a.id] ?? 0));
  const best = rivals[0] ? row[rivals[0].id] ?? 0 : 0;
  const owner = store.securedBy[id];
  const working = { ...me, nationalCash: funds.cash, groupWallets: funds.reserves };
  const quote = (n: number) => quoteMove(store, working, plan, { kind: 'state', targetId: id, rungs: n });

  const goals: { key: string; label: string; to: number }[] = [];
  const add = (key: string, label: string, to: number) => {
    const same = goals.find((g) => g.to === to);
    if (same) { if (same.key !== 'one') same.label = `${same.label} + ${label.toLowerCase()}`; else goals.push({ key, label, to }); } else if (to > at) goals.push({ key, label, to });
  };
  if (best > 0 && at <= best) add('lead', 'Take lead', best + 1);
  if (at < carry) add('carry', 'Carry', carry);
  add('secure', 'Secure', top);
  goals.sort((a, b) => a.to - b.to);
  const mods = planModifiers(store, me.id, plan, id);
  // A first visit is capped. Offer the cap itself instead of goals that cannot be bought yet.
  const cap = have === 0 ? maxBuyableThisTurn(0, top, { ...mods, shortLadder: rulesFor(store).shortLadder }, id) : top - have;
  const capped = have + cap < top;
  if (capped) {
    for (let i = goals.length - 1; i >= 0; i--) if (goals[i].to > have + cap) goals.splice(i, 1);
    if (at < have + cap && !goals.some((g) => g.to === have + cap)) goals.push({ key: 'cap', label: 'First visit max', to: have + cap });
  }
  const one = quote(1);
  const price = (n: number) => calcStateCost(id, s.baseCampaignCost, at, n, bestAffinityForState(me, id), mods);
  const threat = rivals.find((p) => (row[p.id] ?? 0) > 0 && (row[p.id] ?? 0) >= at - 3);
  const threatCost = threat ? calcStateCost(id, s.baseCampaignCost, row[threat.id], Math.max(1, at + 1 - row[threat.id]), bestAffinityForState(threat, id), mods) : 0;
  const groups = STATE_GROUPS_BY_STATE[id] ?? [];
  const reserve = groups.reduce((a, g) => a + (funds.reserves[g] ?? 0), 0);
  const drawn = plan.filter((p) => p.kind === 'state' && p.targetId === id).reduce((a, p) => ({ total: a.total + p.cost, cash: a.cash + p.walletDraw.reduce((b, d) => b + (d.wallet === 'NATIONAL' ? d.amount : 0), 0) }), { total: 0, cash: 0 });

  return (
    <div className="rl-body rl-state">
      <Head title={s.name} sub={<><b>{s.electoralVotes}</b> votes</>} onClose={onClose} />
      <div className="tk" aria-label={`Influence out of ${top}`}>
        {[me, ...rivals].map((p) => {
          const n = row[p.id] ?? 0, mine = p.id === me.id;
          return (
            <div key={p.id} className={`tk-row${mine ? ' is-me' : ''}`} style={{ ['--ink' as string]: inkOf(colors[p.id]?.id ?? 'blue'), ['--bright' as string]: brightOf(colors[p.id]?.id ?? 'blue') }}>
              <span className="tk-name">{mine ? 'You' : first(p.name)}</span>
              <span className="tk-pips">
                {Array.from({ length: top }, (_, i) => (
                  <i key={i} className={`${i < n ? 'on' : mine && i < at ? 'plan' : ''}${i === carry - 1 ? ' carry' : ''}`} />
                ))}
              </span>
              <span className="tk-n">{mine ? at : n}</span>
            </div>
          );
        })}
      </div>
      {owner
        ? <p className="rl-note rl-note--brass"><StarIcon size={14} /> Secured by {owner === me.id ? 'you' : store.players.find((p) => p.id === owner)?.name}. It cannot change hands.</p>
        : (
          <>
            <div className="acts">
              <HoldButton className="act act--one" disabled={!can || !one.ok} onStep={() => move('state', id, 1)} label={`Add one influence in ${s.name}${one.ok ? ` for ${money(one.purchase.cost)}` : ''}`}>
                <span>+1</span><small>{one.ok || one.reason.startsWith('Insufficient') ? money(price(1)) : at >= top ? 'Full' : 'Next round'}</small>
              </HoldButton>
              {planned > 0
                ? <button type="button" className="act act--undo" disabled={!can} onClick={() => { AudioManager.play('quit'); haptic('selection'); store.retractLastAllocation('state', id); }}><span><UndoIcon size={18} /></span><small>Undo</small></button>
                : <span className="act act--ghost" aria-hidden />}
              {goals.slice(0, 2).map((g) => {
                const q = quote(g.to - at);
                return (
                  <button key={g.key} type="button" className={`act act--goal act--${g.key}`} disabled={!can || !q.ok} onClick={() => move('state', id, g.to - at)}>
                    <span>{g.label}</span><small>{`+${g.to - at} · ${money(price(g.to - at))}`}</small>
                  </button>
                );
              })}
            </div>
            <p className="rl-note">
              {capped && !drawn.total && <>First visit: up to {cap}. </>}
              {drawn.total > 0
                ? <>Paying {money(drawn.total)}{drawn.total > drawn.cash && <>, {money(drawn.total - drawn.cash)} of it from Reserves</>}</>
                : threat ? null : reserve > 0 ? <>{money(reserve)} in Reserves can be spent here</> : best === 0 && at === 0 ? <>Nobody is here yet</> : null}
              {threat && <span className="rl-risk">{drawn.total > 0 ? '. ' : ''}{first(threat.name)} can pass you for {money(threatCost)}</span>}
            </p>
          </>
        )}
      <div className="rl-chips">
        {groups.map((g) => <button key={g} type="button" onClick={() => onCoalition(g)}>{groupDisplayName(STATE_GROUP_MAP[g])}</button>)}
      </div>
    </div>
  );
}

// ── Coalitions and networks ──────────────────────────────────────────────────

function Bars({ values, need, colors }: { values: [string, number][]; need: number; colors: ReturnType<typeof usePlayerColors> }) {
  return (
    <span className="bars">
      {values.map(([id, v]) => <i key={id} style={{ width: `${Math.min(100, (v / need) * 100)}%`, background: inkOf(colors[id]?.id ?? 'blue') }} />)}
    </span>
  );
}

function CoalitionsView({ focus, me, onFocus, onClose }: { focus?: string; me: PlayerState; onFocus: (id?: string) => void; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const funds = useFunds(me);
  const mult = rulesFor(store).coalitionMult;
  const live = store.players.filter((p) => !p.eliminated);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }); }, [focus]);
  return (
    <div className="rl-body">
      <Head title="Coalitions" sub="Carry most of the votes to earn every round" onClose={onClose} />
      <div className="rl-scroll">
        {STATE_GROUPS.map((g) => {
          const { evByPlayer, totalEV } = groupDominanceProgress(g, store.rungs, store.reachSeq, live);
          const need = Math.floor(totalEV / 2) + 1;
          const holder = store.stateGroupDominance[g.id];
          const on = focus === g.id;
          const pay = Math.round(g.bonusPayout * mult * (1 + (me.payoutModifiers[g.id] ?? 0)));
          return (
            <button key={g.id} type="button" ref={on ? ref : undefined} className={`grp${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => { AudioManager.play('click'); onFocus(on ? undefined : g.id); }}>
              <img src={groupImageUrl('state', g.id)} alt="" loading="lazy" />
              <span className="grp-name">{groupDisplayName(g)}</span>
              <span className="grp-pay">{money(pay)}</span>
              <Bars values={live.map((p) => [p.id, evByPlayer[p.id] ?? 0])} need={need} colors={colors} />
              <span className="grp-sub">
                {holder ? <em style={{ color: brightOf(colors[holder]?.id ?? 'blue') }}>{holder === me.id ? 'You hold it' : `${first(store.players.find((p) => p.id === holder)?.name ?? '')} holds it`}</em> : `${evByPlayer[me.id] ?? 0} of ${need} votes`}
                {(funds.reserves[g.id] ?? 0) > 0 && <b>{money(funds.reserves[g.id])} reserve</b>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function NetworksView({ me, onClose }: { me: PlayerState; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const can = useCanPlan();
  const move = useMove();
  const mult = rulesFor(store).networkMult;
  const live = store.players.filter((p) => !p.eliminated);
  const working = { ...me, nationalCash: funds.cash, groupWallets: funds.reserves };
  return (
    <div className="rl-body">
      <Head title="Networks" sub={`Lead with ${NATIONAL_BONUS_MIN_RUNGS}+ influence for cash each round`} onClose={onClose} />
      <div className="rl-scroll">
        {NATIONAL_GROUPS.map((g) => {
          const row = store.natRungs[g.id] ?? {};
          const planned = plan.reduce((a, p) => (p.kind === 'national' && p.targetId === g.id ? a + p.rungs : a), 0);
          const q = quoteMove(store, working, plan, { kind: 'national', targetId: g.id, rungs: 1 });
          const owner = store.natSecuredBy[g.id];
          return (
            <div key={g.id} className="grp grp--net">
              <img src={groupImageUrl('national', g.id)} alt="" loading="lazy" />
              <span className="grp-name">{groupDisplayName(g)}</span>
              <span className="grp-pay">{money(Math.round(g.turnBonus * mult * (1 + (me.payoutModifiers[g.id] ?? 0))))}</span>
              <Bars values={live.map((p) => [p.id, (row[p.id] ?? 0) + (p.id === me.id ? planned : 0)])} need={g.maxRungs} colors={colors} />
              <span className="grp-sub">{owner ? <em>Secured</em> : <>You {(row[me.id] ?? 0) + planned} · best rival {Math.max(0, ...live.filter((p) => p.id !== me.id).map((p) => row[p.id] ?? 0))}</>}</span>
              {!owner && (
                <span className="grp-act">
                  {planned > 0 && <button type="button" className="mini" disabled={!can} aria-label={`Undo ${groupDisplayName(g)}`} onClick={() => { AudioManager.play('quit'); store.retractLastAllocation('national', g.id); }}><UndoIcon size={16} /></button>}
                  <HoldButton className="mini mini--add" disabled={!can || !q.ok} onStep={() => move('national', g.id, 1)} label={`Add one influence with ${groupDisplayName(g)}`}>+1 <small>{q.ok ? money(q.purchase.cost) : reasonText(q.reason)}</small></HoldButton>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── A campaign's public record ───────────────────────────────────────────────

function PlayerView({ id, me, onClose }: { id: string; me: PlayerState; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const result = useElectoralResult();
  const p = store.players.find((x) => x.id === id)!;
  const c = CANDIDATE_MAP[p.candidateId];
  const ab = abilityOf(p), used = store.abilityUsed?.[p.id];
  const held = STATE_GROUPS.filter((g) => store.stateGroupDominance[g.id] === id);
  const secured = Object.values(store.securedBy).filter((o) => o === id).length;
  const v2 = rulesFor(store).version === 2;
  return (
    <div className="rl-body rl-player" style={{ ['--ink' as string]: inkOf(colors[id]?.id ?? 'blue'), ['--bright' as string]: brightOf(colors[id]?.id ?? 'blue') }}>
      <Head title={p.name} sub={p.isBot ? `${personalityOf(p.candidateId).name} · ${p.botDifficulty}` : id === me.id ? 'Your campaign' : 'Rival campaign'} onClose={onClose} />
      <div className="rl-scroll">
        <div className="pv-top">
          <Portrait className="pv-face" src={c?.portraitUrl ?? ''} initials={c?.portrait ?? ''} name="" />
          <dl><dt>Votes</dt><dd>{result.evByPlayer[id] ?? 0}</dd><dt>Secured</dt><dd>{secured}</dd><dt>Cash</dt><dd>{money(p.nationalCash)}</dd></dl>
        </div>
        {p.isBot && <p className="rl-note">{personalityOf(p.candidateId).blurb}</p>}
        {v2 && <div className={`pv-ab${used ? ' is-used' : ''}`}><strong>{ab.name}</strong><span>{used ? 'Already used' : ARCHETYPES[ab.archetype].effect}</span>{!used && id !== me.id && <em>{ARCHETYPES[ab.archetype].counter}</em>}</div>}
        <p className="rl-note">{held.length ? <>Holds {held.map((g) => groupDisplayName(g)).join(', ')}</> : 'Holds no coalitions'}</p>
      </div>
    </div>
  );
}

// ── Plan ─────────────────────────────────────────────────────────────────────

function AbilityCard({ me, onArm, armed }: { me: PlayerState; onArm: () => void; armed: boolean }) {
  const store = useGameStore();
  const can = useCanPlan();
  const plan = usePlan(me.id);
  if (!rulesFor(store).abilities) return null;
  const ab = abilityOf(me);
  const used = store.abilityUsed?.[me.id];
  const planned = plan.find((p) => p.kind === 'ability');
  if (used) return null;
  return (
    <button type="button" className={`abil${planned ? ' is-planned' : ''}${armed ? ' is-armed' : ''}`} disabled={!can}
      onClick={() => { if (planned) { AudioManager.play('quit'); store.cancelAllocation('ability', planned.targetId); } else { AudioManager.play('click'); onArm(); } }}>
      <Emblem id={me.candidateId} />
      <span><strong>{ab.name}</strong><small>{planned ? `${planned.targetId ? STATE_MAP[planned.targetId].name : 'Planned'}. Tap to cancel` : armed ? 'Choose a state on the map' : 'Once per campaign'}</small></span>
    </button>
  );
}

function AbilityView({ me, onClose, onUse }: { me: PlayerState; onClose: () => void; onUse: () => void }) {
  const ab = abilityOf(me), a = ARCHETYPES[ab.archetype];
  return (
    <div className="rl-body rl-ability">
      <Head title={ab.name} sub={a.label} onClose={onClose} />
      <Emblem id={me.candidateId} big />
      <p className="rl-lede">{a.effect}</p>
      <p className="rl-note">You can use this once in the whole campaign.</p>
      {a.target === 'state'
        ? <p className="rl-pick">Tap a state on the map</p>
        : <button type="button" className="act act--goal act--wide" onClick={onUse}><span>Use this round</span></button>}
    </div>
  );
}

/** Asks once before throwing the round's moves away. Any new move resets the question. */
function ClearPlan({ onClear }: { onClear: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <button type="button" className={`plan-clear${asking ? ' is-asking' : ''}`} onBlur={() => setAsking(false)}
      onClick={() => { AudioManager.play(asking ? 'quit' : 'click'); if (asking) onClear(); else setAsking(true); }}>
      {asking ? 'Tap again to clear' : 'Clear plan'}
    </button>
  );
}

function PlanView({ me, armed, setView, onState, news, live }: { news: Headline | null; live: boolean; me: PlayerState; armed: boolean; setView: (v: RailView) => void; onState: (id: string) => void }) {
  const store = useGameStore();
  const plan = usePlan(me.id);
  const can = useCanPlan();
  const rows = new Map<string, { kind: PlanKind; id: string; n: number; cost: number }>();
  for (const p of plan) {
    if (p.kind === 'ability') continue;
    const k = `${p.kind}:${p.targetId}`;
    const r = rows.get(k) ?? { kind: p.kind, id: p.targetId, n: 0, cost: 0 };
    r.n += p.rungs; r.cost += p.cost; rows.set(k, r);
  }
  return (
    <div className={`rl-body rl-plan${rows.size ? ' has-plan' : ''}`}>
      <nav className="tabs">
        <button type="button" onClick={() => setView({ kind: 'coalitions' })}><i className="ic ic--coal" aria-hidden />Coalitions</button>
        <button type="button" onClick={() => setView({ kind: 'networks' })}><i className="ic ic--net" aria-hidden />Networks</button>
      </nav>
      <AbilityCard me={me} armed={armed} onArm={() => setView({ kind: 'ability' })} />
      {news && (
        <button type="button" className={`news${live ? ' is-live' : ''}`} onClick={() => (news.kind === 'debate' ? onState(news.targetId) : setView({ kind: 'coalitions', id: news.targetId }))}>
          <b>{live ? 'This round' : 'Next round'}</b>{news.short}
        </button>
      )}
      <div className="rl-scroll plan">
        {rows.size === 0
          ? <p className="plan-empty">{can ? <>Tap a state<br />to campaign there</> : 'No moves this round'}</p>
          : [...rows.values()].map((r) => (
            <div key={`${r.kind}${r.id}`} className="plan-row">
              <button type="button" className="plan-main" onClick={() => (r.kind === 'state' ? onState(r.id) : setView({ kind: 'networks' }))}>
                <b>+{r.n}</b><span>{r.kind === 'state' ? STATE_MAP[r.id].name : groupDisplayName(NATIONAL_GROUPS.find((g) => g.id === r.id)!)}</span><small>{money(r.cost)}</small>
              </button>
              {can && <button type="button" className="plan-x" aria-label={`Remove ${r.id} from the plan`} onClick={() => { AudioManager.play('quit'); store.cancelAllocation(r.kind, r.id); }}><CloseIcon size={14} /></button>}
            </div>
          ))}
        {can && rows.size > 1 && <ClearPlan key={plan.length} onClear={() => store.clearPlan()} />}
      </div>
    </div>
  );
}

// ── Commit ───────────────────────────────────────────────────────────────────

function Commit({ me, plan, unspent, timer }: { me: PlayerState; plan: PendingPurchase[]; unspent: number; timer: TurnTimerState }) {
  const can = useCanPlan();
  const submitTurn = useGameStore((s) => s.submitTurn);
  const left = useGameStore((s) => roundsToElection(s));
  const online = useGameStore((s) => s.multiplayerMode === 'online');
  const [ask, setAsk] = useState(false);
  const spent = plan.reduce((a, p) => a + p.cost, 0);
  // Ask once when most of the money is still in the bank. Otherwise one tap.
  const wasteful = plan.length === 0 || unspent > spent;
  useEffect(() => { if (!ask) return; const t = window.setTimeout(() => setAsk(false), 3200); return () => window.clearTimeout(t); }, [ask]);
  if (!can) return <div className="commit is-done" role="status"><span className="commit-stamp">Committed</span><small>{online ? 'Waiting for the others' : 'Rivals are deciding'}</small></div>;
  function go() {
    if (wasteful && !ask) { haptic('warning'); setAsk(true); return; }
    AudioManager.play('confirm'); haptic('heavy');
    submitTurn();
  }
  return (
    <button type="button" className={`commit${plan.length ? ' is-ready' : ''}${ask ? ' is-asking' : ''}${timer.isUrgent ? ' is-urgent' : ''}`} onClick={go} data-player={me.id}>
      <span>{ask ? (left === 1 ? 'Last round. Sure?' : 'Commit anyway?') : 'Commit'}</span>
      <small>{ask ? `${money(unspent)} unspent` : timer.display ? timer.display : plan.length ? money(spent) : 'Nothing planned'}</small>
    </button>
  );
}

export interface MenuActions { onHome: () => void; onAbandon: () => void; onNewGame: () => void }

function MenuView({ onClose, onHome, onAbandon, onNewGame }: MenuActions & { onClose: () => void }) {
  const online = useGameStore((s) => s.multiplayerMode === 'online');
  return (
    <div className="rl-body rl-menu">
      <Head title="Menu" onClose={onClose} />
      <div className="rl-scroll">
        {!online && <button type="button" className="menu-btn menu-btn--main" onClick={onHome}>Save and leave</button>}
        <SfxVolumeBar /><MusicVolumeBar />
        <HelpButton />
        {!online && <button type="button" className="menu-btn" onClick={onNewGame}>New campaign</button>}
        <button type="button" className="menu-btn menu-btn--warn" onClick={onAbandon}>{online ? 'Leave and forfeit' : 'Concede this campaign'}</button>
      </div>
    </div>
  );
}

export function Rail({ me, view, setView, timer, news, live, menu }: { menu: MenuActions; news: Headline | null; live: boolean; me: PlayerState; view: RailView; setView: (v: RailView) => void; timer: TurnTimerState }) {
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const cash = useAnimatedNumber(funds.cash, 220);
  const reserves = funds.total - funds.cash;
  const turn = useGameStore((s) => s.turn);
  const move = useMove();
  const home = () => { AudioManager.play('click'); setView({ kind: 'plan' }); };
  return (
    <aside className="rl" aria-label="Campaign desk">
      <button type="button" className="till" onClick={() => setView({ kind: 'coalitions' })} aria-label={`${money(funds.cash)} cash, ${money(reserves)} in coalition reserves`}>
        <span><small>Cash</small><strong>{money(cash)}</strong></span>
        <span className={reserves ? '' : 'is-none'}><small>Reserves</small><strong>{money(reserves)}</strong></span>
      </button>
      {view.kind === 'plan' && <PlanView news={news} live={live} me={me} armed={false} setView={setView} onState={(id) => setView({ kind: 'state', id })} />}
      {view.kind === 'state' && <StateView key={view.id} id={view.id} me={me} onClose={home} onCoalition={(id) => setView({ kind: 'coalitions', id })} />}
      {view.kind === 'coalitions' && <CoalitionsView focus={view.id} me={me} onFocus={(id) => setView({ kind: 'coalitions', id })} onClose={home} />}
      {view.kind === 'networks' && <NetworksView me={me} onClose={home} />}
      {view.kind === 'player' && <PlayerView id={view.id} me={me} onClose={home} />}
      {view.kind === 'ability' && <AbilityView me={me} onClose={home} onUse={() => { if (move('ability', '', 0)) setView({ kind: 'plan' }); }} />}
      {view.kind === 'menu' && <MenuView onClose={home} {...menu} />}
      {view.kind !== 'menu' && <Commit key={`${turn}${me.id}`} me={me} plan={plan} unspent={funds.cash} timer={timer} />}
    </aside>
  );
}
