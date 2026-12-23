/**
 * The first campaign, taught by playing it. One short prompt at a time, moved on by
 * the player's own actions. It never blocks a tap and can be closed at any point.
 */
import { useEffect, useState } from 'react';
import { minRungsForDominance } from '../game/config';
import { roundsToElection } from '../game/rules';
import { STATE_MAP } from '../game/statesData';
import { useGameStore } from '../game/store';
import { track } from '../utils/analytics';
import { isGuidedOnboardingDone, markGuidedOnboardingDone } from '../utils/localPrefs';
import type { RailView } from './Rail';
import { usePlan } from './useBoard';

export interface Tip { id: string; title: string; text: string; states?: string[] }

/** What a new player most needs to hear right now, or nothing. */
export function useGuide(meId: string, view: RailView): { tip: Tip | null; close: () => void } {
  const store = useGameStore();
  const plan = usePlan(meId);
  const [off, setOff] = useState(() => isGuidedOnboardingDone());
  const on = store.isOpeningCampaign && !off && store.phase === 'PLANNING';
  let tip: Tip | null = null;
  if (on) {
    const planned = plan.reduce((a, p) => a + (p.kind === 'state' ? p.rungs : 0), 0);
    const inState = view.kind === 'state';
    const mine = Object.keys(STATE_MAP).filter((s) => (store.rungs[s]?.[meId] ?? 0) > 0);
    if (store.turn === 1) {
      if (!planned) tip = inState
        ? { id: 'one', title: 'Buy influence', text: 'Most influence leads the state and gets its votes. Tap +1.' }
        : { id: 'state', title: 'Win 270 electoral votes', text: 'Every state shows its votes. Start with a pale one: tap Ohio.', states: ['OH'] };
      else if (planned < 3) tip = { id: 'more', title: 'Spread out', text: 'Your rival is planning in secret too. Put influence in two or three states.' };
      else tip = { id: 'commit', title: 'Lock it in', text: 'Plans are revealed together. Tap Commit when you are ready.' };
    } else if (store.turn === 2) {
      const thin = mine.find((s) => (store.rungs[s][meId] ?? 0) < minRungsForDominance(s, STATE_MAP[s].electoralVotes));
      tip = !plan.length && thin
        ? { id: 'carry', title: 'Make it safe', text: `Carry a state and it counts toward coalitions. Go back to ${STATE_MAP[thin].name}.`, states: [thin] }
        : { id: 'commit', title: 'Matching a rival cancels out', text: 'If you both land on the same level at the top, neither moves and half the money returns.' };
    } else if (store.turn === 3 && view.kind !== 'coalitions') tip = { id: 'coalitions', title: 'Coalitions pay you', text: 'Carry most votes in a group of states and it pays you every round. Take a look.' };
    else if (store.turn === 4 && !store.abilityUsed?.[meId]) tip = { id: 'ability', title: 'Your signature move', text: 'You can use it once. Save it for when it matters.' };
    else if ((roundsToElection(store) ?? 9) <= 1) tip = { id: 'final', title: 'Election Day is close', text: 'Votes are counted when this round ends. Money left over is worth nothing.' };
  }
  const id = tip?.id;
  useEffect(() => { if (id) track('guided_step_shown', { step: id }); }, [id]);
  const close = () => { markGuidedOnboardingDone(); track('guided_onboarding_finished', { reason: 'skipped', last_step: id ?? 'none', step_index: store.turn }); setOff(true); };
  useEffect(() => { if (store.isOpeningCampaign && !off && store.electionResult) markGuidedOnboardingDone(); }, [store.isOpeningCampaign, off, store.electionResult]);
  return { tip, close };
}

export function GuideCard({ tip, onClose }: { tip: Tip; onClose: () => void }) {
  return <div className="guide" role="status" key={tip.id}><strong>{tip.title}</strong><p>{tip.text}</p><button type="button" onClick={onClose}>Turn off tips</button></div>;
}
