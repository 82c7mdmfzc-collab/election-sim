/** Shared board HUD for browser and native apps; platform services stay separate. */
import { useMemo, useState } from 'react';
import { CANDIDATE_MAP, groupImageUrl } from '../game/candidates';
import { STATE_GROUPS, groupDisplayName } from '../game/config';
import { groupDominanceProgress } from '../game/engine';
import {
  useActiveNationalCash,
  useActivePending,
  useActivePlayer,
  useElectoralResult,
  useGameStore,
  usePlayerColors,
} from '../game/store';
import type { TurnTimerState } from '../game/useTurnTimer';
import { AudioManager } from '../utils/audioManager';
import { CampaignCoach } from './CampaignCoach';
import { ConfirmDialog } from './ConfirmDialog';
import { ClearPlanButton } from './ClearPlanButton';
import { HelpButton } from './HelpButton';
import { SfxVolumeBar, MusicVolumeBar } from './MuteButton';
import { PlayerProfileModal } from './PlayerProfileModal';
import { Portrait } from './Portrait';
import { ResolutionRecap } from './PhaseFooter';
import { Sidebar } from './Sidebar';
import { WalletDrawer } from './WalletDrawer';
import { CloseIcon, GlobeIcon, RankingsIcon } from './icons';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { Sheet } from './ui/Sheet';

type NativeSheet = 'national' | 'state' | 'options' | 'wallet' | null;

interface NativeGameHudProps {
  onNewGame: () => void;
  timer: TurnTimerState;
  onHome: () => void;
  onAbandon: () => void;
  highlightedGroupId: string | null;
  onHighlightGroup: (id: string | null) => void;
}

function phaseLabel(phase: string): string {
  if (phase === 'PLANNING') return 'Your turn';
  if (phase === 'RESOLUTION') return 'Turn results';
  if (phase === 'ELECTION') return 'Election';
  return phase;
}

