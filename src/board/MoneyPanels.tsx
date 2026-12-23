/** Coalitions, networks and finances: where money comes from, where it can go and who can stop it. */
import { useEffect, useRef } from 'react';
import { NATIONAL_BONUS_MIN_RUNGS, NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import { incomeForecast, routeToBreak, routeToWin, standing, type Route } from '../game/advice';
import { quoteMove } from '../game/plan';
import { rulesFor } from '../game/rules';
import { STATE_MAP } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import type { PlayerState } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { UndoIcon } from '../components/icons';
import { inkVars, money } from '../ui/ink';
import { reasonText } from './reasons';
import { nameOf, useCanPlan, useFunds, useMove, usePlan } from './useBoard';
import { Head, HoldButton, NetIcon, type Go } from './parts';

function Bars({ rows, need, colors }: { rows: [string, number][]; need: number; colors: ReturnType<typeof usePlayerColors> }) {
  const full = Math.max(need, ...rows.map((r) => r[1]));
  return (
    <span className="bars" style={{ ['--need' as string]: `${(need / full) * 100}%` }}>
      {rows.map(([id, v]) => <i key={id} style={{ ...inkVars(colors[id]?.id), width: `${(v / full) * 100}%` }} />)}
    </span>
  );
}

function RouteList({ route, go }: { route: Route; go: Go }) {
  return (
    <span className="route">
      {route.steps.map((s) => <button key={s.id} type="button" onClick={() => go({ kind: 'state', id: s.id })}><b>{STATE_MAP[s.id].name}</b> +{s.add}<small>{money(s.cost)}</small></button>)}
    </span>
  );
}

/** Everything public about one coalition: what it pays, how to win it, and how to break it. */
function CoalitionDetail({ id, me, go }: { id: string; me: PlayerState; go: Go }) {
  const store = useGameStore();
  const st = standing(store, id, me);
  const who = (x: string | null) => nameOf(x, me.id, store.players);
  const reserve = st.owner ? store.players.find((p) => p.id === st.owner)?.groupWallets[id] ?? 0 : 0;
  const mine = st.owner === me.id;
  const win = mine ? null : routeToWin(store, id, me);
  const cut = st.owner && !mine ? routeToBreak(store, id, me) : null;
  const danger = mine ? store.players.filter((p) => !p.eliminated && p.id !== me.id).map((p) => ({ p, r: routeToBreak(store, id, p) })).filter((x) => x.r).sort((a, b) => a.r!.cost - b.r!.cost)[0] : null;
  return (
    <div className="grp-more">
      <p>{mine ? <>Pays you <b>{money(st.pay)}</b> a round, to spend in these states.</> : <>Would pay you <b>{money(st.pay)}</b> a round. Hold {st.need} of {st.total} votes, more than anyone else.</>}</p>
      {mine && danger && <><h4>Weakest point</h4><p>{who(danger.p.id)} could break it for {money(danger.r!.cost)}. {reserve > 0 ? <b className="is-risk">{money(reserve)} unspent would be lost.</b> : 'No reserve at risk.'}</p><RouteList route={danger.r!} go={go} /></>}
      {mine && !danger && <p>No rival can break it now.</p>}
      {win && win.steps.length > 0 && <><h4>Win it · {money(win.cost)}</h4><RouteList route={win} go={go} /></>}
      {!mine && !win && <p>You can no longer win this one.</p>}
      {cut && cut.steps.length > 0 && <><h4>Break it · {money(cut.cost)}</h4><RouteList route={cut} go={go} />{reserve > 0 && <p>{who(st.owner)} would lose <b>{money(reserve)}</b> unspent.</p>}</>}
    </div>
  );
}

export function CoalitionsPanel({ focus, me, go, onClose }: { focus?: string; me: PlayerState; go: Go; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const live = store.players.filter((p) => !p.eliminated);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }); }, [focus]);
  const all = STATE_GROUPS.map((g) => ({ g, st: standing(store, g.id, me) }));
  // Yours first, then the ones you are closest to.
  const rank = (x: (typeof all)[number]) => (x.st.owner === me.id ? 2 : 0) + Math.min(1, (x.st.votes[me.id] ?? 0) / x.st.need);
  const order = store.turn > 1 ? [...all].sort((a, b) => rank(b) - rank(a)) : all;
  return (
    <div className="rl-body">
      <Head title="Coalitions" sub={`Over ${Math.round(rulesFor(store).coalitionShare * 100)}% of votes, and the most`} onClose={onClose} />
      <div className="rl-scroll">
        {order.map(({ g, st }) => {
          const on = focus === g.id;
          return (
            <div key={g.id} ref={on ? ref : undefined} className={`grp-wrap${on ? ' is-on' : ''}`}>
              <button type="button" className="grp" aria-expanded={on} onClick={() => { AudioManager.play('click'); go({ kind: 'coalitions', id: on ? undefined : g.id }); }}>
                <span className="grp-name">{groupDisplayName(g)}</span>
                <span className="grp-pay">{money(st.pay)}</span>
                <Bars rows={live.map((p) => [p.id, st.votes[p.id] ?? 0])} need={st.need} colors={colors} />
                <span className="grp-sub" style={st.owner ? inkVars(colors[st.owner]?.id) : undefined}>
                  {st.owner ? <em>{st.owner === me.id ? 'Yours' : nameOf(st.owner, me.id, store.players)}</em> : `You ${st.votes[me.id] ?? 0} of ${st.need}`}
                  {st.owner === me.id && (me.groupWallets[g.id] ?? 0) > 0 && <b>{money(me.groupWallets[g.id])} reserve</b>}
                </span>
              </button>
              {on && <CoalitionDetail id={g.id} me={me} go={go} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function NetworksPanel({ me, onClose }: { me: PlayerState; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const can = useCanPlan();
  const move = useMove();
  const mult = rulesFor(store).networkMult * (store.modifiers?.nationalBonusMult ?? 1);
  const live = store.players.filter((p) => !p.eliminated);
  const working = { ...me, nationalCash: funds.cash, groupWallets: funds.reserves };
  return (
    <div className="rl-body">
      <Head title="Networks" sub={`Lead with ${NATIONAL_BONUS_MIN_RUNGS} or more for cash every round`} onClose={onClose} />
      <div className="rl-scroll">
        {NATIONAL_GROUPS.map((g) => {
          const row = store.natRungs[g.id] ?? {};
          const planned = plan.reduce((a, p) => (p.kind === 'national' && p.targetId === g.id ? a + p.rungs : a), 0);
          const q = quoteMove(store, working, plan, { kind: 'national', targetId: g.id, rungs: 1 });
          const owner = store.natSecuredBy[g.id];
          const n = (row[me.id] ?? 0) + planned;
          return (
            <div key={g.id} className="grp grp--net">
              <NetIcon id={g.id} />
              <span className="grp-name">{groupDisplayName(g)}</span>
              <span className="grp-pay">{money(Math.round(g.turnBonus * mult * (1 + (me.payoutModifiers[g.id] ?? 0))))}</span>
              <Bars rows={live.map((p) => [p.id, (row[p.id] ?? 0) + (p.id === me.id ? planned : 0)])} need={NATIONAL_BONUS_MIN_RUNGS} colors={colors} />
              <span className="grp-sub">{owner ? <em style={inkVars(colors[owner]?.id)}>{owner === me.id ? 'Yours for good' : `${nameOf(owner, me.id, store.players)}, for good`}</em> : <>You {n} · best rival {Math.max(0, ...live.filter((p) => p.id !== me.id).map((p) => row[p.id] ?? 0))}</>}</span>
              {!owner && (
                <span className="grp-act">
                  {planned > 0 && <button type="button" className="mini" disabled={!can} aria-label={`Undo ${groupDisplayName(g)}`} onClick={() => { AudioManager.play('quit'); store.retractLastAllocation('national', g.id); }}><UndoIcon size={16} /></button>}
                  <HoldButton className="mini mini--add" disabled={!can || !q.ok} onStep={() => move('national', g.id, 1)} label={`Add one influence with ${groupDisplayName(g)}`}>{q.ok ? <>+1 <small>{money(q.purchase.cost)}</small></> : <small>{reasonText(q.reason)}</small>}</HoldButton>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The whole budget on one page. */
export function FinancePanel({ me, go, onClose }: { me: PlayerState; go: Go; onClose: () => void }) {
  const store = useGameStore();
  const funds = useFunds(me);
  const plan = usePlan(me.id);
  const next = incomeForecast(store, me.id);
  const spent = plan.reduce((a, p) => a + p.cost, 0);
  const reserves = Object.entries(funds.reserves).filter(([, n]) => n > 0);
  const row = (label: string, n: number, cls = '', sub?: string) => <li className={cls} key={label}><span>{label}{sub && <small>{sub}</small>}</span><b>{money(n)}</b></li>;
  const last = store.history?.[store.history.length - 1]?.books?.[me.id];
  return (
    <div className="rl-body">
      <Head title="Finances" sub={`Planned ${money(spent)}`} onClose={onClose} />
      <div className="rl-scroll fin">
        <h4>To spend now</h4>
        <ul>
          {row('Cash', funds.cash, '', 'Anywhere')}
          {reserves.map(([g, n]) => (
            <li key={g}><button type="button" onClick={() => go({ kind: 'coalitions', id: g })}><span>{groupDisplayName(STATE_GROUP_MAP[g])}<small>Its states only</small></span><b>{money(n)}</b></button></li>
          ))}
          {row('Left after this plan', funds.total, 'is-sum')}
        </ul>
        {reserves.length > 0 && <p className="rl-note">Lose a coalition and its unspent reserve goes with it. Spend these first.</p>}
        <h4>Next round, as things stand</h4>
        <ul>
          {row('Fundraising', next.base)}
          {Object.entries(next.coalitions).map(([g, n]) => row(groupDisplayName(STATE_GROUP_MAP[g]), n, '', 'Reserve'))}
          {Object.entries(next.networks).map(([g, n]) => row(groupDisplayName(NATIONAL_GROUPS.find((x) => x.id === g)!), n, '', 'Cash'))}
          {row('Income', next.total, 'is-sum')}
        </ul>
        {last && (last.wasted > 0 || last.forfeited > 0) && <p className="rl-note rl-risk">Last round {last.wasted > 0 ? `${money(last.wasted)} went on collisions` : ''}{last.wasted > 0 && last.forfeited > 0 ? ' and ' : ''}{last.forfeited > 0 ? `${money(last.forfeited)} in reserves was lost` : ''}.</p>}
      </div>
    </div>
  );
}
