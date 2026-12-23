/** Home: your candidate's poster, one obvious thing to press, everything else quiet. */
import { CANDIDATE_MAP } from '../game/candidates';
import { claimableAchievements } from '../game/achievements';
import { avatarImageUrl } from '../game/avatars';
import { canResumeCampaign } from '../game/savedCampaign';
import { claimableCount } from '../game/season';
import { roundsToElection } from '../game/rules';
import { useGameStore } from '../game/store';
import { selectFunds, selectIsSignedIn, useProfile } from '../hooks/useProfile';
import { Avatar } from '../components/Avatar';
import { SettingsIcon } from '../components/icons';
import { Medals, Poster } from '../ui/Art';
import { LEVEL } from '../ui/posters';
import { Screen } from '../ui/Screen';
import { AudioManager } from '../utils/audioManager';
import { getCareer } from '../utils/career';
import { getDailyChallengeLocal } from '../utils/localPrefs';
import { dailyDateKey } from '../game/dailyChallenge';

export type HomeGo = 'bot' | 'daily' | 'friends' | 'candidates' | 'career' | 'shop';
const surname = (id: string) => CANDIDATE_MAP[id]?.name.split(' ').slice(-1)[0] ?? '';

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
  const face = saved ? game.players.find((p) => !p.isBot)?.candidateId ?? setup.candidateId : setup.candidateId;
  const press = (fn: () => void, sound = 'click') => () => { AudioManager.play(sound); fn(); };
  const due = (signedIn && season ? claimableCount(season) : 0) + (signedIn ? claimableAchievements(counters, claimed).length : 0);
  const daily = getDailyChallengeLocal();
  const ranToday = daily.lastPlayedDate === dailyDateKey();

  const rounds = game.phase === 'PLANNING' ? roundsToElection(game) : null;
  const main = saved
    ? { label: game.phase === 'GAME_OVER' ? 'See the result' : 'Resume', sub: rounds != null && rounds >= 0 ? `Round ${game.turn} · election in ${rounds}` : `Round ${game.turn}`, run: () => game.resumeGame() }
    : !veteran ? { label: 'First campaign', sub: 'Learn it by playing it', run: onFirst }
    : { label: setup.mode === 'quick' ? 'Quick campaign' : 'Play again', sub: `${surname(setup.candidateId)} against ${setup.opponents === 1 ? `one ${LEVEL[setup.difficulty]} rival` : `${setup.opponents} ${LEVEL[setup.difficulty]} rivals`}`, run: onQuick };

  return (
    <div className="hm">
      <Poster candidateId={face} ribbon="Elector" className="hm-poster" eager />
      <header className="hm-top">
        <button type="button" className="hm-id" onClick={press(onAccount)} aria-label={signedIn ? 'Your account' : 'Sign in'}>
          <Avatar src={signedIn ? avatarImageUrl(avatar) : ''} initials={(signedIn ? name ?? 'You' : 'E').slice(0, 2).toUpperCase()} name="" className="hm-avatar" wrapperClassName="hm-avatar" />
          <span>{signedIn ? name : 'Sign in'}</span>
        </button>
        <button type="button" className="hm-gear" onClick={press(onSettings)} aria-label="Settings"><SettingsIcon size={22} /></button>
      </header>
      <section className="hm-play">
        <button type="button" className="hm-main" onClick={press(main.run, 'confirm')}><strong>{main.label}</strong><span>{main.sub}</span></button>
        <button type="button" className="hm-second" onClick={press(() => go('bot'))}><strong>New campaign</strong><span>Choose candidate, rivals and length</span></button>
        <button type="button" className="hm-second" onClick={press(() => go('daily'))}><strong>Daily Race</strong><span>{ranToday ? `Done: ${daily.lastEv} votes` : 'Same map for everyone today'}</span>{daily.streak > 0 && <em>{daily.streak} days</em>}</button>
        <button type="button" className="hm-second" onClick={press(() => go('friends'))}><strong>Play with friends</strong><span>Online, or pass one phone</span></button>
      </section>
      <nav className="hm-nav">
        <button type="button" onClick={press(() => go('candidates'))}><strong>Candidates</strong>{veteran ? <Medals won={career.medals[face] ?? []} /> : <span>Ten campaigns, ten styles</span>}</button>
        <button type="button" onClick={press(() => go('career'))}><strong>Career</strong><span>{career.played ? `${career.won} won of ${career.played}` : 'Records and rewards'}</span>{due > 0 && <em>{due}</em>}</button>
        <button type="button" onClick={press(() => go('shop'))}><strong>Store</strong><span>{signedIn && veteran ? `${funds.toLocaleString()} Funds` : 'New candidates'}</span></button>
      </nav>
    </div>
  );
}

export function Friends({ onOnline, onLocal, onBack }: { onOnline: () => void; onLocal: () => void; onBack: () => void }) {
  return (
    <Screen title="Play with friends" onBack={onBack}>
      <div className="fr">
        <button type="button" className="fr-card" onClick={() => { AudioManager.play('click'); onOnline(); }}>
          <Poster candidateId="jfk" ribbon="Online" /><strong>Online</strong><span>Share a code. Everyone plays on their own device.</span>
        </button>
        <button type="button" className="fr-card" onClick={() => { AudioManager.play('click'); onLocal(); }}>
          <Poster candidateId="washington" ribbon="Pass and play" /><strong>Pass and play</strong><span>Two to four players, one device, secret plans.</span>
        </button>
      </div>
    </Screen>
  );
}
