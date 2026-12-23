/** Home: your campaign on the map, and a short list of things to do. */
import { useMemo } from 'react';
import { CANDIDATE_MAP } from '../game/candidates';
import { briefOf, favoured } from '../game/briefs';
import { claimableAchievements } from '../game/achievements';
import { avatarImageUrl } from '../game/avatars';
import { canResumeCampaign } from '../game/savedCampaign';
import { claimableCount } from '../game/season';
import { electionOutlook, roundsToElection, rulesFor } from '../game/rules';
import { useGameStore, usePlayerColors } from '../game/store';
import { selectFunds, selectIsSignedIn, useProfile } from '../hooks/useProfile';
import { MapView, type Tiles } from '../board/MapView';
import { useRace, useTiles, useViewer } from '../board/useBoard';
import { Avatar } from '../components/Avatar';
import { SettingsIcon } from '../components/icons';
import { LEVEL } from '../ui/posters';
import { bustOf } from '../ui/cast';
import { inkVars } from '../ui/ink';
import { Wordmark } from '../ui/Wordmark';
import { Screen } from '../ui/Screen';
import type { PendingPurchase } from '../game/types';
import { AudioManager } from '../utils/audioManager';
import { getCareer } from '../utils/career';
import { getDailyChallengeLocal } from '../utils/localPrefs';
import { dailyDateKey } from '../game/dailyChallenge';

export type HomeGo = 'bot' | 'daily' | 'friends' | 'candidates' | 'career' | 'shop';
const surname = (id: string) => CANDIDATE_MAP[id]?.name.split(' ').slice(-1)[0] ?? '';
const NO_PLAN: PendingPurchase[] = [];

/** The saved campaign as it stood at the end of the last round. Never a count in progress. */
function SavedScene() {
  const me = useViewer();
  const tiles = useTiles(NO_PLAN, null);
  const race = useRace();
  const game = useGameStore();
  const colors = usePlayerColors();
  const counting = game.phase === 'ELECTION' || game.phase === 'ELECTION_TALLY';
  const v3 = rulesFor(game).version === 3;
  const look = v3 ? electionOutlook(game) : null;
  const left = roundsToElection(game);
  return (
    <>
      <div className="hm-map"><MapView tiles={counting ? {} : tiles} /></div>
      <div className="hm-bust" style={inkVars(colors[me.id]?.id)}><img src={bustOf(me.candidateId)} alt="" /></div>
      <footer className="hm-state">
        {counting ? <span>The votes are in. Resume to watch the count.</span> : <>
          {game.players.filter((p) => !p.eliminated).map((p) => <span key={p.id} style={inkVars(colors[p.id]?.id)}><i />{surname(p.candidateId)} <b>{v3 ? race[p.id].held : race[p.id].projected}</b></span>)}
          <em>{look ? look.final ? 'Final round' : look.live ? `${Math.round(look.chance * 100)}% chance of an election` : `${look.entered} of 51 states claimed` : left != null ? `${left} ${left === 1 ? 'round' : 'rounds'} left` : ''}</em>
        </>}
      </footer>
    </>
  );
}

/** No campaign running: your candidate and the ground that suits them. */
function CandidateScene({ id }: { id: string }) {
  const c = CANDIDATE_MAP[id] ?? CANDIDATE_MAP.harris;
  const tiles = useMemo(() => {
    const f = favoured(c); const out: Tiles = {};
    for (const s of f.good) out[s] = { owner: c.color, level: briefOf(c.id).start.includes(s) ? 2 : 1 };
    return out;
  }, [c]);
  return (
    <>
      <div className="hm-map"><MapView tiles={tiles} /></div>
      <div className="hm-bust" style={inkVars(c.color)}><img src={bustOf(c.id)} alt="" /></div>
      <footer className="hm-state" style={inkVars(c.color)}><span><i />{c.name}</span><em>{briefOf(c.id).plan}. Their best states are lit</em></footer>
    </>
  );
}

