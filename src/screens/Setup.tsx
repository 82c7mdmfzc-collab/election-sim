/** Candidate select and match setup. One screen for solo, pass and play, the Daily Race and browsing. */
import { briefOf, favoured } from '../game/briefs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ABILITIES, archetypeFor } from '../game/abilities';
import { CANDIDATES, CANDIDATE_MAP, isCandidateAvailable, type CandidateDef } from '../game/candidates';
import { candidateForRules } from '../game/candidateRules';
import { MASTERY_SCALE_V2, candidateAtMastery, masteryProgress } from '../game/candidateMastery';
import { CHALLENGES } from '../game/challenges';
import { dailyDateKey, getDailyChallengeConfig, getDailyRival, resolveDailyOpponents } from '../game/dailyChallenge';
import type { DailyLeaderboardResult } from '../game/dailyRankings';
import { MODIFIERS, MODIFIER_MAP, dailyModifierId, modifierText } from '../game/modifiers';
import { traits } from '../game/traits';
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
import { Medals } from '../ui/Art';
import { LEVEL } from '../ui/posters';
import { bustOf, headOf } from '../ui/cast';
import { inkVars, money } from '../ui/ink';
import { GroupMap } from '../board/MapView';
import { Pick, Screen } from '../ui/Screen';
import { track } from '../utils/analytics';
import { AudioManager } from '../utils/audioManager';
import { MEDALS, getCareer, saveSetup } from '../utils/career';
import { getDailyChallengeLocal, isHeadlinesEnabled } from '../utils/localPrefs';

