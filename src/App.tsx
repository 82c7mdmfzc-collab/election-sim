import './App.css';
import './ui/theme.css';
import './ui/shell.css';
import { Friends, Home } from './screens/Home';
import { pickRivals } from './screens/rivals';
import { Intro } from './screens/Intro';
import { Screen } from './ui/Screen';
import { CANDIDATE_MAP } from './game/candidates';
import { getCareer } from './utils/career';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ActiveModifierChip } from './components/ActiveModifierChip';
import { Landing } from './components/Landing';
import { BrandMark } from './components/BrandMark';
import { UsernameClaim } from './components/UsernameClaim';
import { HomeAudioControls } from './components/MuteButton';
import { ScreenTransition } from './components/ScreenTransition';
import { isNativeRuntime } from './utils/platform';
import { useGameStore } from './game/store';
import { useSessionRestore } from './hooks/useSessionRestore';
import { useCampaignStart } from './hooks/useCampaignStart';
import { canResumeCampaign } from './game/savedCampaign';
import { useProfile, selectIsSignedIn } from './hooks/useProfile';
import { useGameRewards } from './hooks/useGameRewards';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { useUpdateGate } from './utils/updateGate';
import { UpdateRequiredScreen } from './components/UpdateGate';
import { useAndroidBack } from './hooks/useAndroidBack';
import { isTutorialSeen, markTutorialSeen } from './utils/localPrefs';
import { FirstWinSocialModal } from './components/FirstWinSocialModal';
import { registerForPush } from './utils/pushRegistration';
import { AudioManager } from './utils/audioManager';
import { applyAppearancePrefs } from './utils/appearance';
import { DailyBonusChest } from './components/DailyBonusChest';
import {
  identifyAccount,
  resetAnalyticsIdentity,
  setAnalyticsAccountState,
  track,
} from './utils/analytics';
import type { ReactNode } from 'react';

const Setup = lazy(() => import('./screens/Setup').then((m) => ({ default: m.Setup })));
const Career = lazy(() => import('./screens/Career').then((m) => ({ default: m.Career })));
const MultiplayerMenu = lazy(() => import('./components/MultiplayerMenu').then((m) => ({ default: m.MultiplayerMenu })));
const GameShell = lazy(() => import('./components/GameShell').then((m) => ({ default: m.GameShell })));
const EndFlow = lazy(() => import('./screens/EndFlow').then((m) => ({ default: m.EndFlow })));
const AuthGate = lazy(() => import('./components/AuthGate').then((m) => ({ default: m.AuthGate })));
const Shop = lazy(() => import('./components/Shop').then((m) => ({ default: m.Shop })));
const SeasonPass = lazy(() => import('./components/SeasonPass').then((m) => ({ default: m.SeasonPass })));
const Leaderboard = lazy(() => import('./components/Leaderboard').then((m) => ({ default: m.Leaderboard })));
const Settings = lazy(() => import('./components/Settings').then((m) => ({ default: m.Settings })));

type AppMode = 'mode-select' | 'friends' | 'single' | 'online' | 'shop' | 'bot' | 'daily' | 'candidates' | 'career' | 'leaderboard' | 'season';
type ShopSource = 'menu' | 'locked_candidate' | 'account';

/** Sign-in wall for account-only features (the shop). */
function GuestGate({ title, message, onBack, onSignIn }: {
  title: string; message: string; onBack: () => void; onSignIn: () => void;
}) {
  return (
    <Screen title={title} onBack={onBack}>
      <div className="gate"><p>{message}</p><button type="button" className="btn btn--main" onClick={onSignIn}>Sign in</button></div>
    </Screen>
  );
}

// Server-dependent surfaces that a below-minimum build must not use. Offline solo
// (single/bot/daily), pass-and-play, tutorial, and the account modal (which owns
// sign-in + account deletion) stay reachable — see UpdateGate for the wall logic.
/** Where Back goes, when it is not Home. */
const PARENT: Partial<Record<AppMode, AppMode>> = { single: 'friends', online: 'friends', season: 'career', leaderboard: 'career' };

const UPDATE_GATED_MODES = new Set<AppMode>(['online', 'shop', 'leaderboard', 'season']);

