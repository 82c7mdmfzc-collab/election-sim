/**
 * MultiplayerMenu — online lobby: create or join a game.
 *
 * Screens:
 *   main         → two big buttons: Create / Join
 *   creating     → host picks ONE candidate + display name + player count
 *   waiting-host → host sees room code + live player list + Start Game button
 *   joining      → guest enters 4-digit room code
 *   picking      → guest picks an available candidate + display name
 *   waiting-guest → guest sees live player list; auto-routes when host starts
 *
 * The Zustand store is NOT touched until the host clicks "Start Game".
 * Until then, all state lives in local React state inside this component.
 */

import { bustOf, headOf } from '../ui/cast';
import { briefOf } from '../game/briefs';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CANDIDATE_MAP,
  CANDIDATES,
  isCandidateAvailable,
  type CandidateDef,
} from '../game/candidates';
import { isCrazyModeAvailable } from '../game/modifiers';
import { useGameStore } from '../game/store';
import { useProfile } from '../hooks/useProfile';
import { AudioManager } from '../utils/audioManager';
import { LEVEL } from '../ui/posters';
import { inkOf } from '../ui/ink';
import { Pick, Screen } from '../ui/Screen';
import { MEDALS } from '../utils/career';
import { notifyInfo } from '../utils/toast';
import { sanitizeName } from '../utils/sanitize';
import { track } from '../utils/analytics';
import { Spinner } from './Spinner';
import {
  supabase,
  rpcJoinLobbyPlayer,
  rpcCreateLobby,
  rpcStartGame,
  rpcFindLobbyByCode,
  rpcListPublicLobbies,
  rpcSetLobbyBots,
  type LobbyRow,
} from '../utils/supabaseClient';
import type { BotDifficulty, LobbyGameState, WaitingLobbyState, WaitingPlayer } from '../game/types';

type Step =
  | 'main'
  | 'creating'
  | 'waiting-host'
  | 'joining'
  | 'picking'
  | 'waiting-guest';