export type SetupKind = 'solo' | 'local' | 'daily' | 'browse';
const TITLE: Record<SetupKind, string> = { solo: 'Single player', local: 'Pass and play', daily: 'Daily Race', browse: 'Candidates' };
const TIMERS = [{ value: null, label: 'Off' }, { value: 60, label: '60s' }, { value: 90, label: '90s' }, { value: 120, label: '2m' }] as const;
const LEVELS = MEDALS.map((m) => ({ value: m, label: LEVEL[m] }));
const MODES: readonly { value: CampaignMode; label: string }[] = [{ value: 'quick', label: 'Quick' }, { value: 'standard', label: 'Standard' }];
/** Measured in simulated play, so rounds only. Minutes wait for real players. */
const LENGTH: Record<CampaignMode, string> = { quick: 'Eight rounds, then the vote. States and coalitions come quicker.', standard: 'Ends when the whole map is claimed, usually 13 to 17 rounds.' };
const surname = (c: CandidateDef) => c.name.split(' ').slice(-1)[0];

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
  const [tab, setTab] = useState<'plan' | 'perks' | 'compare'>('plan');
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
    if (kind === 'local') { startGame(seats.slice(0, count).map((id) => CANDIDATE_MAP[id]), setup.timer, undefined, { mode: setup.mode, modifierIds, headlines: isHeadlinesEnabled() }); return; }
    saveSetup({ ...setup, candidateId: c.id });
    startGame([c, ...rivals], setup.timer, Object.fromEntries(rivals.map((r) => [r.id, levels[r.id] ?? setup.difficulty])), { mode: setup.mode, modifierIds, headlines: isHeadlinesEnabled() });
  }

  const mode = kind === 'daily' ? 'standard' : setup.mode;
  const inMatch = (x: CandidateDef, mine: boolean) => candidateForRules(mine && kind !== 'daily' ? candidateAtMastery(x, mastery, MASTERY_SCALE_V2) : x, 3, mode);
  const levelled = inMatch(c, true);
  const t = traits(levelled);
  const brief = briefOf(c.id);
  const ground = favoured(levelled);
  const other = kind === 'local' ? CANDIDATE_MAP[seats[(seat + 1) % count]] : kind === 'daily' ? getDailyRival(today) : rivals[0];
  const canCompare = other && other.id !== c.id;
  const rank = masteryProgress(c, mastery);
  const challenge = CHALLENGES[c.id];

  return (
    <Screen title={TITLE[kind]} onBack={onBack} className={`su su--${kind}`}>
      <section className="su-face" style={inkVars(c.color)} onPointerDown={(e) => { downX.current = e.clientX; }} onPointerUp={(e) => { const d = e.clientX - downX.current; if (Math.abs(d) > 36) step(d < 0 ? 1 : -1); }}>
        <Portrait key={c.id} className="su-portrait" src={bustOf(c.id)} initials={c.portrait} name={c.name} />
        <Medals won={career.medals[c.id] ?? []} />
      </section>
      <section className="su-about">
        <header><div><h2>{c.name}</h2><p className="su-tag">{brief.plan}</p></div>
          <GroupMap members={ground.good} /></header>
        <nav className="su-tabs">{([['plan', 'Strategy'], ['perks', 'Strengths'], ...(canCompare ? [['compare', `v ${surname(other)}`]] : [])] as ['plan' | 'perks' | 'compare', string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={k === tab} onClick={() => { AudioManager.play('click'); setTab(k); }}>{l}</button>)}</nav>
        <div className="su-read" key={`${c.id}${tab}`}>
          {(tab === 'plan' || (tab === 'compare' && !canCompare)) && <>
            <p>{brief.how}</p>
            <p><b>Opening.</b> {brief.opening}</p>
            <p className="su-quiet">{money(levelled.startingCash)} to start, {money(levelled.baseIncome ?? 250)} a round. The map shows the states that cost less.</p>
          </>}
          {tab === 'perks' && <>
            <ul className="su-traits">
              {t.good.map((x) => <li key={x}>{x}</li>)}
              {t.bad.map((x) => <li key={x} className="is-bad">{x}</li>)}
              {t.bad.length === 0 && <li>No weak ground</li>}
            </ul>
            <p className="su-quiet"><b>{ABILITIES[c.id].name}.</b> {archetypeFor(ABILITIES[c.id].archetype, 3).effect} Once per campaign.</p>
          </>}
          {tab === 'compare' && canCompare && <Compare a={levelled} b={inMatch(other, false)} />}
        </div>
      </section>
      <div className="su-strip" ref={strip}>
        {CANDIDATES.map((x) => (
          <button key={x.id} type="button" aria-pressed={x.id === viewing} aria-label={x.name} className={`${free(x) ? '' : 'is-locked'}${x.id === banned ? ' is-barred' : ''}`} style={inkVars(x.color)} onClick={() => view(x.id)}>
            <Portrait src={headOf(x.id)} initials={x.portrait} name="" />{!free(x) && <LockIcon size={14} />}{kind === 'local' && seats.slice(0, count).includes(x.id) && <b>{seats.indexOf(x.id) + 1}</b>}
          </button>
        ))}
      </div>
      <aside className="su-match">
        <div className="su-scroll">
          {kind === 'solo' && !more && <>
            <Pick label="Length" value={setup.mode} options={MODES} onPick={(mode) => setSetup({ ...setup, mode })} />
            <p className="su-note">{LENGTH[setup.mode]}</p>
            <Pick label="Rivals" value={setup.opponents} options={[1, 2, 3].map((n) => ({ value: n, label: String(n) }))} onPick={(opponents) => setSetup({ ...setup, opponents })} />
            <Pick label="Difficulty" value={setup.difficulty} options={LEVELS} onPick={(difficulty) => { setLevels({}); setSetup({ ...setup, difficulty }); }} />
            <button type="button" className="su-rivals" onClick={() => { AudioManager.play('click'); setSwap((swap + 1) % 6); }} aria-label={`Against ${rivals.map((r) => r.name).join(', ')}. Tap to change`}>
              <span>{rivals.map((r) => <Portrait key={r.id} src={headOf(r.id)} initials={r.portrait} name="" />)}</span>
              <small>{rivals.length === 1 ? `${rivals[0].name}, ${personalityOf(rivals[0].id).name.toLowerCase()}` : rivals.map(surname).join(', ')}</small><u>Swap</u>
            </button>
          </>}
          {kind === 'local' && !more && <>
            <Pick label="Players" value={count} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} onPick={(n) => { setCount(n); setSeat(Math.min(seat, n - 1)); }} />
            <ol className="su-seats">{seats.slice(0, count).map((id, i) => (
              <li key={i}><button type="button" aria-pressed={i === seat} onClick={() => { AudioManager.play('click'); setSeat(i); setViewing(id); }}><Portrait src={headOf(id)} initials="" name="" /><span>Player {i + 1}<small>{CANDIDATE_MAP[id].name}</small></span></button></li>
            ))}</ol>
            <Pick label="Length" value={setup.mode} options={MODES} onPick={(mode) => setSetup({ ...setup, mode })} />
            <p className="su-note">{LENGTH[setup.mode]}</p>
          </>}
          {more && <>
            <Pick label="Turn timer" value={setup.timer} options={TIMERS} onPick={(timer) => setSetup({ ...setup, timer })} />
            {kind === 'solo' && setup.opponents > 1 && rivals.map((r) => <Pick key={r.id} label={r.name} value={levels[r.id] ?? setup.difficulty} options={LEVELS} onPick={(d) => setLevels({ ...levels, [r.id]: d })} />)}
            <label className="su-climate"><span>Campaign climate</span>
              <select value={climate} onChange={(e) => setClimate(e.target.value)}><option value="">Normal</option>{MODIFIERS.filter((m) => m.id !== 'ground_game').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <small>{climate ? modifierText(MODIFIER_MAP[climate], 3) : 'No special conditions'}</small></label>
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

/** Two candidates side by side, on the numbers this match would use. */
function Compare({ a, b }: { a: CandidateDef; b: CandidateDef }) {
  const best = (c: CandidateDef) => traits(c).good[0] ?? 'No specialism';
  const worst = (c: CandidateDef) => traits(c).bad[0] ?? 'No weak ground';
  const rows: [string, string, string][] = [
    ['Start', money(a.startingCash), money(b.startingCash)], ['Each round', money(a.baseIncome ?? 250), money(b.baseIncome ?? 250)],
    ['Best at', best(a), best(b)], ['Weak at', worst(a), worst(b)], ['Plan', briefOf(a.id).plan, briefOf(b.id).plan],
  ];
  return <table className="su-vs"><thead><tr><td /><th>{surname(a)}</th><th>{surname(b)}</th></tr></thead><tbody>{rows.map(([k, x, y]) => <tr key={k}><th>{k}</th><td>{x}</td><td>{y}</td></tr>)}</tbody></table>;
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
      {twist && <div className="su-twist"><strong>{twist.name}</strong><small>{modifierText(twist, 3)}</small></div>}
      <ul>{field.map((o) => <li key={o.id}><Portrait src={headOf(o.id)} initials={o.portrait} name="" /><span>{o.name}<small>{o.id === rival.id ? 'Rival, double strengths' : LEVEL[cfg.difficulty]}</small></span></li>)}</ul>
      <p className="su-note">{status.lastPlayedDate === today ? `Today: ${status.lastEv} votes, ${status.lastWonDate === today ? 'won' : 'lost'}` : cfg.turnTimeLimit ? `${cfg.turnTimeLimit}s a turn` : 'No turn timer'}{status.streak > 0 ? ` · ${status.streak}-day streak` : ''}</p>
      {board && board.rows.length > 0 && <ol>{board.rows.slice(0, 3).map((r) => <li key={r.rank}><span>{r.rank}. {r.name}</span><b>{r.ev}</b></li>)}</ol>}
    </div>
  );
}
