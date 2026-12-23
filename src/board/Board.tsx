/** The live board: map, race bar and command rail. */
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../game/store';
import { STATE_GROUP_MAP } from '../game/config';
import type { TurnTimerState } from '../game/useTurnTimer';
import { AudioManager } from '../utils/audioManager';
import { haptic } from '../utils/haptics';
import { notifyInfo } from '../utils/toast';
import { MapView } from './MapView';
import { RaceBar } from './RaceBar';
import { Rail, reasonText, type MenuActions, type RailView } from './Rail';
import { useCanPlan, useHeadlines, usePlan, useTiles, useViewer } from './useBoard';

const HOME: RailView = { kind: 'plan' };

export function Board({ timer, menu }: { timer: TurnTimerState; menu: MenuActions }) {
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
  const highlight = useMemo(() => (group ? new Set(STATE_GROUP_MAP[group]?.members) : null), [group]);
  const news = now ?? next;
  const tiles = useTiles(plan, highlight, news);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setView(HOME); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
    <div className={`bd${can ? '' : ' is-locked'}${view.kind === 'ability' ? ' is-aiming' : ''}`}>
      <RaceBar me={me.id} onPlayer={(id) => { AudioManager.play('click'); setView({ kind: 'player', id }); }} onMenu={() => { AudioManager.play('click'); setView(view.kind === 'menu' ? HOME : { kind: 'menu' }); }} />
      <main className="bd-map">
        <MapView tiles={tiles} selected={view.kind === 'state' ? view.id : null} onSelect={tap} />
      </main>
      <Rail me={me} view={view} setView={(v) => { if (v.kind !== 'plan') AudioManager.play('click'); setView(v); }} timer={timer} menu={menu} news={news} live={!!now} />
    </div>
  );
}

