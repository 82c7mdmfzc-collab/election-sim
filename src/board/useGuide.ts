/** Shows the first campaign's tips in the rail. The words and the choosing live in game/onboarding.ts. */
import { useEffect, useState } from 'react';
import { nextTip, type Tip } from '../game/onboarding';
import { useGameStore } from '../game/store';
import { track } from '../utils/analytics';
import { getTipsSeen, isGuidedOnboardingDone, markGuidedOnboardingDone, markTipSeen } from '../utils/localPrefs';
import { usePlan, useFunds } from './useBoard';
import type { RailView } from './parts';
import type { PlayerState } from '../game/types';

export type { Tip } from '../game/onboarding';

export function useGuide(me: PlayerState, view: RailView): { tip: Tip | null; next: () => void; close: () => void } {
  const store = useGameStore();
  const plan = usePlan(me.id);
  const funds = useFunds(me);
  const [off, setOff] = useState(() => isGuidedOnboardingDone());
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(getTipsSeen()));
  /** After round one a tip stays for its round, and the next waits for the next round. */
  const [shown, setShown] = useState<{ turn: number; tip: Tip | null }>({ turn: 0, tip: null });
  const on = store.isOpeningCampaign && !off;
  const open = on && store.phase === 'PLANNING';
  let tip: Tip | null = null;
  if (open) {
    const fresh = () => nextTip(store, me, { view: view.kind, viewing: 'id' in view ? view.id : undefined, plan, cash: funds.cash, reserves: funds.reserves, last: store.lastTurnReport }, seen);
    if (store.turn === 1) tip = fresh();
    else if (shown.turn === store.turn) tip = shown.tip;
    else { tip = fresh(); setShown({ turn: store.turn, tip }); if (tip) setSeen(new Set([...seen, tip.id])); }
  }
  const id = tip?.id;
  useEffect(() => { if (id) { track('guided_step_shown', { step: id }); if (store.turn > 1) markTipSeen(id); } }, [id, store.turn]);
  const next = () => { if (!id) return; markTipSeen(id); setSeen(new Set([...seen, id])); setShown({ turn: store.turn, tip: null }); };
  const close = () => { markGuidedOnboardingDone(); track('guided_onboarding_finished', { reason: 'skipped', last_step: id ?? 'none', step_index: store.turn }); setOff(true); };
  useEffect(() => { if (on && store.electionResult) markGuidedOnboardingDone(); }, [on, store.electionResult]);
  return { tip, next, close };
}
