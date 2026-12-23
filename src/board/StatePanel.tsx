/** One state: who has it, what the next step costs, and what it does to the coalitions around it. */
import { STATE_GROUPS_BY_STATE, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import { bestAffinityForState, calcStateCost, maxBuyableThisTurn, undecidedState } from '../game/engine';
import { planModifiers, quoteMove } from '../game/plan';
import { coalitionPay, holdAt, rulesFor, secureAt } from '../game/rules';
import { costToHold, standing, swingOf } from '../game/advice';
import { STATE_MAP } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import type { PlayerState } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { KeyLockIcon, UndoIcon } from '../components/icons';
import { inkVars, money } from '../ui/ink';
import { lastName, nameOf, useCanPlan, useFunds, useMove, usePlan } from './useBoard';
import { Head, HoldButton, type Go } from './parts';

export function StatePanel({ id, me, onClose, go }: { id: string; me: PlayerState; onClose: () => void; go: Go }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const can = useCanPlan();
  const move = useMove();
  const s = STATE_MAP[id];
  const rules = rulesFor(store), v3 = rules.version === 3;
  const top = secureAt(store, s), hold = holdAt(store, s);
  const row = store.rungs[id] ?? {};
  const have = row[me.id] ?? 0;
  const mine = plan.filter((p) => p.kind === 'state' && p.targetId === id);
  const planned = mine.reduce((a, p) => a + p.rungs, 0);
  const at = have + planned;
  const live = store.players.filter((p) => !p.eliminated);
  const rivals = live.filter((p) => p.id !== me.id).sort((a, b) => (row[b.id] ?? 0) - (row[a.id] ?? 0));
  const best = rivals[0] ? row[rivals[0].id] ?? 0 : 0;
  const locked = store.securedBy[id];
  const working = { ...me, nationalCash: funds.cash, groupWallets: funds.reserves };
  const quote = (n: number) => quoteMove(store, working, plan, { kind: 'state', targetId: id, rungs: n });
  const mods = planModifiers(store, me.id, plan, id);
  const price = (n: number) => calcStateCost(id, s.baseCampaignCost, at, n, bestAffinityForState(me, id), mods);

  // Up to three targets, each a level worth reaching. Two at the same level share one button.
  const goals: { label: string; to: number }[] = [];
  const add = (label: string, to: number) => {
    if (to <= at) return;
    const same = goals.find((g) => g.to === to);
    if (same) same.label = `${same.label} + ${label.toLowerCase()}`; else goals.push({ label, to });
  };
  if (best > 0 && best < top) add('Lead', best + 1);
  if (best < hold) add(v3 ? 'Hold' : 'Carry', hold);
  add('Secure', top);
  goals.sort((a, b) => a.to - b.to);
  const cap = have === 0 ? maxBuyableThisTurn(0, top, { ...mods, shortLadder: rules.shortLadder }, id) : top - have;
  if (have + cap < top) {
    for (let i = goals.length - 1; i >= 0; i--) if (goals[i].to > have + cap) goals.splice(i, 1);
    if (at < have + cap && !goals.some((g) => g.to === have + cap)) goals.push({ label: 'First visit limit', to: have + cap });
  }
  const jumps = goals.filter((g) => g.to - at > 1);

  const paid = mine.reduce((a, p) => { a.total += p.cost; for (const d of p.walletDraw) a.by[d.wallet] = (a.by[d.wallet] ?? 0) + d.amount; return a; }, { total: 0, by: {} as Record<string, number> });
  const groups = STATE_GROUPS_BY_STATE[id] ?? [];
  const ready = groups.filter((g) => (funds.reserves[g] ?? 0) > 0);
  const owner = locked ?? live.filter((p) => (row[p.id] ?? 0) >= hold).sort((a, b) => row[b.id] - row[a.id] || (store.reachSeq[id]?.[a.id] ?? 0) - (store.reachSeq[id]?.[b.id] ?? 0))[0]?.id ?? null;
  const vote = v3 && !owner ? undecidedState(store, id, live) : null;
  // Public prices only: what the nearest rival would need to pay, never what they plan.
  const threat = owner === me.id && !locked ? rivals.map((p) => ({ p, step: costToHold({ ...store, rungs: { ...store.rungs, [id]: { ...row, [me.id]: at } } }, p, id) })).filter((x) => x.step && x.step.add > 0 && (row[x.p.id] ?? 0) > 0).sort((a, b) => a.step!.cost - b.step!.cost)[0] : null;
  const one = quote(1);
  const swing = planned && v3 ? swingOf(store, id, me, planned) : null;
  const status = locked ? <span className="st-tag"><KeyLockIcon size={13} />Secured by {nameOf(locked, me.id, store.players)}</span>
    : owner ? <>{nameOf(owner, me.id, store.players)} {owner === me.id ? 'hold' : 'holds'} it</>
    : Object.values(row).some((n) => n > 0) ? 'Undecided' : 'Untouched';

  return (
    <div className="rl-body st">
      <Head title={s.name} sub={<><b>{s.electoralVotes} votes</b> · {status}</>} onClose={onClose} />
      <div className="rl-scroll">
        <div className="tk" style={{ ['--n' as string]: top }}>
          <div className="tk-scale" aria-hidden><span style={{ left: `${(hold / top) * 100}%` }}>{v3 ? 'Hold' : 'Carry'} {hold}</span><span>Secure {top}</span></div>
          {[me, ...rivals].map((p) => {
            const n = row[p.id] ?? 0, isMe = p.id === me.id;
            return (
              <div key={p.id} className={`tk-row${isMe ? ' is-me' : ''}`} style={inkVars(colors[p.id]?.id)} aria-label={`${isMe ? 'You' : p.name}: ${n} influence${isMe && planned ? `, ${planned} planned` : ''}. ${hold} holds the state, ${top} secures it`}>
                <span className="tk-name">{isMe ? 'You' : lastName(p.name)}</span>
                <span className="tk-pips">{Array.from({ length: top }, (_, i) => <i key={i} className={`${i < n ? 'on' : isMe && i < at ? 'plan' : ''}${i === hold - 1 ? ' hold' : ''}`} />)}</span>
                <span className="tk-n">{isMe ? at : n}</span>
              </div>
            );
          })}
        </div>
        {!locked && (
          <div className={`acts${planned ? ' has-undo' : ''}${jumps.length ? '' : ' is-solo'}`}>
            <HoldButton className="act act--one" disabled={!can || !one.ok} onStep={() => move('state', id, 1)} label={`Add one influence in ${s.name}${at < top ? ` for ${money(price(1))}` : ''}`}>
              <span>+1</span><small>{at >= top ? 'Full' : at >= have + cap ? 'Limit' : money(price(1))}</small>
            </HoldButton>
            {jumps.slice(0, planned ? 1 : 2).map((g) => {
              const q = quote(g.to - at);
              return (
                <button key={g.to} type="button" className="act act--goal" disabled={!can || !q.ok} onClick={() => move('state', id, g.to - at)}>
                  <span>{g.label}</span><small>+{g.to - at} · {money(price(g.to - at))}</small>
                </button>
              );
            })}
            {planned > 0 && <button type="button" className="act act--undo" disabled={!can} aria-label="Undo the last influence" onClick={() => { AudioManager.play('quit'); haptic('selection'); store.retractLastAllocation('state', id); }}><UndoIcon size={18} /></button>}
          </div>
        )}
        {paid.total > 0
          ? <p className="rl-note">{Object.keys(paid.by).length > 1 ? `Paying ${money(paid.total)}: ` : 'Paying '}{Object.entries(paid.by).map(([w, n]) => `${money(n)} ${w === 'NATIONAL' ? 'cash' : `${groupDisplayName(STATE_GROUP_MAP[w])} reserve`}`).join(' + ')}</p>
          : !locked && ready.length > 0 && <p className="rl-note">{ready.map((g) => `${money(funds.reserves[g])} ${groupDisplayName(STATE_GROUP_MAP[g])} reserve`).join(' and ')} spends first</p>}
        {vote && vote.rows.length > 0 && (
          <p className="rl-note">If the vote were now: {vote.rows.map((r) => `${nameOf(r.id, me.id, store.players)} ${r.influence}${r.support ? ` +${r.support} coalition support` : ''}`).join(', ')}. <b>{vote.to ? `${nameOf(vote.to, me.id, store.players)} ${vote.to === me.id ? 'win' : 'wins'} it` : 'Nobody wins it'}</b></p>
        )}
        {threat && <p className="rl-note rl-risk">{lastName(threat.p.name)} could take it for {money(threat.step!.cost)}</p>}
        <div className="st-groups">
          {groups.map((g) => {
            const st = standing(store, g, me);
            const own = st.owner === me.id;
            return (
              <button key={g} type="button" className={`st-group${swing?.gains.includes(g) ? ' is-win' : swing?.breaks.includes(g) ? ' is-break' : ''}`} onClick={() => go({ kind: 'coalitions', id: g })}>
                <span>{groupDisplayName(STATE_GROUP_MAP[g])}</span>
                <small>{swing?.gains.includes(g) ? 'Your plan wins it' : swing?.breaks.includes(g) ? 'Your plan breaks it' : own ? `Yours, pays ${money(coalitionPay(store, g, me.payoutModifiers))}` : `${st.votes[me.id] ?? 0} of ${st.need} votes`}</small>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
