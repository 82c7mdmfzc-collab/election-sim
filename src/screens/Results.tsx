/** The morning after: who won, why, what you earned and one big Rematch button. */
import { useEffect, useMemo, useState } from 'react';
import { CANDIDATE_MAP } from '../game/candidates';
import { shareFramePalette } from '../game/cosmetics';
import { STATE_GROUPS } from '../game/config';
import { ALL_STATES } from '../game/statesData';
import { useGameStore, usePlayerColors } from '../game/store';
import { lessons, isCarried } from '../game/story';
import { DEFAULT_VICTORY_MESSAGE_ID, isVictoryMessageAvailable, victoryMessageText } from '../game/victoryMessages';
import type { BotDifficulty } from '../game/types';
import { MapView, type Tiles } from '../board/MapView';
import { useViewer } from '../board/useBoard';
import { RewardReveal } from '../components/RewardReveal';
import { Medals } from '../ui/Art';
import { bustOf, headOf } from '../ui/cast';
import { LEVEL } from '../ui/posters';
import { recordCampaign } from '../utils/career';
import { CHALLENGES } from '../game/challenges';
import { useProfile } from '../hooks/useProfile';
import { inkVars } from '../ui/ink';
import { track } from '../utils/analytics';
import { AudioManager } from '../utils/audioManager';
import { motionReduced } from '../utils/appearance';
import { getSelectedShareFrame, getSelectedVictoryMessage } from '../utils/localPrefs';
import { dramaticEvent, renderShareCardSvg, shareCardDims, shareLine, sharePng, svgToPngBlob } from '../utils/shareImage';
import './night.css';

function useShare() {
  const [busy, setBusy] = useState(false);
  const colors = usePlayerColors();
  const unlocked = useProfile((s) => s.profile.unlockedCharacters);
  const picked = getSelectedVictoryMessage();
  // Only a line the player chose themselves goes on the card. There is no default speech.
  const speech = picked !== DEFAULT_VICTORY_MESSAGE_ID && isVictoryMessageAvailable(picked, unlocked) ? victoryMessageText(picked) : undefined;
  async function share() {
    if (busy) return;
    setBusy(true);
    const s = useGameStore.getState();
    const result = s.electionResult;
    const winner = s.players.find((p) => p.id === result?.winner);
    const outcomeWord = winner ? 'win' : 'hung';
    try {
      AudioManager.play('click');
      track('share_started', { surface: 'victory', share_type: 'result_card', variant: 'portrait', result: outcomeWord });
      const stateColors: Record<string, string> = {};
      for (const st of ALL_STATES) {
        const pid = result?.stateLeaders?.[st.id] ?? s.securedBy[st.id];
        if (pid && colors[pid]) stateColors[st.id] = colors[pid].hex;
      }
      const ev = winner ? result!.evByPlayer[winner.id] ?? 0 : 0;
      const line = s.modifiers?.winThreshold ?? 270;
      const secured = winner ? Object.values(s.securedBy).filter((p) => p === winner.id).length : 0;
      const coalitions = winner ? Object.values(s.stateGroupDominance).filter((p) => p === winner.id).length : 0;
      const real = winner ? CANDIDATE_MAP[winner.candidateId]?.name : undefined;
      const frame = getSelectedShareFrame();
      const svg = renderShareCardSvg({
        winnerName: winner?.name ?? null, winnerEV: ev, line: shareLine(winner?.name ?? null, ev), stateColors, variant: 'portrait',
        theme: shareFramePalette(frame), subtitle: real && real !== winner?.name ? `as ${real}` : undefined,
        highlight: dramaticEvent({ winnerName: winner?.name ?? null, secured, coalitions }), message: winner ? speech : undefined,
        marginOver270: winner ? Math.max(0, ev - line) : undefined, securedStates: winner ? secured : undefined, coalitions: winner ? coalitions : undefined,
        runnerUpEV: winner ? Math.max(0, ...s.players.filter((p) => p.id !== winner.id).map((p) => result!.evByPlayer[p.id] ?? 0)) : undefined,
      });
      const { width, height } = shareCardDims('portrait');
      const outcome = await sharePng({
        blob: await svgToPngBlob(svg, width, height), filename: 'elector-result-portrait.png', title: 'Elector', url: 'https://playelector.com',
        text: winner ? `${winner.name} just won my Elector game with ${ev} electoral votes.` : 'Nobody won my Elector game.',
      });
      const method = outcome === 'shared' ? 'native_share' : 'download';
      track('share_completed', { surface: 'victory', share_type: 'result_card', variant: 'portrait', method, result: outcomeWord });
      track('result_shared', { surface: 'victory', variant: 'portrait', frame, result: outcomeWord, method, ev });
    } catch (err) {
      console.error('share-card failed', err);
      track('share_failed', { surface: 'victory', share_type: 'result_card', variant: 'portrait', reason_category: 'render_or_share_error' });
    } finally { setBusy(false); }
  }
  return { share, busy };
}