export function Home({ go, onQuick, onFirst, onAccount, onSettings }: { go: (m: HomeGo) => void; onQuick: () => void; onFirst: () => void; onAccount: () => void; onSettings: () => void }) {
  const game = useGameStore();
  const signedIn = useProfile(selectIsSignedIn);
  const funds = useProfile(selectFunds);
  const name = useProfile((s) => s.displayName);
  const avatar = useProfile((s) => s.profile.avatar);
  const counters = useProfile((s) => s.profile.achievementCounters);
  const claimed = useProfile((s) => s.profile.claimedAchievements);
  const season = useProfile((s) => s.season);
  const career = getCareer();
  const saved = canResumeCampaign(game.phase);
  const veteran = career.played > 0 || counters.gamesFinished > 0;
  const { setup } = career;
  const press = (fn: () => void, sound = 'click') => () => { AudioManager.play(sound); fn(); };
  const due = (signedIn && season ? claimableCount(season) : 0) + (signedIn ? claimableAchievements(counters, claimed).length : 0);
  const daily = getDailyChallengeLocal();
  const ranToday = daily.lastPlayedDate === dailyDateKey();

  const main = saved
    ? { label: game.phase === 'GAME_OVER' ? 'See the result' : 'Resume', sub: `${surname(game.players.find((p) => !p.isBot)?.candidateId ?? '')}, round ${game.turn}`, run: () => game.resumeGame() }
    : !veteran ? { label: 'First campaign', sub: 'Learn it by playing', run: onFirst }
    : { label: 'Play again', sub: `${surname(setup.candidateId)}, ${setup.mode === 'quick' ? 'Quick' : 'Standard'}, ${LEVEL[setup.difficulty]}`, run: onQuick };

  return (
    <div className="hm">
      <section className="hm-desk">
        <header className="hm-top">
          <Wordmark />
          <button type="button" className="hm-id" onClick={press(onAccount)} aria-label={signedIn ? 'Your account' : 'Sign in'}>
            {signedIn ? <Avatar src={avatarImageUrl(avatar)} initials={(name ?? 'You').slice(0, 2).toUpperCase()} name="" className="hm-avatar" wrapperClassName="hm-avatar" /> : <span>Sign in</span>}
          </button>
        </header>
        <div className="hm-play">
          <button type="button" className="hm-main" onClick={press(main.run, 'confirm')}><strong>{main.label}</strong><span>{main.sub}</span></button>
          <button type="button" className="hm-second" onClick={press(() => go('bot'))}><strong>Single player</strong><span>Against the computer</span></button>
          <button type="button" className="hm-second" onClick={press(() => go('friends'))}><strong>Multiplayer</strong><span>Online or one device</span></button>
          <button type="button" className="hm-second" onClick={press(() => go('daily'))}><strong>Daily Race</strong><span>{ranToday ? `Done, ${daily.lastEv} votes` : daily.streak > 0 ? `${daily.streak}-day streak` : 'Same race for everyone'}</span></button>
        </div>
        <nav className="hm-nav">
          <button type="button" onClick={press(() => go('candidates'))}>Candidates</button>
          <button type="button" onClick={press(() => go('career'))}>Career{due > 0 && <em>{due}</em>}</button>
          <button type="button" onClick={press(() => go('shop'))} aria-label={signedIn && veteran ? `Store, ${funds.toLocaleString()} Funds` : 'Store'}>Store</button>
          <button type="button" className="hm-gear" onClick={press(onSettings)} aria-label="Settings"><SettingsIcon size={20} /></button>
        </nav>
      </section>
      <section className="hm-scene" aria-label={saved ? 'Your saved campaign' : 'Your candidate'}>{saved ? <SavedScene /> : <CandidateScene id={setup.candidateId} />}</section>
    </div>
  );
}

export function Friends({ onOnline, onLocal, onBack }: { onOnline: () => void; onLocal: () => void; onBack: () => void }) {
  const card = (go: () => void, title: string, text: string, ids: [string, string]) => (
    <button type="button" className="fr-card" onClick={() => { AudioManager.play('click'); go(); }}>
      <span className="fr-pair">{ids.map((id) => <i key={id} style={inkVars(CANDIDATE_MAP[id].color)}><img src={bustOf(id)} alt="" /></i>)}</span>
      <strong>{title}</strong><small>{text}</small>
    </button>
  );
  return (
    <Screen title="Multiplayer" onBack={onBack}>
      <div className="fr">
        {card(onOnline, 'Online', 'Share a code. Everyone plays on their own device.', ['harris', 'trump'])}
        {card(onLocal, 'Pass and play', 'Two to four players on this device. Plans stay secret.', ['lincoln', 'tooley'])}
      </div>
    </Screen>
  );
}