function NativeTurnButton() {
  const phase = useGameStore((s) => s.phase);
  const multiplayerMode = useGameStore((s) => s.multiplayerMode);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const submittedPlayers = useGameStore((s) => s.submittedPlayers);
  const submitTurn = useGameStore((s) => s.submitTurn);
  const pending = useActivePending();
  const [confirming, setConfirming] = useState(false);

  const alreadySubmitted =
    multiplayerMode === 'online' &&
    !!localPlayerId &&
    submittedPlayers.includes(localPlayerId);

  function doSubmit() {
    setConfirming(false);
    AudioManager.play('confirm');
    submitTurn();
  }

  // Always confirm before ending a turn: press End Turn, then confirm.
  function attempt() {
    if (alreadySubmitted) return;
    setConfirming(true);
  }

  if (phase !== 'PLANNING') return null;

  return (
    <>
      <button
        type="button"
        className={`native-turn-button${pending.length > 0 ? ' native-turn-button--armed' : ''}`}
        data-tut="end-turn"
        disabled={alreadySubmitted}
        onClick={attempt}
      >
        <span className="native-turn-button__label">
          {multiplayerMode === 'online'
            ? (alreadySubmitted ? 'Waiting' : 'End Turn')
            : 'End Turn'}
        </span>
        {pending.length > 0 && (
          <span className="native-turn-button__count" aria-label={`${pending.length} moves queued`}>
            {pending.length}
          </span>
        )}
      </button>
      {confirming && !alreadySubmitted && (
        <ConfirmDialog
          message={pending.length === 0
            ? 'End your turn without campaigning? Unspent funds carry over to your next turn.'
            : `Commit your plan for $${pending.reduce((sum, p) => sum + p.cost, 0).toFixed(0)}k and end your turn? Unspent funds carry over.`}
          confirmLabel="End turn"
          cancelLabel="Keep planning"
          onConfirm={doSubmit}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

function NativeTopRibbon({ timer, onOptions, onHome, onAbandon, onProfile }: {
  onProfile: (id: string) => void;
  timer: TurnTimerState;
  onOptions: () => void;
  onHome: () => void;
  onAbandon: () => void;
}) {
  const turn = useGameStore((s) => s.turn);
  const gameId = useGameStore((s) => s.gameId);
  const activePlayerIndex = useGameStore((s) => s.activePlayerIndex);
  const phase = useGameStore((s) => s.phase);
  const hungColleges = useGameStore((s) => s.hungColleges);
  const electionScheduled = useGameStore((s) => s.electionScheduled);
  const tickerDone = useGameStore((s) => s.resolutionTickerDone);
  const multiplayerMode = useGameStore((s) => s.multiplayerMode);
  const result = useElectoralResult();
  const pending = useActivePending();

  const players = useGameStore((s) => s.players);
  const colors = usePlayerColors();
  const activePlayer = useActivePlayer();
  // The "tap a state" prompt guides only until the first move is queued; after
  // that the queued chips in the dock carry the state, so drop the extra layer.
  const showInstruction =
    (phase === 'PLANNING' && pending.length === 0) || (phase === 'RESOLUTION' && !tickerDone);
  const instruction =
    phase === 'RESOLUTION'
      ? 'Reviewing moves'
      : phase === 'PLANNING'
        ? 'Tap a state to spend funds'
        : 'Election in progress';

  return (
    <>
      <button
        type="button"
        className="native-corner native-corner--left"
        onClick={() => { AudioManager.play('click'); if (multiplayerMode === 'online') onAbandon(); else onHome(); }}
        title={multiplayerMode === 'online' ? 'Leave online game' : 'Save campaign and return Home'}
      >
        {multiplayerMode === 'online' ? 'Exit' : 'Home'}
      </button>
      <button
        type="button"
        className="native-corner native-corner--right"
        onClick={onOptions}
      >
        Options
      </button>

      <div className="native-game-ribbon" aria-label="Turn status">
        <div className="game-scoreboard" aria-label="Electoral votes">
          {players.filter((p) => !p.eliminated).map((p) => (
            <button type="button" onClick={() => { AudioManager.play('click'); onProfile(p.id); }} aria-label={`View ${p.name}, ${result.evByPlayer[p.id] ?? 0} electoral votes`} key={p.id} className={`game-scoreboard__player${p.id === activePlayer?.id ? ' is-active' : ''}`} style={{ ['--p-color' as string]: colors[p.id]?.hex }}>
              <Portrait className="game-scoreboard__portrait" src={CANDIDATE_MAP[p.candidateId]?.portraitUrl ?? ''} initials={p.name.slice(0,2)} name={p.name} />
              <span className="game-scoreboard__name">{p.name}</span>
              <strong>{result.evByPlayer[p.id] ?? 0}<small> EV</small></strong>
              <span className="game-scoreboard__progress" aria-hidden="true"><i style={{ width: `${Math.min(100, (result.evByPlayer[p.id] ?? 0) / 270 * 100)}%` }} /></span>
            </button>
          ))}
        </div>
        <div className="native-game-ribbon__center">
          <span className="native-game-ribbon__turn">Round {turn}</span>
          <span className="native-game-ribbon__clock">{timer.display ?? '270 TO WIN'}</span>
          {hungColleges > 0 && <span className="native-game-ribbon__hung">{hungColleges} hung</span>}
        </div>
        <div className="native-game-ribbon__phase">
          {electionScheduled && phase === 'PLANNING' ? 'Election after this round' : phaseLabel(phase)}
        </div>
      </div>
      <NativeTurnButton key={`${gameId}:${turn}:${activePlayerIndex}:${phase}`} />
      {showInstruction && (
        <div className="native-game-instruction">{instruction}</div>
      )}
    </>
  );
}

function NativeActionStack({ onOpen }: { onOpen: (sheet: NativeSheet) => void }) {
  return (
    <div className="native-action-stack" data-tut="explore" aria-label="Game menus">
      <button type="button" className="native-round-action" onClick={() => { AudioManager.play('click'); onOpen('national'); }}>
        <GlobeIcon size={20} /><span>National</span>
      </button>
      <button type="button" className="native-round-action" onClick={() => { AudioManager.play('click'); onOpen('state'); }}>
        <RankingsIcon size={20} /><span>Coalitions</span>
      </button>
    </div>
  );
}

function NativePlayerTray({
  onOpenProfile,
  onOpenWallet,
}: {
  onOpenProfile: (playerId: string) => void;
  onOpenWallet: () => void;
}) {
  const phase = useGameStore((s) => s.phase);
  const activePlayer = useActivePlayer();
  const pending = useActivePending();
  const cash = useActiveNationalCash();
  const result = useElectoralResult();
  const colors = usePlayerColors();
  const cancelAllocation = useGameStore((s) => s.cancelAllocation);

  const candidate = activePlayer ? CANDIDATE_MAP[activePlayer.candidateId] : null;
  const totalCommitted = pending.reduce((s, p) => s + p.cost, 0);
  const displayedCash = useAnimatedNumber(cash, 200);
  const chips = useMemo(
    () => Object.entries(pending.reduce<Record<string, { kind: 'state' | 'national'; rungs: number; cost: number }>>(
      (acc, p) => {
        if (!acc[p.targetId]) acc[p.targetId] = { kind: p.kind, rungs: 0, cost: 0 };
        acc[p.targetId].rungs += p.rungs;
        acc[p.targetId].cost += p.cost;
        return acc;
      },
      {},
    )),
    [pending],
  );

  if (!activePlayer || !candidate || phase !== 'PLANNING') return null;

  return (
    <div className="native-player-dock">
      <div className="native-active-tray" style={{ ['--p-color' as string]: colors[activePlayer.id]?.hex }}>
        <button type="button" className="game-player-identity" onClick={() => { AudioManager.play('click'); onOpenProfile(activePlayer.id); }} aria-label={`View ${activePlayer.name}`}>
          <Portrait className="native-active-tray__img" src={candidate.portraitUrl} initials={candidate.portrait} name={activePlayer.name} />
          <span><small>YOUR CAMPAIGN</small><strong>{activePlayer.name}</strong></span>
        </button>
        <div className="native-active-tray__score"><strong>{result.evByPlayer[activePlayer.id] ?? 0}</strong><span>Electors</span></div>
        <button type="button" className="native-active-tray__cash" onClick={() => { AudioManager.play('click'); onOpenWallet(); }} aria-label={`Available budget $${cash.toFixed(0)}k. Open coalition reserves`}>
          <span>Available budget</span><strong>${displayedCash.toFixed(0)}k</strong>
          {totalCommitted > 0 && <em>${totalCommitted.toFixed(0)}k queued</em>}
        </button>
      </div>

      <div className="native-alloc-rail" aria-label="Queued allocations">
        {chips.length === 0 ? (
          <span className="native-alloc-empty">Tap a state to campaign</span>
        ) : (
          chips.map(([tid, item]) => (
            <button
              key={tid}
              type="button"
              className="native-alloc-chip"
              onClick={() => { AudioManager.play('quit'); cancelAllocation(item.kind, tid); }}
              title={`Tap to clear ${tid}`}
              aria-label={`Cancel moves in ${tid}`}
            >
              <span className="native-alloc-chip__x" aria-hidden><CloseIcon size={13} /></span>
              {tid} +{item.rungs} · ${item.cost.toFixed(0)}k
            </button>
          ))
        )}
        <ClearPlanButton />
      </div>
    </div>
  );
}

function NativeStateGroupProgressList({
  highlightedGroupId,
  onHighlightGroup,
}: {
  highlightedGroupId: string | null;
  onHighlightGroup: (id: string | null) => void;
}) {
  const allPlayers = useGameStore((s) => s.players);
  const rungs = useGameStore((s) => s.rungs);
  const reachSeq = useGameStore((s) => s.reachSeq);
  const dominance = useGameStore((s) => s.stateGroupDominance);
  const activePlayer = useActivePlayer();
  const colors = usePlayerColors();
  const groupWallets = useGameStore((s) =>
    activePlayer
      ? (s.workingCash[activePlayer.id]?.groupWallets ?? activePlayer.groupWallets)
      : null,
  );

  const activePlayers = allPlayers.filter((p) => !p.eliminated);

  return (
    <div className="native-sg-progress-list">
      {STATE_GROUPS.map((group) => {
        const { evByPlayer, totalEV } = groupDominanceProgress(group, rungs, reachSeq, activePlayers);
        const neededEV = Math.floor(totalEV / 2) + 1;
        const dominantId = dominance[group.id] ?? null;
        const topEV = Math.max(0, ...activePlayers.map((player) => evByPlayer[player.id] ?? 0));
        const active = highlightedGroupId === group.id;
        const displayName = groupDisplayName(group);

        return (
          <button
            key={group.id}
            type="button"
            className={`native-sg-row${active ? ' is-active' : ''}`}
            onClick={() => onHighlightGroup(active ? null : group.id)}
          >
            <span className="native-sg-row__icon-wrap" aria-hidden>
              <img
                className="native-sg-row__icon"
                src={groupImageUrl('state', group.id)}
                alt=""
                draggable={false}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  e.currentTarget.nextElementSibling?.removeAttribute('hidden');
                }}
              />
              <span className="native-sg-row__icon-fallback" hidden>{group.id.slice(0, 2).toUpperCase()}</span>
            </span>
            <span className="native-sg-row__name">{displayName}</span>
            <span className="native-sg-row__cash">+${group.bonusPayout}k/turn</span>
            <strong className="native-sg-row__wallet">${(groupWallets?.[group.id] ?? 0).toFixed(0)}k</strong>
            <span className="native-sg-row__track" aria-hidden>
              {activePlayers.map((player) => {
                const ev = evByPlayer[player.id] ?? 0;
                const pct = neededEV > 0 ? Math.min(100, (ev / neededEV) * 100) : 0;
                const hex = colors[player.id]?.hex ?? 'var(--muted)';
                return (
                  <span
                    key={player.id}
                    className="native-sg-row__player-bar"
                    title={`${player.name}: ${ev}/${neededEV} EV`}
                  >
                    <span
                      className="native-sg-row__player-fill"
                      style={{ width: `${pct}%`, background: hex }}
                    />
                  </span>
                );
              })}
            </span>
            <span className="native-sg-row__ev">
              {dominantId ? 'Dominant' : `${topEV}/${neededEV} EV`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function NativeGameSheet({
  sheet,
  onClose,
  onAbandon,
  highlightedGroupId,
  onHighlightGroup,
  walletPlayerId,
  onNewGame,
}: {
  sheet: NativeSheet;
  onClose: () => void;
  onAbandon: () => void;
  highlightedGroupId: string | null;
  onHighlightGroup: (id: string | null) => void;
  walletPlayerId: string | null;
  onNewGame: () => void;
}) {
  const colors = usePlayerColors();

  if (!sheet) return null;

  const title = {
    national: 'National Groups',
    state: 'State Coalitions',
    options: 'Options',
    wallet: 'Coalition Reserves',
  }[sheet];

  return (
    <Sheet
      side="bottom"
      onClose={onClose}
      label={title}
      className={`native-game-sheet native-game-sheet--${sheet}`}
      backdropClassName="native-game-sheet-backdrop"
    >
      <div className="native-game-sheet__header">
        <h2>{title}</h2>
        <button type="button" className="native-game-sheet__close" onClick={onClose} aria-label="Close">
          <CloseIcon size={18} />
        </button>
      </div>

        {sheet === 'national' && (
          <div className="native-game-sheet__body">
            <Sidebar />
          </div>
        )}

        {sheet === 'state' && (
          <div className="native-game-sheet__body native-game-sheet__body--state">
            <NativeStateGroupProgressList
              highlightedGroupId={highlightedGroupId}
              onHighlightGroup={(id) => {
                AudioManager.play('click');
                onHighlightGroup(id);
              }}
            />
          </div>
        )}

        {sheet === 'wallet' && walletPlayerId && (
          <div className="native-game-sheet__body native-game-sheet__body--wallet">
            <WalletDrawer
              playerId={walletPlayerId}
              color={colors[walletPlayerId]}
              onClose={onClose}
            />
          </div>
        )}

        {sheet === 'options' && (
          <div className="native-game-sheet__body native-game-options">
            <SfxVolumeBar />
            <MusicVolumeBar />
            <div className="native-game-options__row">
              <HelpButton />
              <button type="button" className="native-game-options__button" onClick={onNewGame}>New campaign</button>
              <button type="button" className="native-game-options__button" onClick={() => { AudioManager.play('click'); onAbandon(); }}>
                <CloseIcon size={16} /> Abandon campaign
              </button>
            </div>
          </div>
        )}
    </Sheet>
  );
}

function NativeResolutionSheet() {
  const phase = useGameStore((s) => s.phase);
  const tickerDone = useGameStore((s) => s.resolutionTickerDone);

  if (phase !== 'RESOLUTION' || !tickerDone) return null;

  return (
    <>
      <div className="native-resolution-backdrop" aria-hidden />
      <section className="native-resolution-sheet" aria-label="Turn results">
        <ResolutionRecap className="resolution--native-sheet" />
      </section>
    </>
  );
}

export function NativeGameHud({ timer, highlightedGroupId, onHighlightGroup, onHome, onAbandon, onNewGame }: NativeGameHudProps) {
  const phase = useGameStore((s) => s.phase);
  const isOpeningCampaign = useGameStore((s) => s.isOpeningCampaign);
  const activePlayer = useActivePlayer();
  const [sheet, setSheet] = useState<NativeSheet>(null);
  const [profilePlayerId, setProfilePlayerId] = useState<string | null>(null);

  // Background music is owned globally (started on app launch in App), so the
  // in-game HUD no longer starts/stops it — it just plays continuously and is
  // controlled via the Music dial in the options sheet.

  function openSheet(next: NativeSheet) {
    setSheet((current) => (current === next ? null : next));
  }

  function closeSheet() {
    AudioManager.play('quit');
    setSheet(null);
  }

  return (
    <div className="native-game-hud game-only">
      <NativeTopRibbon onProfile={setProfilePlayerId} timer={timer} onOptions={() => openSheet('options')} onHome={onHome} onAbandon={onAbandon} />
      {phase === 'PLANNING' && (
        <>
          {!isOpeningCampaign && (
            <div className="native-coach-banner">
              <CampaignCoach />
            </div>
          )}
          <NativeActionStack onOpen={openSheet} />
          <NativePlayerTray
            onOpenProfile={setProfilePlayerId}
            onOpenWallet={() => openSheet('wallet')}
          />
        </>
      )}
      <NativeResolutionSheet />
      <NativeGameSheet
        sheet={sheet}
        onClose={closeSheet}
        onAbandon={onAbandon}
        highlightedGroupId={highlightedGroupId}
        onHighlightGroup={onHighlightGroup}
        walletPlayerId={activePlayer?.id ?? null}
        onNewGame={onNewGame}
      />
      {profilePlayerId && (
        <PlayerProfileModal
          playerId={profilePlayerId}
          onClose={() => setProfilePlayerId(null)}
        />
      )}
    </div>
  );
}
