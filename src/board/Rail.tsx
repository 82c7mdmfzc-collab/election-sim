/**
 * The rail: one fixed column that always shows money and End Turn, with the middle
 * swapping between the plan, a state, coalitions, networks, finances and campaigns.
 * Nothing in it ever covers the map.
 */
import { useEffect, useRef, useState } from 'react';
import { abilityOf, archetypeFor } from '../game/abilities';
import { incomeForecast, notices, type Notice } from '../game/advice';
import { CANDIDATE_MAP } from '../game/candidates';
import { NATIONAL_GROUPS, STATE_GROUPS, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import type { Headline } from '../game/headlines';
import { personalityOf } from '../game/personalities';
import { electionOutlook, roundsToElection, rulesFor } from '../game/rules';
import { STATE_MAP } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import type { PendingPurchase, PlanKind, PlayerState } from '../game/types';
import type { TurnTimerState } from '../game/useTurnTimer';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { HelpButton } from '../components/HelpButton';
import { MusicVolumeBar, SfxVolumeBar } from '../components/MuteButton';
import { Portrait } from '../components/Portrait';
import { BoltIcon, BreakIcon, CloseIcon, CoalitionIcon, FinanceIcon, NetworkIcon, ShieldIcon, TargetIcon } from '../components/icons';
import { headOf } from '../ui/cast';
import { inkVars, money } from '../ui/ink';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { CoalitionsPanel, FinancePanel, NetworksPanel } from './MoneyPanels';
import { StatePanel } from './StatePanel';
import type { Tip } from './useGuide';
import { lastName, nameOf, useCanPlan, useFunds, useMove, usePlan, useRace } from './useBoard';
import { Head, type Go, type RailView } from './parts';

export type { RailView } from './parts';

// ── A campaign's public record ───────────────────────────────────────────────

function CampaignPanel({ id, me, go, onClose }: { id: string; me: PlayerState; go: Go; onClose: () => void }) {
  const store = useGameStore();
  const colors = usePlayerColors();
  const race = useRace();
  const p = store.players.find((x) => x.id === id)!;
  const c = CANDIDATE_MAP[p.candidateId];
  const rules = rulesFor(store);
  const ab = abilityOf(p), used = store.abilityUsed?.[p.id];
  const income = incomeForecast(store, id);
  const held = STATE_GROUPS.filter((g) => store.stateGroupDominance[g.id] === id);
  return (
    <div className="rl-body" style={inkVars(colors[id]?.id)}>
      <Head title={p.name} sub={p.isBot ? `${personalityOf(p.candidateId).name} · ${p.botDifficulty}` : id === me.id ? 'Your campaign' : 'Rival campaign'} onClose={onClose} />
      <div className="rl-scroll fin">
        <div className="pv-top">
          <Portrait className="pv-face" src={headOf(p.candidateId)} initials={c?.portrait ?? ''} name="" />
          <dl><div><dt>Held</dt><dd>{race[id].held}</dd></div><div><dt>Secured</dt><dd>{race[id].secured}</dd></div><div><dt>Cash</dt><dd>{money(p.nationalCash)}</dd></div><div><dt>Income</dt><dd>{money(income.total)}</dd></div></dl>
        </div>
        <h4>Coalitions</h4>
        {held.length ? <ul>{held.map((g) => (
          <li key={g.id}><button type="button" onClick={() => go({ kind: 'coalitions', id: g.id })}><span>{groupDisplayName(g)}<small>{(p.groupWallets[g.id] ?? 0) > 0 ? `${money(p.groupWallets[g.id])} unspent` : 'Nothing unspent'}</small></span><b>{money(income.coalitions[g.id] ?? 0)}</b></button></li>
        ))}</ul> : <p className="rl-note">None yet</p>}
        {Object.keys(income.networks).length > 0 && <><h4>Networks</h4><ul>{Object.entries(income.networks).map(([g, n]) => <li key={g}><span>{groupDisplayName(NATIONAL_GROUPS.find((x) => x.id === g)!)}</span><b>{money(n)}</b></li>)}</ul></>}
        {rules.abilities && <><h4>{ab.name}</h4><p className="rl-note">{used ? 'Already used.' : archetypeFor(ab.archetype, rules.version).effect}</p></>}
      </div>
    </div>
  );
}

// ── The election ─────────────────────────────────────────────────────────────

function ElectionPanel({ go, onClose }: { go: Go; onClose: () => void }) {
  const store = useGameStore();
  const look = electionOutlook(store)!;
  return (
    <div className="rl-body">
      <Head title="The election" sub={look.live ? 'Every state is claimed' : `${look.entered} of 51 states claimed`} onClose={onClose} />
      <div className="rl-scroll fin">
        <p className="rl-note">{look.live
          ? `At the start of each round there is a ${Math.round(look.chance * 100)}% chance the election is called. Everyone then gets one final round.`
          : `Once any campaign has influence in every state, each new round has a ${Math.round(look.chance * 100)}% chance of being the last.`}</p>
        <p className="rl-note">If a campaign secures 270 votes, the next round is the last. Round {look.limit} is the latest it can end.</p>
        {look.untouched.length > 0 && <><h4>Untouched</h4><div className="st-list">{[...look.untouched].sort((a, b) => STATE_MAP[b].electoralVotes - STATE_MAP[a].electoralVotes).map((id) => <button key={id} type="button" onClick={() => go({ kind: 'state', id })}>{STATE_MAP[id].name}<b>{STATE_MAP[id].electoralVotes}</b></button>)}</div></>}
      </div>
    </div>
  );
}

// ── Plan ─────────────────────────────────────────────────────────────────────

const NOTICE_ICON = { defend: ShieldIcon, win: TargetIcon, break: BreakIcon };
function NoticeRow({ n, me, go }: { n: Notice; me: PlayerState; go: Go }) {
  const players = useGameStore((s) => s.players);
  const I = NOTICE_ICON[n.kind];
  const name = groupDisplayName(STATE_GROUP_MAP[n.groupId]);
  const sub = n.kind === 'win' ? `${money(n.route.cost)} to win. Pays ${money(n.pay)}`
    : n.kind === 'break' ? `${money(n.route.cost)} to break ${lastName(nameOf(n.rival, me.id, players))}’s ${money(n.pay)}`
    : `${nameOf(n.rival, me.id, players)} can break it for ${money(n.route.cost)}`;
  return (
    <button type="button" className={`notice notice--${n.kind}`} onClick={() => go({ kind: 'coalitions', id: n.groupId })}>
      <I size={18} /><span><strong>{n.kind === 'defend' ? `Defend ${name}` : name}</strong><small>{sub}</small></span>
    </button>
  );
}

function AbilityRow({ me, go }: { me: PlayerState; go: Go }) {
  const store = useGameStore();
  const can = useCanPlan();
  const plan = usePlan(me.id);
  if (!rulesFor(store).abilities || store.abilityUsed?.[me.id]) return null;
  const planned = plan.find((p) => p.kind === 'ability');
  return (
    <button type="button" className={`abil${planned ? ' is-planned' : ''}`} disabled={!can}
      onClick={() => { if (planned) { AudioManager.play('quit'); store.cancelAllocation('ability', planned.targetId); } else go({ kind: 'ability' }); }}>
      <BoltIcon size={15} /><span>{abilityOf(me).name}</span><small>{planned ? `${planned.targetId ? STATE_MAP[planned.targetId].id : 'On'}. Cancel` : 'Once'}</small>
    </button>
  );
}

function AbilityPanel({ me, onClose, onUse }: { me: PlayerState; onClose: () => void; onUse: () => void }) {
  const version = useGameStore((s) => s.rulesVersion);
  const ab = abilityOf(me), a = archetypeFor(ab.archetype, version);
  return (
    <div className="rl-body">
      <Head title={ab.name} sub="Once per campaign" onClose={onClose} />
      <p className="rl-lede">{a.effect}</p>
      {a.target === 'state' ? <p className="rl-pick">Choose a state on the map</p> : <button type="button" className="act act--goal act--wide" onClick={onUse}><span>Use this round</span></button>}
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

function PlanPanel({ me, go, news, live, quiet }: { news: Headline | null; live: boolean; me: PlayerState; go: Go; quiet: boolean }) {
  const store = useGameStore();
  const plan = usePlan(me.id);
  const can = useCanPlan();
  const v3 = rulesFor(store).version === 3;
  const rows = new Map<string, { kind: PlanKind; id: string; n: number; cost: number }>();
  for (const p of plan) {
    if (p.kind === 'ability') continue;
    const k = `${p.kind}:${p.targetId}`;
    const r = rows.get(k) ?? { kind: p.kind, id: p.targetId, n: 0, cost: 0 };
    r.n += p.rungs; r.cost += p.cost; rows.set(k, r);
  }
  const tips = v3 && !quiet && can ? notices(store, me.id, 3) : [];
  return (
    <div className="rl-body">
      <nav className="tabs" aria-label="Campaign">
        <button type="button" onClick={() => go({ kind: 'coalitions' })}><CoalitionIcon size={19} />Coalitions</button>
        <button type="button" onClick={() => go({ kind: 'networks' })}><NetworkIcon size={19} />Networks</button>
        <button type="button" onClick={() => go({ kind: 'money' })}><FinanceIcon size={19} />Finances</button>
      </nav>
      {news && (
        <button type="button" className={`news${live ? ' is-live' : ''}`} onClick={() => go(news.kind === 'debate' ? { kind: 'state', id: news.targetId } : { kind: 'coalitions', id: news.targetId })}>
          <b>{live ? 'This round' : 'Next round'}</b>{news.short}
        </button>
      )}
      <div className="rl-scroll">
        {[...rows.values()].map((r) => (
          <div key={`${r.kind}${r.id}`} className="plan-row">
            <button type="button" className="plan-main" onClick={() => go(r.kind === 'state' ? { kind: 'state', id: r.id } : { kind: 'networks' })}>
              <b>+{r.n}</b><span>{r.kind === 'state' ? STATE_MAP[r.id].name : groupDisplayName(NATIONAL_GROUPS.find((g) => g.id === r.id)!)}</span><small>{money(r.cost)}</small>
            </button>
            {can && <button type="button" className="plan-x" aria-label={`Remove ${r.id} from the plan`} onClick={() => { AudioManager.play('quit'); store.cancelAllocation(r.kind, r.id); }}><CloseIcon size={14} /></button>}
          </div>
        ))}
        {can && rows.size > 1 && <ClearPlan key={plan.length} onClear={() => store.clearPlan()} />}
        {rows.size === 0 && !quiet && <p className="plan-empty">{can ? 'Tap a state to campaign there.' : 'No moves this round.'}</p>}
        {tips.length > 0 && rows.size < 3 && <div className="notices">{tips.slice(0, 3 - rows.size).map((n) => <NoticeRow key={n.groupId} n={n} me={me} go={go} />)}</div>}
      </div>
      <AbilityRow me={me} go={go} />
    </div>
  );
}

// ── End turn ─────────────────────────────────────────────────────────────────

const ARM_MS = 400;
function EndTurn({ me, plan, unspent, timer }: { me: PlayerState; plan: PendingPurchase[]; unspent: number; timer: TurnTimerState }) {
  const can = useCanPlan();
  const submitTurn = useGameStore((s) => s.submitTurn);
  const last = useGameStore((s) => roundsToElection(s) === 1);
  const online = useGameStore((s) => s.multiplayerMode === 'online');
  const [ask, setAsk] = useState(false);
  const askedAt = useRef(0);
  const spent = plan.reduce((a, p) => a + p.cost, 0);
  // Ask once when nothing is planned, or when most of the money would sit idle.
  const wasteful = plan.length === 0 || unspent > spent * 2 || (last && unspent > spent);
  useEffect(() => { if (!ask) return; const t = window.setTimeout(() => setAsk(false), 3500); return () => window.clearTimeout(t); }, [ask]);
  if (!can) return <div className="commit is-done" role="status"><span>Turn ended</span><small>{online ? 'Waiting for the others' : 'Rivals are deciding'}</small></div>;
  function press() {
    if (wasteful && !ask) { haptic('warning'); askedAt.current = Date.now(); setAsk(true); return; }
    // A double tap must not answer its own question.
    if (ask && Date.now() - askedAt.current < ARM_MS) return;
    AudioManager.play('confirm'); haptic('heavy');
    submitTurn();
  }
  return (
    <button type="button" className={`commit${plan.length ? ' is-ready' : ''}${ask ? ' is-asking' : ''}${timer.isUrgent ? ' is-urgent' : ''}`} onClick={press} data-player={me.id}>
      <span>{ask ? (plan.length ? 'End anyway?' : 'Spend nothing?') : last ? 'Final turn' : 'End turn'}</span>
      <small>{ask ? `${money(unspent)} unspent` : timer.display ? timer.display : plan.length ? `${money(spent)} planned` : 'Nothing planned'}</small>
    </button>
  );
}

export interface MenuActions { onHome: () => void; onAbandon: () => void; onNewGame: () => void }

function MenuPanel({ onClose, onHome, onAbandon, onNewGame }: MenuActions & { onClose: () => void }) {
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

function TipCard({ tip, onNext, onOff }: { tip: Tip; onNext: () => void; onOff: () => void }) {
  return (
    <div className="tip" role="status" key={tip.id}>
      <p><strong>{tip.title}</strong> {tip.text}</p>
      <div><button type="button" onClick={onNext}>Got it</button><button type="button" onClick={onOff}>Turn off tips</button></div>
    </div>
  );
}

export function Rail({ me, view, setView, timer, news, live, menu, tip, onTip, onTipsOff }: { tip: Tip | null; onTip: () => void; onTipsOff: () => void; menu: MenuActions; news: Headline | null; live: boolean; me: PlayerState; view: RailView; setView: Go; timer: TurnTimerState }) {
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const cash = useAnimatedNumber(funds.cash, 220);
  const reserves = funds.total - funds.cash;
  const turn = useGameStore((s) => s.turn);
  const move = useMove();
  const close = () => { AudioManager.play('click'); setView({ kind: 'plan' }); };
  return (
    <aside className="rl" aria-label="Campaign desk">
      <button type="button" className="till" onClick={() => setView({ kind: 'money' })} aria-label={`${money(funds.cash)} cash and ${money(reserves)} in coalition reserves left. Open finances`}>
        <span><small>Cash</small><strong>{money(cash)}</strong></span>
        <span className={reserves ? '' : 'is-none'}><small>Reserves</small><strong>{money(reserves)}</strong></span>
      </button>
      {tip && view.kind !== 'menu' && <TipCard tip={tip} onNext={onTip} onOff={onTipsOff} />}
      {view.kind === 'plan' && <PlanPanel news={news} live={live} me={me} go={setView} quiet={!!tip} />}
      {view.kind === 'state' && <StatePanel key={view.id} id={view.id} me={me} onClose={close} go={setView} />}
      {view.kind === 'coalitions' && <CoalitionsPanel focus={view.id} me={me} go={setView} onClose={close} />}
      {view.kind === 'networks' && <NetworksPanel me={me} onClose={close} />}
      {view.kind === 'money' && <FinancePanel me={me} go={setView} onClose={close} />}
      {view.kind === 'election' && <ElectionPanel go={setView} onClose={close} />}
      {view.kind === 'player' && <CampaignPanel id={view.id} me={me} go={setView} onClose={close} />}
      {view.kind === 'ability' && <AbilityPanel me={me} onClose={close} onUse={() => { if (move('ability', '', 0)) setView({ kind: 'plan' }); }} />}
      {view.kind === 'menu' && <MenuPanel onClose={close} {...menu} />}
      {view.kind !== 'menu' && <EndTurn key={`${turn}${me.id}`} me={me} plan={plan} unspent={funds.cash} timer={timer} />}
    </aside>
  );
}
