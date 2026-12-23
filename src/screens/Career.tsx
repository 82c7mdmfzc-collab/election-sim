/** Career: medals, records, rivalries and history, with season and ranks one tap away. */
import { useState } from 'react';
import { claimableAchievements } from '../game/achievements';
import { CANDIDATES, CANDIDATE_MAP } from '../game/candidates';
import { CHALLENGES } from '../game/challenges';
import { claimableCount } from '../game/season';
import { selectIsSignedIn, useProfile } from '../hooks/useProfile';
import { Portrait } from '../components/Portrait';
import { ProgressPanel } from '../components/ProgressPanel';
import { Medals } from '../ui/Art';
import { LEVEL } from '../ui/posters';
import { inkOf } from '../ui/ink';
import { Screen } from '../ui/Screen';
import { AudioManager } from '../utils/audioManager';
import { getCareer, topRival } from '../utils/career';

type Tab = 'record' | 'history' | 'goals';
const KIND = { quick: 'Quick', standard: 'Full', daily: 'Daily', online: 'Online' } as const;

export function Career({ onBack, onSeason, onRanks }: { onBack: () => void; onSeason: () => void; onRanks: () => void }) {
  const [tab, setTab] = useState<Tab>('record');
  const [c] = useState(getCareer);
  const signedIn = useProfile(selectIsSignedIn);
  const profile = useProfile((s) => s.profile);
  const season = useProfile((s) => s.season);
  const goals = claimableAchievements(profile.achievementCounters, profile.claimedAchievements).length;
  const rewards = season ? claimableCount(season) : 0;
  const rival = topRival(c);
  const struck = Object.values(c.medals).reduce((a, m) => a + m.length, 0);
  const go = (fn: () => void) => () => { AudioManager.play('click'); fn(); };
  return (
    <Screen title="Career" onBack={onBack} className="ca">
      <nav className="ca-nav">
        <button type="button" aria-pressed={tab === 'record'} onClick={go(() => setTab('record'))}>Medals and records</button>
        <button type="button" aria-pressed={tab === 'history'} onClick={go(() => setTab('history'))}>Past campaigns</button>
        <button type="button" aria-pressed={tab === 'goals'} onClick={go(() => setTab('goals'))}>Goals{signedIn && goals > 0 && <em>{goals}</em>}</button>
        <button type="button" onClick={go(onSeason)}>Season{signedIn && rewards > 0 && <em>{rewards}</em>}</button>
        <button type="button" onClick={go(onRanks)}>World ranks</button>
      </nav>
      <div className="ca-body">
        {tab === 'record' && <>
          <dl className="ca-stats">
            <div><dt>Won</dt><dd>{c.won}<small> of {c.played}</small></dd></div>
            <div><dt>Biggest win</dt><dd>{c.best.ev || '–'}</dd></div>
            <div><dt>Closest win</dt><dd>{c.best.closest != null ? `by ${c.best.closest}` : '–'}</dd></div>
            <div><dt>Medals</dt><dd>{struck}<small> of {CANDIDATES.length * 4}</small></dd></div>
          </dl>
          {rival && <p className="ca-rival"><Portrait src={CANDIDATE_MAP[rival.id].portraitUrl} initials="" name="" /><span>Your great rival is <b>{CANDIDATE_MAP[rival.id].name}</b>: {rival.w} wins, {rival.l} losses</span></p>}
          <ul className="ca-medals">{CANDIDATES.map((x) => (
            <li key={x.id} style={{ ['--ink' as string]: inkOf(x.color) }}><Portrait src={x.portraitUrl} initials={x.portrait} name="" /><span><strong>{x.name}</strong><Medals won={c.medals[x.id] ?? []} /><small className={c.challenges.includes(x.id) ? 'is-done' : ''}>{c.challenges.includes(x.id) ? `Done: ${CHALLENGES[x.id].title}` : CHALLENGES[x.id].text}</small></span></li>
          ))}</ul>
        </>}
        {tab === 'history' && (c.games.length === 0
          ? <p className="ca-empty">Your finished campaigns will be listed here.</p>
          : <ul className="ca-games">{c.games.map((g) => (
            <li key={g.id} className={g.won ? 'is-won' : ''}><Portrait src={CANDIDATE_MAP[g.candidateId]?.portraitUrl ?? ''} initials="" name="" /><span><strong>{g.won ? 'Won' : 'Lost'} with {g.ev} votes</strong><small>{CANDIDATE_MAP[g.candidateId]?.name} against {g.rivals.map((r) => CANDIDATE_MAP[r]?.name.split(' ').slice(-1)[0]).join(', ')}</small></span><em>{KIND[g.kind]}{g.difficulty ? `, ${LEVEL[g.difficulty]}` : ''}<br />{new Date(g.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</em></li>
          ))}</ul>)}
        {tab === 'goals' && <ProgressPanel />}
      </div>
    </Screen>
  );
}