function App() {
  useSessionRestore();
  useGameRewards();
  useUpdateCheck();
  const phase = useGameStore((s) => s.phase);
  const versusPending = useGameStore((s) => s.versusPending);
  const viewingGame = useGameStore((s) => s.viewingGame);
  const initProfile = useProfile((s) => s.init);
  const ready = useProfile((s) => s.ready);
  const signedIn = useProfile(selectIsSignedIn);
  const userId = useProfile((s) => s.userId);
  const displayName = useProfile((s) => s.displayName);
  const accountChecked = useProfile((s) => s.accountChecked);
  const firstWinPrompt = useProfile((s) => s.firstWinPrompt);
  const clearFirstWinPrompt = useProfile((s) => s.clearFirstWinPrompt);
  const updateRequired = useUpdateGate((s) => s.status === 'required');
  const updateConfig = useUpdateGate((s) => s.config);
  const startOpeningCampaign = useGameStore((s) => s.startOpeningCampaign);
  const startGame = useGameStore((s) => s.startGame);
  const [showAccount, setShowAccount] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [dailyBonus, setDailyBonus] = useState(0);
  const loginBonusClaimed = useRef(false);
  const pushRegistered = useRef(false);
  // Session-only: a signed-out visitor sees the landing on every fresh load, but
  // can choose to continue as a guest for the rest of this session.
  const [guestContinued, setGuestContinued] = useState(false);
  const [appMode, setAppMode] = useState<AppMode>('mode-select');
  const [shopSource, setShopSource] = useState<ShopSource>('menu');
  const appOpenTracked = useRef(false);
  const { requestStart, confirmation: replaceConfirmation } = useCampaignStart();

  useEffect(() => { void initProfile(); }, [initProfile]);

  // Apply saved accessibility prefs (reduce-motion / colorblind palette) to the
  // document as early as possible so the very first render already reflects them.
  useEffect(() => { applyAppearancePrefs(); }, []);

  // Once-per-day login bonus: a small Campaign Funds chest the first time a signed-in
  // player opens the app each UTC day. Server-gated + idempotent, so calling on every
  // sign-in is safe; the ref keeps it to one attempt per session. Distinct from the
  // Daily Race and the finish streak.
  useEffect(() => {
    if (!signedIn) { loginBonusClaimed.current = false; return; }
    if (!userId || loginBonusClaimed.current) return;
    loginBonusClaimed.current = true;
    void useProfile.getState().claimDailyLoginBonus().then((amount) => {
      if (amount > 0) {
        setDailyBonus(amount);
        track('funds_earned', { amount, source: 'login_bonus', claimed: true, game_mode: 'menu' });
      }
    });
  }, [signedIn, userId]);

  // Register this device for remote push once per signed-in session (native only;
  // no-op on web). Idempotent server-side upsert, so re-running on every launch is
  // safe. The OS permission prompt is shared with the local re-engagement nudges.
  useEffect(() => {
    if (!signedIn || !userId || pushRegistered.current) return;
    pushRegistered.current = true;
    void registerForPush(userId);
  }, [signedIn, userId]);

  // Background music plays from app launch (subject to the per-track mute/volume
  // prefs). If the browser blocks autoplay before the first gesture, AudioManager
  // queues the loop and starts it on the first tap/click. Continuous across the
  // menu and gameplay; users silence it via the home-page sound dial.
  useEffect(() => { AudioManager.startMusic(); }, []);

  useEffect(() => {
    setAnalyticsAccountState(signedIn);
    if (signedIn && userId) {
      identifyAccount(userId);
      const pendingMethod = window.sessionStorage.getItem('elector.pendingAuthMethod');
      if (pendingMethod === 'apple' || pendingMethod === 'google') {
        track('auth_completed', { method: pendingMethod, mode: 'signin' });
        window.sessionStorage.removeItem('elector.pendingAuthMethod');
      }
    }
    if (!signedIn) resetAnalyticsIdentity();
  }, [signedIn, userId]);

  useEffect(() => {
    if (!ready || appOpenTracked.current) return;
    appOpenTracked.current = true;
    track('app_opened', {
      entry_surface: signedIn ? 'menu' : 'landing',
      has_saved_session: signedIn,
    });
  }, [ready, signedIn]);

  // Native keyboard avoidance: when a text field is focused the on-screen keyboard
  // can cover it (sign-in email/code, username, lobby code). One global handler
  // scrolls the focused input into view once the keyboard has animated in. Native
  // only — the website relies on normal browser behavior.
  useEffect(() => {
    if (!isNativeRuntime()) return;
    function onFocusIn(e: FocusEvent) {
      const t = e.target as HTMLElement | null;
      if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA')) return;
      window.setTimeout(() => {
        t.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 280);
    }
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  function selectMode(mode: AppMode) {
    if (mode === 'shop') setShopSource('menu');
    if (mode === 'daily') track('daily_challenge_opened', { entry_surface: 'menu' });
    // Online lobby setup also writes game state, so guard it before entering.
    if (mode === 'online') requestStart(() => setAppMode(mode));
    else setAppMode(mode);
  }

  // Android hardware/gesture back mirrors the on-screen ← buttons. Modals
  // (AuthGate, Settings) register their own handlers on top of this one, so
  // back closes them first. At Home this is null: no sentinel exists and the
  // system backgrounds the app, which is correct Android behavior.
  const inGame = viewingGame && phase !== 'SETUP' && phase !== 'MENU';
  const multiplayerMode = useGameStore((s) => s.multiplayerMode);
  const minimizeGame = useGameStore((s) => s.minimizeGame);
  let backAction: (() => void) | null = null;
  if (inGame) {
    // Online games and the election tally swallow back: leaving mid-turn would
    // abandon opponents, and a minimized tally has no Resume CTA to return to.
    // Solo/local games minimize straight to Home (not the setup screen that
    // launched them) — Home's Resume Campaign CTA re-enters the game.
    const canMinimize = multiplayerMode !== 'online' && phase !== 'ELECTION_TALLY';
    backAction = canMinimize
      ? () => { minimizeGame(); setAppMode('mode-select'); }
      : () => {};
  } else if (ready && (signedIn || guestContinued)) {
    if (appMode !== 'mode-select') backAction = () => setAppMode(PARENT[appMode] ?? 'mode-select');
  }
  useAndroidBack(backAction);

  function openAccount(trigger: 'account_button' | 'shop_gate' | 'online_gate' | 'other' = 'account_button') {
    track('account_prompt_opened', { trigger });
    setShowAccount(true);
  }

  /** A brand-new player goes straight onto the map; the first campaign teaches itself. */
  function continueAsGuest() {
    setGuestContinued(true);
    setAppMode('mode-select');
    if (!canResumeCampaign(phase) && getCareer().played === 0 && !isTutorialSeen()) { markTutorialSeen(); startOpeningCampaign(); }
  }

  /** One tap from Home to the board, with whatever was played last. */
  function quickStart() {
    const { setup } = getCareer();
    const me = CANDIDATE_MAP[setup.candidateId] ?? CANDIDATE_MAP.tooley;
    const rivals = pickRivals(me.id, setup.opponents);
    startGame([me, ...rivals], setup.timer, Object.fromEntries(rivals.map((r) => [r.id, setup.difficulty])), { mode: setup.mode });
  }

  // ── Decide which top-level screen to show ────────────────────────────────────
  // Each branch sets `screen` + `screenKey`; the single <ScreenTransition> below
  // animates whenever screenKey changes so navigation feels native, not web-y.
  // The account modal (AuthGate) overlays independently, outside the transition.
  const account = showAccount ? (
    <AuthGate
      onClose={() => setShowAccount(false)}
      onViewLeaderboard={() => { setShowAccount(false); setAppMode('leaderboard'); }}
    />
  ) : null;
  const settings = showSettings ? (
    <Settings
      onClose={() => setShowSettings(false)}
      onOpenAccount={() => openAccount('account_button')}
    />
  ) : null;

  let screen: ReactNode;
  let screenKey: string;

  // Once a game is running AND the player is actively viewing it this session,
  // route to the correct view regardless of appMode. `viewingGame` is never
  // persisted, so on a cold boot a saved in-progress game does NOT auto-open — the
  // player lands on Home and resumes explicitly (see ModeSelect's Resume CTA).
  if (viewingGame && (phase === 'ELECTION' || phase === 'ELECTION_TALLY' || phase === 'GAME_OVER')) {
    screen = <EndFlow />;
    screenKey = 'end';
  } else if (viewingGame && phase !== 'SETUP' && phase !== 'MENU') {
    if (versusPending) {
      screen = <Intro />;
      screenKey = 'versus';
    } else {
      screen = <GameShell
        onHome={() => { minimizeGame(); setAppMode('mode-select'); }}
        onNewGame={() => setAppMode('bot')}
      />;
      screenKey = 'game';
    }
  } else if (!ready) {
    // Wait for the auth/profile check before deciding, so a signed-in user never
    // flashes the landing page on load.
    screen = <div className="landing landing--splash"><BrandMark /></div>;
    screenKey = 'splash';
  } else if (!signedIn && !guestContinued) {
    // Signed-out front door — shown on every fresh load until "Continue as Guest".
    screen = (
      <Landing
        onContinueAsGuest={continueAsGuest}
        primaryLabel={canResumeCampaign(phase) ? 'Continue' : 'Play'}
      />
    );
    screenKey = 'landing';
  } else if (signedIn && !displayName && !accountChecked) {
    // Signed in but the account fetch hasn't settled yet — hold the branded splash
    // rather than flashing the username prompt at a user who already has a name.
    screen = <div className="landing landing--splash"><BrandMark /></div>;
    screenKey = 'splash';
  } else if (signedIn && !displayName) {
    // One-time, mandatory username claim — only once we KNOW there's no username
    // (accountChecked is true here), so this never flashes for existing accounts.
    screen = (
      <div className="landing">
        <HomeAudioControls />
        <BrandMark />
        <div className="landing__card">
          <h2 className="landing__title">Choose your username</h2>
          <UsernameClaim />
        </div>
      </div>
    );
    screenKey = 'username';
  } else if (updateRequired && UPDATE_GATED_MODES.has(appMode)) {
    // Below the minimum supported version: online / store / account-adjacent
    // surfaces are walled, but the player reached here via "Play offline", so
    // offer a way back to the menu (solo + pass-and-play remain playable).
    screen = (
      <UpdateRequiredScreen
        config={updateConfig}
        allowOffline
        onOffline={() => setAppMode('mode-select')}
        offlineLabel="Back to menu"
      />
    );
    screenKey = 'update-required';
  } else if (appMode === 'shop') {
    // Browsable signed-out so the store (and its in-app purchases) is discoverable
    // from a clean install — Shop handles guest state itself and prompts sign-in
    // on buy/unlock attempts via onSignIn.
    screen = (
      <Shop
        source={shopSource}
        onBack={() => setAppMode('mode-select')}
        onSignIn={() => openAccount('shop_gate')}
        onOpenSeason={() => setAppMode('season')}
      />
    );
    screenKey = 'shop';
  } else if (appMode === 'friends') {
    screen = <Friends onOnline={() => selectMode('online')} onLocal={() => selectMode('single')} onBack={() => setAppMode('mode-select')} />;
    screenKey = 'friends';
  } else if (appMode === 'bot' || appMode === 'single' || appMode === 'daily' || appMode === 'candidates') {
    screen = <Setup key={appMode} kind={({ bot: 'solo', single: 'local', daily: 'daily', candidates: 'browse' } as const)[appMode]} onBack={() => setAppMode(PARENT[appMode] ?? 'mode-select')} onShop={() => { setShopSource('locked_candidate'); setAppMode('shop'); }} />;
    screenKey = appMode;
  } else if (appMode === 'career') {
    screen = <Career onBack={() => setAppMode('mode-select')} onSeason={() => selectMode('season')} onRanks={() => selectMode('leaderboard')} />;
    screenKey = 'career';
  } else if (appMode === 'online') {
    screen = (
      <MultiplayerMenu
        onBack={() => setAppMode('friends')}
        onOpenAccount={() => openAccount('online_gate')}
      />
    );
    screenKey = 'online';
  } else if (appMode === 'leaderboard') {
    screen = signedIn ? (
      <Leaderboard onBack={() => setAppMode('career')} />
    ) : (
      <GuestGate
        title="World ranks"
        message="Sign in to see where you rank against players worldwide."
        onBack={() => setAppMode('career')}
        onSignIn={() => openAccount('other')}
      />
    );
    screenKey = 'leaderboard';
  } else if (appMode === 'season') {
    screen = signedIn ? (
      <SeasonPass onBack={() => setAppMode('career')} />
    ) : (
      <GuestGate
        title="Season"
        message="Sign in to earn Season XP, claim rewards, and unlock the Campaign Trail."
        onBack={() => setAppMode('career')}
        onSignIn={() => openAccount('other')}
      />
    );
    screenKey = 'season';
  } else {
    screen = (
      <Home
        go={selectMode}
        onQuick={() => requestStart(quickStart)}
        onFirst={() => requestStart(() => { setGuestContinued(true); markTutorialSeen(); startOpeningCampaign(); })}
        onAccount={() => openAccount('account_button')}
        onSettings={() => setShowSettings(true)}
      />
    );
    screenKey = 'menu';
  }

  return (
    <>
      <ScreenTransition screenKey={screenKey}>
        <Suspense fallback={<div className="landing landing--splash"><BrandMark /></div>}>
          {screen}
        </Suspense>
      </ScreenTransition>
      <ActiveModifierChip />
      <Suspense fallback={null}>{account}</Suspense>
      <Suspense fallback={null}>{settings}</Suspense>
      {replaceConfirmation}
      {dailyBonus > 0 && screenKey === 'menu' && (
        <DailyBonusChest amount={dailyBonus} onClose={() => setDailyBonus(0)} />
      )}
      {/* One-off Discord invite after the first win — deferred until the player
          leaves the victory screen so it never stacks on the reward reveal. */}
      {firstWinPrompt && !viewingGame && (
        <FirstWinSocialModal onClose={clearFirstWinPrompt} />
      )}
    </>
  );
}

export default App;
