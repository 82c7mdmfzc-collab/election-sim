/** The live board: map, race bar and command rail. */
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../game/store';
import { STATE_GROUP_MAP } from '../game/config';
import type { TurnTimerState } from '../game/useTurnTimer';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { notifyInfo } from '../utils/toast';
import type { PendingPurchase } from '../game/types';
import { MapView } from './MapView';
import { EmblemStamp } from '../ui/Emblem';
import { RecapRail } from './Recap';
import { useRecap } from './useRecap';
import { GuideCard } from './Guide';
import { useGuide } from './useGuide';
import { RaceBar } from './RaceBar';
import { reasonText } from './reasons';
import { Rail, type MenuActions, type RailView } from './Rail';
import { useCanPlan, useFunds, useHeadlines, usePlan, useTiles, useViewer } from './useBoard';

const HOME: RailView = { kind: 'plan' };

/** Results of the round that just resolved, on the same map. */
function RecapBoard({ menu }: { menu: MenuActions }) {
  const me = useViewer();
  const live = useTiles(NO_PLAN, null);
  const recap = useRecap(me, live);
  const confirm = useGameStore((s) => s.confirmResolution);
  const guest = useGameStore((s) => s.multiplayerMode === 'online' && s.localPlayerId !== s.hostPlayerId);
  return (
    <div className="bd bd--recap" onClick={recap.done ? undefined : recap.skip}>
      <RaceBar me={me.id} onPlayer={() => {}} onMenu={menu.onHome} />
      <main className="bd-map"><MapView tiles={recap.tiles}>{recap.stamp && <EmblemStamp key={recap.at} {...recap.stamp} />}</MapView></main>
      <RecapRail me={me} {...recap} waiting={guest} onNext={() => { AudioManager.play('click'); confirm(); }} />
    </div>
  );
}
const NO_PLAN: PendingPurchase[] = [];

export function Board(props: { timer: TurnTimerState; menu: MenuActions }) {
  const phase = useGameStore((s) => s.phase);
  const turn = useGameStore((s) => s.turn);
  return phase === 'RESOLUTION' ? <RecapBoard key={turn} menu={props.menu} /> : <PlanBoard {...props} />;
}

function PlanBoard({ timer, menu }: { timer: TurnTimerState; menu: MenuActions }) {
  const me = useViewer();
  const plan = usePlan(me.id);
  const can = useCanPlan();
  const turn = useGameStore((s) => s.turn);
  const allocate = useGameStore((s) => s.allocate);
  const [view, setView] = useState<RailView>(HOME);
  const { now, next } = useHeadlines();
  // A new round or a new person at the table starts from the plan.
  const [seat, setSeat] = useState(`${turn}${me.id}`);
  if (seat !== `${turn}${me.id}`) { setSeat(`${turn}${me.id}`); setView(HOME); }

  const group = view.kind === 'coalitions' ? view.id : undefined;
  const { tip, close: closeTips } = useGuide(me.id, view, useFunds(me).cash);
  const highlight = useMemo(() => (group ? new Set(STATE_GROUP_MAP[group]?.members) : null), [group]);
  const news = now ?? next;
  const board = useTiles(plan, highlight, news);
  const point = tip?.states?.[0];
  const tiles = useMemo(() => (point ? { ...board, [point]: { ...board[point], news: true } } : board), [board, point]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setView(HOME);
      // Keyboard players carry on from the state they were looking at.
      if (view.kind === 'state') document.querySelector<SVGGElement>(`.mv-s[data-state="${view.id}"]`)?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  function tap(id: string | null) {
    if (view.kind === 'ability' && id) {
      const r = allocate('ability', id, 0);
      if (r.ok) { AudioManager.play('confirm'); haptic('success'); setView({ kind: 'state', id }); } else { haptic('warning'); notifyInfo(reasonText(r.reason)); }
      return;
    }
    if (!id) return setView(HOME);
    AudioManager.play('click');
    haptic('selection');
    setView(view.kind === 'state' && view.id === id ? HOME : { kind: 'state', id });
  }

  return (
    <div className={`bd${can ? '' : ' is-locked'}${view.kind === 'ability' ? ' is-aiming' : ''}`} data-guide={tip?.id}>
      <RaceBar me={me.id} onPlayer={(id) => { AudioManager.play('click'); setView({ kind: 'player', id }); }} onMenu={() => { AudioManager.play('click'); setView(view.kind === 'menu' ? HOME : { kind: 'menu' }); }} />
      <main className="bd-map">
        <MapView tiles={tiles} selected={view.kind === 'state' ? view.id : null} onSelect={tap} />
        {tip && <GuideCard tip={tip} onClose={closeTips} />}
      </main>
      <Rail me={me} view={view} setView={(v) => { if (v.kind !== 'plan') AudioManager.play('click'); setView(v); }} timer={timer} menu={menu} news={news} live={!!now} />
    </div>
  );
}

