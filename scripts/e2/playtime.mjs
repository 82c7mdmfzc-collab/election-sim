/**
 * How long does a campaign really take? Plays whole matches through the interface in
 * real time (taps, animations, recaps and election night all unskipped) at a stated
 * reading pace, and reports the clock from the first board to the results screen.
 *   node scripts/e2/playtime.mjs            needs the dev server (5199 or E2_URL)
 * The pace is an assumption, so this is not a substitute for timing real players.
 */
import puppeteer from 'puppeteer';
const url = process.env.E2_URL ?? 'http://localhost:5199/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Seconds: look over the board each round, weigh each state, read each recap after it finishes. */
const PACES = { brisk: { survey: 4, state: 1.6, recap: 1 }, typical: { survey: 9, state: 3, recap: 3 }, careful: { survey: 16, state: 4.5, recap: 5 } };
const RUNS = [['quick', 'brisk', 1], ['quick', 'typical', 1], ['quick', 'careful', 1], ['quick', 'typical', 3], ['standard', 'typical', 1], ['standard', 'careful', 1]];

const browser = await puppeteer.launch({ headless: 'shell', protocolTimeout: 60000, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`;

async function play(mode, paceName, rivals) {
  const pace = PACES[paceName];
  const page = await (await browser.createBrowserContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 844, height: 390 });
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true })));
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.click('.landing__guest');
  await page.waitForSelector('.hm-main');
  await page.evaluate(async ({ mode, rivals }) => {
    const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/game/store.ts')).pop();
    const { useGameStore } = await import(loaded ?? '/src/game/store.ts');
    const { CANDIDATE_MAP } = await import('/src/game/candidates.ts');
    const { planBot } = await import('/src/game/campaign.ts');
    const ids = ['harris', 'trump', 'lincoln', 'tooley'].slice(0, rivals + 1);
    useGameStore.getState().startGame(ids.map((i) => CANDIDATE_MAP[i]), null, Object.fromEntries(ids.slice(1).map((i) => [i, 'medium'])), { mode, modifierIds: [] });
    window.__s = useGameStore;
    // Which moves to make; the taps below are what actually makes them.
    window.__idea = () => { const s = useGameStore.getState(); const me = s.players[0]; return planBot({ ...s, players: s.players.map((p) => ({ ...p, botDifficulty: 'medium' })) }, { ...me, botDifficulty: 'medium' }).map((m) => ({ kind: m.kind, id: m.targetId, n: m.rungs })); };
  }, { mode, rivals });
  await page.waitForSelector('.vs', { hidden: true, timeout: 20000 });
  const start = Date.now();
  let taps = 0, rounds = 0;
  const tap = async (sel) => { const ok = await page.evaluate((s) => { const el = document.querySelector(s); if (!el || el.disabled) return false; el.click(); return true; }, sel); if (ok) taps++; await wait(260); return ok; };
  const tapState = async (id) => { await page.evaluate((s) => document.querySelector(`.mv-s[data-state="${s}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id); taps++; };
  for (;;) {
    await page.waitForFunction(() => document.querySelector('.res') || document.querySelector('.tabs'), { timeout: 60000 });
    if (await page.$('.res')) break;
    rounds++;
    await wait(pace.survey * 1000);
    const moves = new Map();
    for (const m of await page.evaluate(() => window.__idea())) if (m.kind === 'state') moves.set(m.id, (moves.get(m.id) ?? 0) + m.n);
    for (const [id, n] of moves) {
      await tapState(id);
      await wait(pace.state * 1000);
      for (let i = 0; i < n; i++) if (!(await tap('.act--one'))) break;
      await tap('.rl-x');
    }
    await tap('.commit');
    if (await page.$('.commit.is-asking')) { await wait(700); await tap('.commit.is-asking'); }
    await page.waitForFunction(() => document.querySelector('.res') || document.querySelector('.night') || document.querySelector('.rc .commit:not([disabled])'), { timeout: 60000 });
    if (await page.$('.rc .commit')) { await wait(pace.recap * 1000); await tap('.rc .commit'); }
    // Election night plays itself; press on only when it offers to.
    await page.waitForFunction(() => {
      if (document.querySelector('.res') || document.querySelector('.tabs')) return true;
      document.querySelector('.night-third button')?.click(); return false;
    }, { timeout: 90000, polling: 400 });
  }
  const ms = Date.now() - start;
  const end = await page.evaluate(() => { const s = window.__s.getState(); return { winner: s.electionResult?.winner, me: s.players[0].id }; });
  console.log(`${mode.padEnd(8)} ${paceName.padEnd(7)} v ${rivals}: ${clock(ms)}  ${rounds} rounds, ${Math.round(taps / rounds)} taps a round, ${end.winner === end.me ? 'won' : 'lost'}${errors.length ? `  ERRORS ${errors.join(' | ')}` : ''}`);
}
const done = await Promise.allSettled(RUNS.map(async (r, i) => { await wait(i * 1500); return play(...r); }));
await browser.close();
const bad = done.filter((d) => d.status === 'rejected');
for (const b of bad) console.error('FAILED', b.reason?.message);
process.exit(bad.length ? 1 : 0);
