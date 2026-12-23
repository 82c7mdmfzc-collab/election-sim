/** Candidate select and match setup. One screen for solo, pass and play, the Daily Race and browsing. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ABILITIES, ARCHETYPES } from '../game/abilities';
import { CANDIDATES, CANDIDATE_MAP, isCandidateAvailable, type CandidateDef } from '../game/candidates';
import { candidateForRules } from '../game/candidateRules';
import { MASTERY_SCALE_V2, candidateAtMastery, masteryProgress } from '../game/candidateMastery';
import { CHALLENGES } from '../game/challenges';
import { NATIONAL_GROUP_MAP, STATE_GROUP_MAP, groupDisplayName } from '../game/config';
import { dailyDateKey, getDailyChallengeConfig, getDailyRival, resolveDailyOpponents } from '../game/dailyChallenge';
import type { DailyLeaderboardResult } from '../game/dailyRankings';
import { MODIFIERS, MODIFIER_MAP, dailyModifierId } from '../game/modifiers';
import { personalityOf } from '../game/personalities';
import { getDailyLeaderboardRemote, getDailyStatusRemote } from '../game/profile';
import type { CampaignMode } from '../game/rules';
import { useGameStore } from '../game/store';
import { pickRivals } from './rivals';
import type { BotDifficulty } from '../game/types';
import { useCampaignStart } from '../hooks/useCampaignStart';
import { useProfile } from '../hooks/useProfile';
import { LockIcon } from '../components/icons';
import { Portrait } from '../components/Portrait';
import { LEVEL, Medals } from '../ui/Art';
import { inkOf } from '../ui/ink';
import { Pick, Screen } from '../ui/Screen';
import { track } from '../utils/analytics';
import { AudioManager } from '../utils/audioManager';
import { MEDALS, getCareer, saveSetup } from '../utils/career';
import { getDailyChallengeLocal } from '../utils/localPrefs';

export type SetupKind = 'solo' | 'local' | 'daily' | 'browse';
const TITLE: Record<SetupKind, string> = { solo: 'New campaign', local: 'Pass and play', daily: 'Daily Race', browse: 'Candidates' };
const TIMERS = [{ value: null, label: 'Off' }, { value: 60, label: '60s' }, { value: 90, label: '90s' }, { value: 120, label: '2m' }] as const;
const LEVELS = MEDALS.map((m) => ({ value: m, label: LEVEL[m] }));
const MODES: readonly { value: CampaignMode; label: string }[] = [{ value: 'quick', label: 'Quick' }, { value: 'standard', label: 'Full' }];
const surname = (c: CandidateDef) => c.name.split(' ').slice(-1)[0];

const groupName = (id: string) => { const g = STATE_GROUP_MAP[id] ?? NATIONAL_GROUP_MAP[id]; return g ? groupDisplayName(g) : id; };
export function traits(c: CandidateDef): { good: string[]; bad: string[] } {
  const all = [
    ...Object.entries(c.affinities).map(([id, n]) => ({ n, text: `${groupName(id)} ${Math.round(Math.abs(n) * 100)}% ${n > 0 ? 'cheaper' : 'dearer'}` })),
    ...Object.entries(c.payoutModifiers).map(([id, n]) => ({ n, text: `${groupName(id)} pays ${Math.round(Math.abs(n) * 100)}% ${n > 0 ? 'more' : 'less'}` })),
  ].sort((a, b) => Math.abs(b.n) - Math.abs(a.n));
  return { good: all.filter((t) => t.n > 0).map((t) => t.text), bad: all.filter((t) => t.n < 0).map((t) => t.text) };
}

export function Setup({ kind, onBack, onShop }: { kind: SetupKind; onBack: () => void; onShop: () => void }) {
  const unlocked = useProfile((s) => s.profile.unlockedCharacters);
  const mastery = useProfile((s) => s.profile.candidateMastery);
  const startGame = useGameStore((s) => s.startGame);
  const startDaily = useGameStore((s) => s.startDailyChallenge);
  const { requestStart, confirmation } = useCampaignStart();
  const [career] = useState(getCareer);
  const today = useMemo(() => dailyDateKey(), []);
  const banned = kind === 'daily' ? getDailyRival(today).id : null;
  const free = (c: CandidateDef) => isCandidateAvailable(c, unlocked);

  const [setup, setSetup] = useState(career.setup);
  const [count, setCount] = useState(2);
  const [seat, setSeat] = useState(0);
  const [seats, setSeats] = useState<string[]>(() => CANDIDATES.filter(free).slice(0, 4).map((c) => c.id));
  const [levels, setLevels] = useState<Record<string, BotDifficulty>>({});
  const [climate, setClimate] = useState<string>('');
  const [more, setMore] = useState(false);
  const [full, setFull] = useState(false);
  const [viewing, setViewing] = useState(() => {
    const want = kind === 'local' ? seats[0] : setup.candidateId;
    const c = CANDIDATE_MAP[want];
    return c && c.id !== banned && free(c) ? c.id : CANDIDATES.find((x) => x.id !== banned && free(x))!.id;
  });
  const c = CANDIDATE_MAP[viewing];
  const locked = !free(c), barred = c.id === banned;
  const taken = kind === 'local' ? seats.slice(0, count).indexOf(c.id) : -1;
  const [swap, setSwap] = useState(0);
  const rivals = useMemo(() => pickRivals(viewing, setup.opponents + swap).slice(swap), [viewing, setup.opponents, swap]);

  function view(id: string) {
    AudioManager.play('click');
    setViewing(id);
    const x = CANDIDATE_MAP[id];
    if (!free(x) || id === banned) return;
    if (kind === 'solo') setSetup({ ...setup, candidateId: id });
    if (kind === 'local') {
      // Taking someone else's candidate swaps the two seats.
      const other = seats.indexOf(id);
      const next = [...seats];
      if (other >= 0) next[other] = seats[seat];
      next[seat] = id;
      setSeats(next);
    }
  }
  const step = (d: number) => { const i = CANDIDATES.findIndex((x) => x.id === viewing); view(CANDIDATES[(i + d + CANDIDATES.length) % CANDIDATES.length].id); };
  const downX = useRef(0);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [viewing]);

  function start() {
    AudioManager.play('confirm');
    if (kind === 'daily') {
      track('daily_challenge_started', { date_key: today, candidate_id: c.id, opponent_count: getDailyChallengeConfig(today).opponentCount, bot_difficulty: getDailyChallengeConfig(today).difficulty, replayed: getDailyChallengeLocal().lastPlayedDate === today });
      startDaily(c, today);
      return;
    }
    const modifierIds = climate ? [climate] : [];
    if (kind === 'local') { startGame(seats.slice(0, count).map((id) => CANDIDATE_MAP[id]), setup.timer, undefined, { mode: setup.mode, modifierIds }); return; }
    saveSetup({ ...setup, candidateId: c.id });
    startGame([c, ...rivals], setup.timer, Object.fromEntries(rivals.map((r) => [r.id, levels[r.id] ?? setup.difficulty])), { mode: setup.mode, modifierIds });
  }

  const a = ABILITIES[c.id];
  const levelled = candidateForRules(kind === 'daily' ? c : candidateAtMastery(c, mastery, MASTERY_SCALE_V2), 2);
  const t = traits(levelled);
  const rank = masteryProgress(c, mastery);
  const challenge = CHALLENGES[c.id];

  return (
    <Screen title={TITLE[kind]} onBack={onBack} className={`su su--${kind}`}>
      <section className="su-face" style={{ ['--ink' as string]: inkOf(c.color) }} onPointerDown={(e) => { downX.current = e.clientX; }} onPointerUp={(e) => { const d = e.clientX - downX.current; if (Math.abs(d) > 36) step(d < 0 ? 1 : -1); }}>
        <Portrait key={c.id} className="su-portrait" src={c.portraitUrl} initials={c.portrait} name={c.name} />
        <Medals won={career.medals[c.id] ?? []} />
      </section>
      <section className="su-about" key={c.id}>
        <h2>{c.name}</h2>
        <p className="su-tag">{c.tagline.split(' — ')[0].replace(/\.$/, '')}</p>
        <div className="su-move"><i className={`sig sig--${a.archetype}`} aria-hidden /><span><strong>{a.name}</strong><small>{ARCHETYPES[a.archetype].effect}</small>{full && <small className="su-counter">Beat it: {ARCHETYPES[a.archetype].counter}</small>}</span></div>
        <ul className="su-traits">
          {t.good.slice(0, full ? 9 : 2).map((x) => <li key={x}>{x}</li>)}
          {t.bad.slice(0, full ? 9 : 1).map((x) => <li key={x} className="is-bad">{x}</li>)}
          {t.bad.length === 0 && <li>No weak spots</li>}
        </ul>
        <button type="button" className="su-full" onClick={() => { AudioManager.play('click'); setFull(!full); }}>{full ? 'Show less' : 'Full briefing'}</button>
      </section>
      <div className="su-strip" ref={strip}>
        {CANDIDATES.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === viewing} aria-label={x.name} className={`${free(x) ? '' : 'is-locked'}${x.id === banned ? ' is-barred' : ''}`} style={{ ['--ink' as string]: inkOf(x.color) }} onClick={() => view(x.id)}>
            <Portrait src={x.portraitUrl} initials={x.portrait} name="" />{!free(x) && <LockIcon size={14} />}{kind === 'local' && seats.slice(0, count).includes(x.id) && <b>{seats.indexOf(x.id) + 1}</b>}
          </button>
        ))}
      </div>
      <aside className="su-match">
        <div className="su-scroll">
          {kind === 'solo' && !more && <>
            <Pick label="Length" value={setup.mode} options={MODES} onPick={(mode) => setSetup({ ...setup, mode })} />
            <Pick label="Rivals" value={setup.opponents} options={[1, 2, 3].map((n) => ({ value: n, label: String(n) }))} onPick={(opponents) => setSetup({ ...setup, opponents })} />
            <Pick label="Difficulty" value={setup.difficulty} options={LEVELS} onPick={(difficulty) => { setLevels({}); setSetup({ ...setup, difficulty }); }} />
            <button type="button" className="su-rivals" onClick={() => { AudioManager.play('click'); setSwap((swap + 1) % 6); }} aria-label={`Against ${rivals.map((r) => r.name).join(', ')}. Tap to change`}>
              <span>{rivals.map((r) => <Portrait key={r.id} src={r.portraitUrl} initials={r.portrait} name="" />)}</span>
              <small>{rivals.length === 1 ? `${rivals[0].name}: ${personalityOf(rivals[0].id).name}` : rivals.map(surname).join(', ')}</small><u>Swap</u>
            </button>
          </>}
          {kind === 'local' && !more && <>
            <Pick label="Players" value={count} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} onPick={(n) => { setCount(n); setSeat(Math.min(seat, n - 1)); }} />
            <ol className="su-seats">{seats.slice(0, count).map((id, i) => (
              <li key={i}><button type="button" aria-pressed={i === seat} onClick={() => { AudioManager.play('click'); setSeat(i); setViewing(id); }}><Portrait src={CANDIDATE_MAP[id].portraitUrl} initials="" name="" /><span>Player {i + 1}<small>{CANDIDATE_MAP[id].name}</small></span></button></li>
            ))}</ol>
            <Pick label="Length" value={setup.mode} options={MODES} onPick={(mode) => setSetup({ ...setup, mode })} />
          </>}
          {more && <>
            <Pick label="Turn timer" value={setup.timer} options={TIMERS} onPick={(timer) => setSetup({ ...setup, timer })} />
            {kind === 'solo' && setup.opponents > 1 && rivals.map((r) => <Pick key={r.id} label={r.name} value={levels[r.id] ?? setup.difficulty} options={LEVELS} onPick={(d) => setLevels({ ...levels, [r.id]: d })} />)}
            <label className="su-climate"><span>Campaign climate</span>
              <select value={climate} onChange={(e) => setClimate(e.target.value)}><option value="">Normal</option>{MODIFIERS.filter((m) => m.id !== 'ground_game').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <small>{climate ? MODIFIER_MAP[climate].description : 'No special conditions'}</small></label>
          </>}
          {kind === 'daily' && <DailyBrief today={today} me={c.id} />}
          {kind === 'browse' && <div className="su-file">
            <strong>Medals</strong><Medals won={career.medals[c.id] ?? []} labels />
            <strong>{challenge.title}</strong><p className={career.challenges.includes(c.id) ? 'is-done' : ''}>{career.challenges.includes(c.id) ? 'Done. ' : ''}{challenge.text}</p>
            <strong>Mastery level {rank.level}</strong><p>{rank.isMax ? 'Highest level reached' : `${rank.nextThreshold - rank.xp} XP to level ${rank.level + 1}`}</p><span className="su-bar"><i style={{ width: `${rank.pct}%` }} /></span>
          </div>}
        </div>
        {(kind === 'solo' || kind === 'local') && <button type="button" className="su-more" onClick={() => { AudioManager.play('click'); setMore(!more); }}>{more ? 'Back to match' : `More options${climate || setup.timer ? ' (on)' : ''}`}</button>}
        {locked
          ? <button type="button" className="btn btn--main" onClick={() => { AudioManager.play('click'); onShop(); }}>Unlock in the Store</button>
          : kind === 'browse' ? <button type="button" className="btn btn--main" onClick={() => { saveSetup({ ...setup, candidateId: c.id }); AudioManager.play('confirm'); onBack(); }}>Run as {surname(c)}</button>
          : <button type="button" className="btn btn--main su-go" disabled={barred || (kind === 'local' && taken < 0)} onClick={() => requestStart(start)}>{barred ? 'Today’s rival' : 'Start'}</button>}
      </aside>
      {confirmation}
    </Screen>
  );
}

function DailyBrief({ today, me }: { today: string; me: string }) {
  const userId = useProfile((s) => s.userId);
  const cfg = getDailyChallengeConfig(today);
  const rival = getDailyRival(today);
  const twist = MODIFIER_MAP[dailyModifierId(today)];
  const [status, setStatus] = useState(getDailyChallengeLocal);
  const [board, setBoard] = useState<DailyLeaderboardResult | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void getDailyStatusRemote().then((s) => { if (live && s) setStatus(s); });
    void getDailyLeaderboardRemote(today, 5).then((b) => { if (live && b) setBoard(b); });
    return () => { live = false; };
  }, [today, userId]);
  const field = resolveDailyOpponents(today, me);
  return (
    <div className="su-daily">
      <p>One map, one field, one day. Everyone faces the same race.</p>
      <ul>{field.map((o) => <li key={o.id}><Portrait src={o.portraitUrl} initials={o.portrait} name="" /><span>{o.name}<small>{o.id === rival.id ? 'Rival, double strengths' : LEVEL[cfg.difficulty]}</small></span></li>)}</ul>
      {twist && <div className="su-twist"><strong>{twist.name}</strong><small>{twist.description}</small></div>}
      <p className="su-note">{status.lastPlayedDate === today ? `Today: ${status.lastEv} votes, ${status.lastWonDate === today ? 'won' : 'lost'}` : cfg.turnTimeLimit ? `${cfg.turnTimeLimit}s a turn` : 'No turn timer'}{status.streak > 0 ? ` · ${status.streak}-day streak` : ''}</p>
      {board && board.rows.length > 0 && <ol>{board.rows.slice(0, 3).map((r) => <li key={r.rank}><span>{r.rank}. {r.name}</span><b>{r.ev}</b></li>)}</ol>}
    </div>
  );
}