export function Results() {
  const store = useGameStore();
  const me = useViewer();
  const colors = usePlayerColors();
  const { share, busy } = useShare();
  const result = store.electionResult;
  const winner = store.players.find((p) => p.id === result?.winner) ?? null;
  const online = store.multiplayerMode === 'online';
  const passAndPlay = !online && store.players.filter((p) => !p.isBot).length > 1;
  const forfeit = !!result?.forfeitVictors?.length;
  const won = passAndPlay || winner?.id === me.id || (result?.forfeitVictors?.includes(me.id) ?? false);
  const ink = (id: string) => inkVars(colors[id]?.id);
  const hero = winner ?? me;
  const [news] = useState(() => recordCampaign(useGameStore.getState(), Date.now()));
  const reasons = useMemo(() => (result && winner && !forfeit ? lessons(useGameStore.getState(), result, passAndPlay ? winner.id : me.id) : []), [result, winner, me.id, passAndPlay, forfeit]);
  const ranked = [...store.players].sort((a, b) => (result?.evByPlayer[b.id] ?? 0) - (result?.evByPlayer[a.id] ?? 0));

  // Replay: every lead change of the campaign, half a second a round.
  const margin = winner ? (result?.evByPlayer[winner.id] ?? 0) - Math.max(0, ...ranked.filter((p) => p.id !== winner.id).map((p) => result?.evByPlayer[p.id] ?? 0)) : 0;
  const history = useMemo(() => store.history ?? [], [store.history]);
  const [round, setRound] = useState<number | null>(null);
  useEffect(() => {
    if (round == null) return;
    const t = window.setTimeout(() => setRound(round >= history.length ? null : round + 1), round >= history.length ? 900 : motionReduced() ? 900 : 620);
    return () => window.clearTimeout(t);
  }, [round, history.length]);
  const tiles = useMemo(() => {
    const out: Tiles = {};
    if (round != null) {
      history.slice(0, round).forEach((h, i) => h.flips.forEach(([s, p]) => { out[s] = { owner: colors[p]?.id, level: 2, fx: i === round - 1 ? 'flip' : undefined, beat: round }; }));
      return out;
    }
    for (const s of ALL_STATES) {
      const o = result?.stateLeaders[s.id];
      if (o) out[s.id] = { owner: colors[o]?.id, level: store.securedBy[s.id] === o ? 3 : isCarried(store, s.id, o) ? 2 : 1 };
    }
    return out;
  }, [round, history, colors, result, store]);

  useEffect(() => { AudioManager.stop('tick'); }, []);

  function rematch() {
    AudioManager.play('confirm');
    if (online) { store.returnToMenu(); return; }
    const chosen = store.players.map((p) => CANDIDATE_MAP[p.candidateId]).filter(Boolean);
    if (chosen.length < 2) { store.reset(); return; }
    const bots: Record<string, BotDifficulty> = {};
    for (const p of store.players) if (p.isBot && p.botDifficulty) bots[p.candidateId] = p.botDifficulty;
    store.startGame(chosen, store.turnTimeLimit, bots, { mode: store.mode, headlines: store.headlines });
  }

  return (
    <div className={`res${won ? ' is-won' : ' is-lost'}`} style={ink(hero.id)}>
      <section className="res-hero">
        <div>
          <small>{passAndPlay ? 'President-elect' : won ? 'You won' : winner ? 'You lost' : 'No winner'}</small>
          <h1>{hero.name}</h1>
          <p>{forfeit ? 'Everyone else left the race' : winner ? <><b>{result?.evByPlayer[winner.id]}</b> votes, {margin} ahead</> : 'The race ended without a result'}</p>
        </div>
        <img className="res-art" src={bustOf(hero.candidateId)} alt="" />
      </section>
      <section className="res-map">
        <MapView tiles={tiles} quiet />
        {history.length > 1 && <button type="button" className="res-replay" onClick={() => { AudioManager.play('click'); setRound(round == null ? 0 : null); }}>{round == null ? 'Replay' : `Round ${Math.min(round, history.length) || 1}`}</button>}
      </section>
      <section className="res-side">
        <div className="res-scroll">
          <table className="res-rank">
            <thead><tr><th scope="col">Campaign</th><th scope="col">Secured</th><th scope="col">Coalitions</th><th scope="col">Votes</th></tr></thead>
            <tbody>{ranked.map((p) => (
              <tr key={p.id} style={ink(p.id)}>
                <th scope="row"><img src={headOf(p.candidateId)} alt="" />{p.name.split(' ').slice(-1)[0]}</th>
                <td>{Object.values(store.securedBy).filter((o) => o === p.id).length}</td>
                <td>{STATE_GROUPS.filter((g) => store.stateGroupDominance[g.id] === p.id).length}</td>
                <td><b>{result?.evByPlayer[p.id] ?? 0}</b></td>
              </tr>
            ))}</tbody>
          </table>
          {(news.medals.length > 0 || news.challenge || news.records.length > 0) && (
            <ul className="res-news">
              {news.medals.length > 0 && <li><Medals won={news.medals} fresh={news.medals} only /><span>{news.medals.map((m) => LEVEL[m]).join(' and ')} beaten as {me.name.split(' ').slice(-1)[0]}</span></li>}
              {news.challenge && <li>Challenge done: {CHALLENGES[news.challenge].title}</li>}
              {news.records.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
          {reasons.map((l) => <div key={l.title} className="res-why"><strong>{l.title}</strong><p>{l.text}</p></div>)}
          <RewardReveal />
        </div>
        <div className="res-acts">
          <button type="button" className="btn btn--main" onClick={rematch}>{online ? 'New lobby' : 'Rematch'}</button>
          <button type="button" className="btn" onClick={() => { AudioManager.play('click'); store.returnToMenu(); }}>Home</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void share()}>{busy ? 'Preparing' : 'Share'}</button>
        </div>
      </section>
    </div>
  );
}