function generateRoomCode(): string {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

/**
 * A unique-enough player id. Avoids `crypto.randomUUID()`, which only exists in
 * Safari 15.4+ and throws in the iOS 14.0–15.3 WKWebView this app still targets.
 * Uses the random UUID when available, otherwise a timestamp + random fallback.
 */
function randomId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const BOT_LEVELS = MEDALS.map((m) => ({ value: m, label: LEVEL[m] }));

const TIME_OPTIONS: { label: string; value: number | null }[] = [
  { label: '60s', value: 60 },
  { label: '90s', value: 90 },
  { label: '2m', value: 120 },
  { label: 'Off', value: null },
];

function friendlyJoinError(e: unknown): string {
  const raw = (e as Error)?.message ?? '';
  const msg = raw.toLowerCase();
  if (msg.includes('account already in lobby')) return "You're already in this room.";
  return raw || 'unknown error';
}

// ── Waiting-room player list (host + guest share this) ───────────────────

interface Props {
  onBack: () => void;
  onOpenAccount: () => void;
}

export function MultiplayerMenu({ onBack, onOpenAccount }: Props) {
  const setMultiplayerMeta = useGameStore((s) => s.setMultiplayerMeta);
  const syncFromPayload    = useGameStore((s) => s.syncFromPayload);
  const activeLobbyId      = useGameStore((s) => s.lobbyId);
  // Live game entry — flip viewingGame so App.tsx routes to the board now. (Cold-boot
  // reconnect goes through useSessionRestore, which intentionally does NOT, so a
  // refreshed player lands on Home with an explicit Resume instead.)
  const resumeGame         = useGameStore((s) => s.resumeGame);

  // Online play requires a signed-in account with a claimed permanent username;
  // the username is used as this player's display name in the lobby.
  const guest       = useProfile((s) => s.guest);
  const displayName = useProfile((s) => s.displayName);

  // This device can only field candidates it owns (founding roster + unlocks).
  const unlocked = useProfile((s) => s.profile.unlockedCharacters);
  const availableCandidates = useMemo(
    () => CANDIDATES.filter((c) => isCandidateAvailable(c, unlocked)),
    [unlocked],
  );

  const [screen, setScreen]                 = useState<Step>('main');
  const [errorMsg, setErrorMsg]             = useState<string | null>(null);
  const [loading, setLoading]               = useState(false);

  // ── Create-flow state ──────────────────────────────────────────────────────
  const [playerCount, setPlayerCount]       = useState(2);
  const [crazyMode, setCrazyMode]           = useState(false);
  const [mode, setMode]                     = useState<'quick' | 'standard'>('quick');
  // Availability captured once (Date.now() is banned in the render body).
  const [crazyAvailable]                    = useState(() => isCrazyModeAvailable(Date.now()));
  const [myCandidate, setMyCandidate]       = useState<CandidateDef | null>(null);
  const [botDifficulty, setBotDifficulty]   = useState<BotDifficulty>('medium');
  const [turnTimeLimit, setTurnTimeLimit]   = useState<number | null>(null);


  // ── Shared lobby state (set after create or join) ─────────────────────────
  const [lobby, setLobby]                   = useState<LobbyRow | null>(null);
  const [myPlayerId, setMyPlayerId]         = useState<string | null>(null);
  const [waitingPlayers, setWaitingPlayers] = useState<WaitingPlayer[]>([]);

  // ── Join-flow state ────────────────────────────────────────────────────────
  const [codeInput, setCodeInput]           = useState('');
  const [foundLobby, setFoundLobby]         = useState<LobbyRow | null>(null);
  const [guestCandidate, setGuestCandidate] = useState<CandidateDef | null>(null);
  const [publicLobbies, setPublicLobbies]   = useState<LobbyRow[]>([]);
  const [loadingPublic, setLoadingPublic]   = useState(false);
  const [publicFailed, setPublicFailed]     = useState(false);

  // Stable ref to screen for use inside Realtime callbacks
  const screenRef = useRef(screen);
  useEffect(() => { screenRef.current = screen; }, [screen]);

  // ── Realtime: shared for both waiting screens ─────────────────────────────
  useEffect(() => {
    if (!lobby || (screen !== 'waiting-host' && screen !== 'waiting-guest')) return;

    const channel = supabase
      .channel(`lobby-wait:${lobby.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'lobbies',
          filter: `id=eq.${lobby.id}`,
        },
        (payload) => {
          const row = payload.new as LobbyRow;

          // Update the live player list for both host and guest
          const gs = row.game_state as WaitingLobbyState | null;
          if (gs?.players) {
            setWaitingPlayers(gs.players);
            setPlayerCount(gs.playerCount);
          }

          // Guest: when game starts, sync payload → App.tsx routes to GameShell
          if (
            row.status === 'in_progress' &&
            row.game_state &&
            screenRef.current === 'waiting-guest' &&
            myPlayerId
          ) {
            const fullGs = row.game_state as LobbyGameState;
            setMultiplayerMeta({
              lobbyId: row.id,
              localPlayerId: myPlayerId,
              hostPlayerId: fullGs.hostPlayerId,
            });
            syncFromPayload(fullGs);
            resumeGame();
          }
        },
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobby?.id, screen]);

  // ── CREATE: insert waiting lobby ──────────────────────────────────────────
  async function createRoom(isPublic: boolean) {
    if (!myCandidate || !displayName) return;
    setLoading(true);
    setErrorMsg(null);

    const hostId = randomId();
    const hostPlayer: WaitingPlayer = {
      id: hostId,
      candidateId: myCandidate.id,
      name: sanitizeName(displayName),
      isHost: true,
    };
    const waitingState: WaitingLobbyState = {
      playerCount,
      hostPlayerId: hostId,
      players: [hostPlayer],
      mode,
      crazyMode: crazyMode && crazyAvailable,
    };

    let data: LobbyRow;
    try {
      data = await rpcCreateLobby({
        roomCode: generateRoomCode(),
        isPublic,
        playerCount,
        gameState: waitingState,
      });
    } catch (e) {
      setLoading(false);
      setErrorMsg(`Could not create room: ${(e as Error)?.message ?? 'unknown error'}`);
      track('online_match_failed', { reason: 'create_lobby', visibility: isPublic ? 'public' : 'private' });
      return;
    }

    setLoading(false);

    AudioManager.play('confirm');
    track('lobby_created', {
      visibility: isPublic ? 'public' : 'private',
      player_count: playerCount,
      candidate_id: myCandidate.id,
    });
    setMyPlayerId(hostId);
    setLobby(data);
    setWaitingPlayers([hostPlayer]);
    setMultiplayerMeta({
      lobbyId: data.id,
      localPlayerId: hostId,
      hostPlayerId: hostId,
    });
    setScreen('waiting-host');
  }

  // ── HOST: start the game ──────────────────────────────────────────────────
  async function startGame() {
    if (!lobby || !myPlayerId) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const gameState = await rpcStartGame(lobby.id, turnTimeLimit);
      syncFromPayload(gameState);
      resumeGame();
    } catch (e) {
      setLoading(false);
      setErrorMsg(`Could not start game: ${(e as Error).message}`);
      track('online_match_failed', { reason: 'start_game' });
      return;
    }

    setLoading(false);
    AudioManager.play('confirm');
    // App.tsx detects phase='PLANNING' and routes to GameShell
  }

  // ── JOIN: look up lobby by room code ──────────────────────────────────────
  async function findRoom() {
    const code = codeInput.trim();
    if (code.length !== 4) return;
    setLoading(true);
    setErrorMsg(null);

    let data: LobbyRow | null;
    try {
      data = await rpcFindLobbyByCode(code);
    } catch {
      setLoading(false);
      setErrorMsg('Room not found or game already started.');
      track('online_match_failed', { reason: 'find_lobby' });
      return;
    }
    setLoading(false);

    if (!data) {
      setErrorMsg('Room not found or game already started.');
      track('online_match_failed', { reason: 'find_lobby_empty' });
      return;
    }
    if (data.id === activeLobbyId) {
      setErrorMsg("You're already in this room.");
      track('online_match_failed', { reason: 'find_current_lobby' });
      return;
    }

    AudioManager.play('click');
    setFoundLobby(data);
    setScreen('picking');
  }

  // ── JOIN: list open public games ──────────────────────────────────────────
  async function loadPublicLobbies() {
    setLoadingPublic(true);
    setPublicFailed(false);
    try {
      const data = await rpcListPublicLobbies();
      setPublicLobbies(data);
    } catch {
      track('online_match_failed', { reason: 'list_public_lobbies' });
      setPublicFailed(true);
    } finally {
      setLoadingPublic(false);
    }
  }

  // Auto-load the public list whenever the join screen opens. Deferred to a
  // macrotask so the load's setState doesn't run synchronously inside the effect
  // (which would trigger a cascading render).
  useEffect(() => {
    if (screen !== 'joining') return;
    const id = window.setTimeout(() => void loadPublicLobbies(), 0);
    return () => window.clearTimeout(id);
  }, [screen]);

  // ── JOIN: pick a public game from the list ────────────────────────────────
  function openPublicLobby(row: LobbyRow) {
    if (row.id === activeLobbyId) {
      setErrorMsg("You're already in this room.");
      track('online_match_failed', { reason: 'open_current_lobby', visibility: 'public' });
      return;
    }
    AudioManager.play('click');
    setErrorMsg(null);
    setFoundLobby(row);
    setScreen('picking');
  }

  // ── JOIN: claim a slot and enter waiting room ─────────────────────────────
  async function joinRoom() {
    if (!foundLobby || !guestCandidate || !displayName) return;
    if (foundLobby.id === activeLobbyId) {
      setErrorMsg("You're already in this room.");
      track('online_match_failed', { reason: 'join_current_lobby', visibility: foundLobby.is_public ? 'public' : 'private' });
      return;
    }
    setLoading(true);
    setErrorMsg(null);

    const guestId = randomId();
    const hostPlayerId =
      (foundLobby.game_state as WaitingLobbyState)?.hostPlayerId ?? '';
    const guestPlayer: WaitingPlayer = {
      id: guestId,
      candidateId: guestCandidate.id,
      name: sanitizeName(displayName),
      isHost: false,
    };

    try {
      await rpcJoinLobbyPlayer(foundLobby.id, guestPlayer);
    } catch (e) {
      setLoading(false);
      setErrorMsg(`Could not join: ${friendlyJoinError(e)}`);
      track('online_match_failed', { reason: 'join_lobby', visibility: foundLobby.is_public ? 'public' : 'private' });
      return;
    }

    setLoading(false);
    AudioManager.play('confirm');
    track('lobby_joined', {
      visibility: foundLobby.is_public ? 'public' : 'private',
      candidate_id: guestCandidate.id,
      occupied_seats: ((foundLobby.game_state as WaitingLobbyState)?.players?.length ?? 0) + 1,
      player_count: (foundLobby.game_state as WaitingLobbyState)?.playerCount ?? 0,
    });

    setMyPlayerId(guestId);
    setLobby(foundLobby);
    const existing = (foundLobby.game_state as WaitingLobbyState)?.players ?? [];
    setPlayerCount((foundLobby.game_state as WaitingLobbyState)?.playerCount ?? playerCount);
    setWaitingPlayers([...existing, guestPlayer]);
    setMultiplayerMeta({ lobbyId: foundLobby.id, localPlayerId: guestId, hostPlayerId });
    setScreen('waiting-guest');
  }

  async function replaceBots(nextBots: WaitingPlayer[]) {
    if (!lobby) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const row = await rpcSetLobbyBots(lobby.id, nextBots);
      const gs = row.game_state as WaitingLobbyState;
      setLobby(row);
      setWaitingPlayers(gs.players ?? []);
      AudioManager.play('confirm');
    } catch (e) {
      setErrorMsg(`Could not update bots: ${(e as Error).message}`);
      track('online_match_failed', { reason: 'set_lobby_bots' });
    } finally {
      setLoading(false);
    }
  }

  function addBotSeat() {
    const existing = waitingPlayers;
    if (existing.length >= playerCount) return;
    const taken = new Set(existing.map((p) => p.candidateId));
    const candidate = CANDIDATES.find((c) => !taken.has(c.id));
    if (!candidate) return;
    const bots = existing.filter((p) => p.isBot);
    void replaceBots([
      ...bots,
      {
        id: randomId(),
        candidateId: candidate.id,
        name: `AI_${bots.length + 1}`,
        isHost: false,
        isBot: true,
        botDifficulty,
      },
    ]);
  }

  function removeBotSeat(botId: string) {
    void replaceBots(waitingPlayers.filter((p) => p.isBot && p.id !== botId));
  }

  // ── Candidate IDs already claimed in the found lobby ─────────────────────
  const claimedCandidateIds = new Set(
    (foundLobby?.game_state as WaitingLobbyState)?.players?.map((p) => p.candidateId) ?? [],
  );

  const joinablePublicLobbies = publicLobbies.filter((row) => row.id !== activeLobbyId);

  /** Copy or share the room code. Falls back to the clipboard where sharing is missing. */
  async function shareCode(code: string) {
    AudioManager.play('click');
    const text = `Join my Elector campaign. Room code ${code}`;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    try {
      if (typeof nav.share === 'function') await nav.share({ title: 'Elector', text });
      else { await navigator.clipboard.writeText(code); notifyInfo('Code copied'); }
    } catch { /* the player closed the sheet */ }
  }

  const pickGrid = (value: CandidateDef | null, onPick: (c: CandidateDef) => void) => (
    <div className="mp-roster">
      {availableCandidates.map((c) => {
        const taken = screen === 'picking' && claimedCandidateIds.has(c.id);
        return (
          <button key={c.id} type="button" disabled={taken} aria-pressed={value?.id === c.id} style={{ ['--ink' as string]: inkOf(c.color) }} onClick={() => { AudioManager.play('click'); onPick(c); }}>
            <img src={headOf(c.id)} alt="" /><span>{taken ? 'Taken' : c.name.split(' ').slice(-1)[0]}</span>
          </button>
        );
      })}
    </div>
  );
  const picked = (c: CandidateDef | null) => c ? (
    <p className="mp-pickd"><strong>{c.name}</strong>{briefOf(c.id).how}</p>
  ) : <p className="st-note">Pick your candidate. Mastery levels are switched off online, so everyone is even.</p>;
  const problem = errorMsg && <p className="mp-error" role="alert">{errorMsg}</p>;
  const seatList = (hostId: string, editable: boolean) => (
    <ul className="mp-seats">
      {waitingPlayers.map((p) => {
        const c = CANDIDATE_MAP[p.candidateId];
        return (
          <li key={p.id} style={{ ['--ink' as string]: c ? inkOf(c.color) : undefined }}>
            <img src={headOf(p.candidateId)} alt="" />
            <span>{p.isBot ? `${LEVEL[p.botDifficulty ?? 'medium']} computer` : p.name}<small>{c?.name ?? p.candidateId}{p.id === hostId ? ', host' : ''}</small></span>
            {p.isBot && editable && <button type="button" className="btn" disabled={loading} onClick={() => removeBotSeat(p.id)} aria-label={`Remove ${c?.name ?? 'computer'}`}>Remove</button>}
          </li>
        );
      })}
      {Array.from({ length: Math.max(0, playerCount - waitingPlayers.length) }, (_, i) => (
        <li key={`open-${i}`} className="is-open"><span>Open seat</span>{editable && i === 0 && <button type="button" className="btn" disabled={loading} onClick={addBotSeat}>Add computer</button>}</li>
      ))}
    </ul>
  );

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────

  // Gate: online play requires a signed-in account with a claimed username.
  if (guest || !displayName) {
    return (
      <Screen title="Play online" onBack={onBack}>
        <div className="gate">
          <p>{guest ? 'Sign in to host or join online games. It also keeps your Funds, candidates and record on every device.' : 'Choose your permanent username to play online.'}</p>
          <button type="button" className="btn btn--main" onClick={onOpenAccount}>{guest ? 'Sign in' : 'Choose username'}</button>
        </div>
      </Screen>
    );
  }

  if (screen === 'main') {
    return (
      <Screen title="Play online" onBack={onBack}>
        <div className="fr">
          <button type="button" className="fr-card" onClick={() => { AudioManager.play('click'); setScreen('creating'); }}><span className="fr-pair"><i style={{ ['--ink' as string]: inkOf('blue') }}><img src={bustOf('harris')} alt="" /></i><i style={{ ['--ink' as string]: inkOf('red') }}><img src={bustOf('trump')} alt="" /></i></span><strong>Host a game</strong><small>Get a code to share, or open it to anyone.</small></button>
          <button type="button" className="fr-card" onClick={() => { AudioManager.play('click'); setScreen('joining'); }}><span className="fr-pair"><i style={{ ['--ink' as string]: inkOf('purple') }}><img src={bustOf('lincoln')} alt="" /></i><i style={{ ['--ink' as string]: inkOf('green') }}><img src={bustOf('tooley')} alt="" /></i></span><strong>Join a game</strong><small>Enter a code or find an open game.</small></button>
        </div>
      </Screen>
    );
  }

  if (screen === 'creating') {
    return (
      <Screen title="Host a game" onBack={() => setScreen('main')}>
        <div className="mp-pick">
          {pickGrid(myCandidate, setMyCandidate)}
          <aside className="mp-side">
            <div className="su-scroll">
              {picked(myCandidate)}
              <Pick label="Players" value={playerCount} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} onPick={setPlayerCount} />
              <Pick label="Length" value={mode} options={[{ value: 'quick', label: 'Quick' }, { value: 'standard', label: 'Standard' }]} onPick={setMode} />
              <Pick label="Turn timer" value={turnTimeLimit} options={TIME_OPTIONS} onPick={setTurnTimeLimit} />
              {crazyAvailable && <Pick label="Two wild rules" value={crazyMode ? 'on' : 'off'} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} onPick={(v) => setCrazyMode(v === 'on')} />}
              {problem}
            </div>
            <div className="mp-acts">
              <button type="button" className="btn btn--main" disabled={!myCandidate || loading} onClick={() => createRoom(false)}>{loading ? 'Creating…' : 'Get a code'}</button>
              <button type="button" className="btn" disabled={!myCandidate || loading} onClick={() => createRoom(true)}>Open to anyone</button>
            </div>
          </aside>
        </div>
      </Screen>
    );
  }

  if ((screen === 'waiting-host' || screen === 'waiting-guest') && lobby) {
    const host = screen === 'waiting-host';
    const hostId = (lobby.game_state as WaitingLobbyState)?.hostPlayerId ?? '';
    const missing = playerCount - waitingPlayers.length;
    return (
      <Screen title={missing > 0 ? 'Waiting for players' : host ? 'Everyone is here' : 'Waiting for the host'} onBack={onBack}>
        <div className="mp-room">
          <div className="mp-code"><span>Room code</span><strong>{lobby.room_code}</strong><span>Each friend joins on their own device.</span><button type="button" className="btn" onClick={() => void shareCode(lobby.room_code)}>Share code</button></div>
          <div className="mp-side">
            <div className="su-scroll">
              {seatList(hostId, host)}
              {host && missing > 0 && <Pick label="Computer difficulty" value={botDifficulty} options={BOT_LEVELS} onPick={setBotDifficulty} />}
              {problem}
            </div>
            {host && <button type="button" className="btn btn--main" disabled={missing > 0 || loading} onClick={startGame}>{loading ? 'Starting…' : missing > 0 ? `${missing} more to start` : 'Start'}</button>}
          </div>
        </div>
      </Screen>
    );
  }

  if (screen === 'joining') {
    return (
      <Screen title="Join a game" onBack={() => { setErrorMsg(null); setScreen('main'); }}>
        <div className="mp-join">
          <div>
            <input className="mp-join__input" aria-label="Room code" value={codeInput} onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="0000" maxLength={4} inputMode="numeric" onKeyDown={(e) => { if (e.key === 'Enter') void findRoom(); }} />
            <button type="button" className="btn btn--main" disabled={codeInput.length !== 4 || loading} onClick={() => void findRoom()}>{loading ? 'Looking…' : 'Find game'}</button>
            {problem}
          </div>
          <div>
            <div className="mp-join__head"><strong>Open games</strong><button type="button" className="btn" disabled={loadingPublic} onClick={() => { AudioManager.play('click'); void loadPublicLobbies(); }}>{loadingPublic ? 'Refreshing…' : 'Refresh'}</button></div>
            {joinablePublicLobbies.length === 0
              ? (loadingPublic ? <Spinner label="Looking for games…" /> : <p className="st-note">{publicFailed ? 'Open games could not be loaded. Check your connection, then refresh.' : 'Nobody is waiting right now. Host one and open it to anyone.'}</p>)
              : <ul className="mp-public">{joinablePublicLobbies.map((row) => {
                const gs = row.game_state as WaitingLobbyState | null;
                const here = gs?.players?.length ?? 0, max = gs?.playerCount ?? 0, full = max > 0 && here >= max;
                return <li key={row.id}><button type="button" disabled={full} onClick={() => openPublicLobby(row)}><span>Room {row.room_code}</span><span>{full ? 'Full' : `${here} of ${max} players`}</span></button></li>;
              })}</ul>}
          </div>
        </div>
      </Screen>
    );
  }

  if (screen === 'picking' && foundLobby) {
    const here = (foundLobby.game_state as WaitingLobbyState)?.players ?? [];
    return (
      <Screen title={`Room ${foundLobby.room_code}`} onBack={() => { setScreen('joining'); setFoundLobby(null); setGuestCandidate(null); setErrorMsg(null); }}>
        <div className="mp-pick">
          {pickGrid(guestCandidate, setGuestCandidate)}
          <aside className="mp-side">
            <div className="su-scroll">
              {picked(guestCandidate)}
              {here.length > 0 && <p className="st-note">Already here: {here.map((p) => `${p.isBot ? 'a computer' : p.name} as ${CANDIDATE_MAP[p.candidateId]?.name ?? p.candidateId}`).join(', ')}</p>}
              {problem}
            </div>
            <button type="button" className="btn btn--main" disabled={!guestCandidate || loading} onClick={() => void joinRoom()}>{loading ? 'Joining…' : 'Join'}</button>
          </aside>
        </div>
      </Screen>
    );
  }

  return null;
}
