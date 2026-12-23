/**
 * Screenshots of real screens in a prepared match.
 *   node scripts/e2/shots.mjs <outDir> [scene,scene…] [WxH,WxH…]
 * Needs the dev server (port 5199, or E2_URL).
 */
import puppeteer from 'puppeteer';
import { mkdirSync } from 'node:fs';
const [out = 'docs/elector-2/after', sceneArg, sizeArg] = process.argv.slice(2);
const url = process.env.E2_URL ?? 'http://localhost:5199/';
mkdirSync(out, { recursive: true });
const ALL = [[568,320],[667,375],[812,375],[844,390],[852,393],[932,430],[1194,834],[1440,900]];
const sizes = sizeArg ? sizeArg.split(',').map((s) => s.split('x').map(Number)) : ALL;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const setup = async (page, seats, mode) => page.evaluate(async ({ seats, mode }) => {
  // After hot reloads the app's store lives at a versioned URL; use the same one.
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/game/store.ts')).pop();
  const { useGameStore } = await import(loaded ?? '/src/game/store.ts');
  const { CANDIDATE_MAP } = await import('/src/game/candidates.ts');
  const { planBot } = await import('/src/game/campaign.ts');
  const { resolveTurn } = await import('/src/game/engine.ts');
  const st = useGameStore.getState();
  st.startGame(seats.map((i) => CANDIDATE_MAP[i]), null, Object.fromEntries(seats.slice(1).map((i) => [i, 'hard'])), { seed: 'shots', mode });
  useGameStore.getState().clearVersus();
  // Play six real rounds so the board holds a believable position.
  let s = useGameStore.getState();
  let g = { ...s, players: s.players.map((p) => ({ ...p, botDifficulty: 'hard' })) };
  for (let t = 1; t <= 6; t++) { const { state } = resolveTurn(g, Object.fromEntries(g.players.map((p) => [p.id, planBot(g, p)]))); g = { ...g, ...state, turn: t + 1 }; }
  const wc = Object.fromEntries(g.players.map((p) => [p.id, { nationalCash: p.nationalCash, groupWallets: { ...p.groupWallets } }]));
  useGameStore.setState({ ...g, players: g.players.map((p, i) => ({ ...p, isBot: i > 0 })), workingCash: wc, phase: 'PLANNING', activePlayerIndex: 0, viewingGame: true, handoffAckKey: `${g.turn}:0`, electionAlertOpen: false });
}, { seats, mode }).then(() => page.waitForSelector('.tabs button', { timeout: 15000 })).then(() => wait(500));
const tapState = async (page, id) => { await page.waitForSelector(`[data-state="${id}"]`, { timeout: 8000 }); return page.evaluate((id) => document.querySelector(`[data-state="${id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id); };

const scenes = {
  board: async (p) => { await setup(p, ['harris', 'trump']); },
  state: async (p) => { await setup(p, ['harris', 'trump']); await wait(300); await tapState(p, 'PA'); await wait(200); await p.evaluate(() => document.querySelector('.act--one')?.click()); },
  plan: async (p) => { await setup(p, ['harris', 'trump']); for (const s of ['OH', 'GA']) { await tapState(p, s); await wait(150); await p.evaluate(() => document.querySelector('.act--one')?.click()); } await p.evaluate(() => document.querySelector('.rl-x')?.click()); },
  coalitions: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.click('.tabs button'); await wait(200); await p.evaluate(() => document.querySelectorAll('.grp')[5]?.click()); },
  networks: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.click('.tabs button:nth-child(2)'); },
  rival: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.evaluate(() => document.querySelectorAll('.rb-seat')[1]?.click()); },
  ability: async (p) => { await setup(p, ['trump', 'harris']); await wait(900); await p.evaluate(() => document.querySelector('.abil')?.click()); },
  menu: async (p) => { await setup(p, ['harris', 'trump']); await p.click('.rb-menu'); },
  four: async (p) => { await setup(p, ['tooley', 'trump', 'harris', 'lincoln']); },
};
const want = sceneArg && sceneArg !== 'all' ? sceneArg.split(',') : Object.keys(scenes);
const browser = await puppeteer.launch({ headless: 'shell' });
await Promise.all(want.map(async (name) => {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, firstRunCoachDismissed: true, guidedOnboardingDone: true })));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.click('.landing__guest').catch(() => {});
  await wait(400);
  try { await scenes[name](page); } catch (e) { console.log(name, 'FAILED', e.message.split('\n')[0], await page.evaluate(() => document.body.innerText.slice(0, 200))); }
  for (const [w, h] of sizes) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: w < 1000 ? 2 : 1 });
    await wait(700);
    await page.screenshot({ path: `${out}/${name}-${w}x${h}.jpg`, type: 'jpeg', quality: 82 });
    if (name === 'board') console.log(w, h, 'map', await page.evaluate(() => { const r = document.querySelector('.mv-shadow')?.getBoundingClientRect(); return r ? `${Math.round((r.width * r.height) / innerWidth / innerHeight * 100)}%` : 'none'; }));
  }
}));
await browser.close();
