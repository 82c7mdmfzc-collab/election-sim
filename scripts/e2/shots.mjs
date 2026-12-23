/**
 * Screenshots of real screens in a prepared match.
 *   node scripts/e2/shots.mjs <outDir> [scene,scene…] [WxH,WxH…]
 * Needs the dev server (port 5199, or E2_URL).
 * App Store sizes, as PNG:
 *   E2_PNG=1 E2_SCALE=3 E2_NOTCH=1 node scripts/e2/shots.mjs <outDir> state,coalitions 912x420
 *   E2_PNG=1 E2_SCALE=2 node scripts/e2/shots.mjs <outDir> state,coalitions 1366x1024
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
  window.__store = useGameStore; window.__planBot = planBot;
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

/** `setup` leaves the store on window so later steps can run synchronously. */
const inStore = (page, fn) => page.evaluate((src) => { new Function('S', 'planBot', src)(window.__store, window.__planBot); }, fn);
/** Commit a real hard-bot plan for every seat. */
const play = (page) => inStore(page, 'const s=S.getState(); s.players.forEach((p)=>{S.setState((x)=>({pendingByPlayer:{...x.pendingByPlayer,[p.id]:planBot({...s,players:s.players.map((q)=>({...q,botDifficulty:"hard"}))},{...p,botDifficulty:"hard"})}}))}); S.setState({activePlayerIndex:s.players.length-1}); S.getState().submitTurn();');
const finish = async (page) => { for (let i = 0; i < 20; i++) { await play(page); await inStore(page, 'if (S.getState().phase === "RESOLUTION") S.getState().confirmResolution()'); await wait(60); if (await page.evaluate(() => window.__store.getState().phase !== 'PLANNING')) break; } };

const CAREER = { played: 23, won: 14, setup: { candidateId: 'harris', opponents: 1, difficulty: 'medium', mode: 'quick', timer: null }, medals: { harris: ['easy', 'medium', 'hard'], trump: ['easy', 'medium'], tooley: ['easy'], lincoln: ['easy', 'medium', 'hard', 'impossible'] }, challenges: ['harris', 'trump'], versus: { trump: { w: 6, l: 4 }, lincoln: { w: 2, l: 1 } }, best: { ev: 412, closest: 3, fastest: 8 },
  games: [['harris', true, 312, ['trump'], 'hard', 'quick'], ['lincoln', false, 214, ['jfk', 'trump'], 'impossible', 'standard'], ['trump', true, 291, ['harris'], 'medium', 'daily']].map(([candidateId, won, ev, rivals, difficulty, kind], i) => ({ id: `g${i}`, at: 1766000000000 - i * 9e7, candidateId, won, ev, margin: 40, rounds: 8, rivals, difficulty, kind })) };
const nav = async (page, text) => { await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((b) => b.textContent.includes(t)), { timeout: 8000 }, text); await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t)).click(), text); await wait(650); };
/** Home as a returning guest sees it. */
const home = async (page) => { await page.evaluate((c) => localStorage.setItem('elector-career-v1', JSON.stringify(c)), CAREER); await page.reload({ waitUntil: 'networkidle2' }); await page.click('.landing__guest'); await page.waitForSelector('.hm-nav'); await wait(700); };

/** Pretend to be signed in, without touching the server. */
const online = (page) => page.evaluate(async () => {
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/hooks/useProfile.ts')).pop();
  const { useProfile } = await import(loaded ?? '/src/hooks/useProfile.ts');
  useProfile.setState({ guest: false, displayName: 'mapmaker', accountChecked: true, userId: null });
});

const scenes = {
  /** Season, goals and records for a signed-in player. */
  season: async (p) => { await home(p); await online(p); await nav(p, 'Career'); await nav(p, 'Season'); },
  ranks: async (p) => { await home(p); await online(p); await nav(p, 'Career'); await nav(p, 'World ranks'); },
  confirm: async (p) => { await setup(p, ['harris', 'trump']); await p.click('.rb-menu'); await wait(300); await nav(p, 'Concede'); },
  colorblind: async (p) => { await p.evaluate(async () => { (await import('/src/utils/localPrefs.ts')).setColorblindMode(true); (await import('/src/utils/appearance.ts')).applyAppearancePrefs(); }); await setup(p, ['harris', 'trump', 'lincoln', 'tooley']); },
  board: async (p) => { await setup(p, ['harris', 'trump']); },
  state: async (p) => { await setup(p, ['harris', 'trump']); await wait(300); await tapState(p, 'PA'); await wait(200); await p.evaluate(() => document.querySelector('.act--one')?.click()); },
  plan: async (p) => { await setup(p, ['harris', 'trump']); for (const s of ['OH', 'GA']) { await tapState(p, s); await wait(150); await p.evaluate(() => document.querySelector('.act--one')?.click()); } await p.evaluate(() => document.querySelector('.rl-x')?.click()); },
  four: async (p) => { await setup(p, ['harris', 'trump', 'lincoln', 'tooley']); },
  money: async (p) => { await setup(p, ['harris', 'trump']); await wait(300); await p.click('.till'); },
  election: async (p) => { await setup(p, ['harris', 'trump']); await wait(300); await p.click('button.rb-day'); },
  open: async (p) => { await setup(p, ['harris', 'trump']); await wait(300); await tapState(p, 'MO'); },
  coalitions: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.click('.tabs button'); await wait(200); await p.evaluate(() => document.querySelectorAll('.grp')[0]?.click()); },
  networks: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.click('.tabs button:nth-child(2)'); },
  rival: async (p) => { await setup(p, ['harris', 'trump']); await wait(900); await p.evaluate(() => document.querySelectorAll('.rb-seat')[1]?.click()); },
  ability: async (p) => { await setup(p, ['trump', 'harris']); await wait(900); await p.evaluate(() => document.querySelector('.abil')?.click()); },
  menu: async (p) => { await setup(p, ['harris', 'trump']); await p.click('.rb-menu'); },
  recap: async (p) => { await setup(p, ['harris', 'trump']); await play(p); await wait(300); },
  recapdone: async (p) => { await setup(p, ['harris', 'trump']); await play(p); await wait(6500); },
  final: async (p) => { await setup(p, ['harris', 'trump']); await inStore(p, 'S.setState({ electionScheduled: true })'); await wait(300); },
  night: async (p) => { await setup(p, ['harris', 'trump']); await finish(p); await wait(5200); },
  nightover: async (p) => { await setup(p, ['harris', 'trump']); await finish(p); await wait(1500); await p.click('.night'); await wait(700); },
  results: async (p) => { await setup(p, ['harris', 'trump']); await finish(p); await wait(1500); await p.click('.night'); await wait(700); await p.click('.night-third button'); await wait(1200); },
  /** Longest names and most rows. */
  results4: async (p) => { await setup(p, ['washington', 'trump', 'lincoln', 'starmer']); await finish(p); await wait(1500); await p.click('.night'); await wait(700); await p.click('.night-third button'); await wait(1200); },
  front: async () => {},
  home: async (p) => { await home(p); },
  resume: async (p) => { await setup(p, ['harris', 'trump']); await p.click('.rb-menu'); await nav(p, 'Save and leave'); },
  setup: async (p) => { await home(p); await nav(p, 'Single player'); },
  more: async (p) => { await home(p); await nav(p, 'Single player'); await nav(p, 'More options'); },
  local: async (p) => { await home(p); await nav(p, 'Multiplayer'); await nav(p, 'Pass and play'); },
  friends: async (p) => { await home(p); await nav(p, 'Multiplayer'); },
  daily: async (p) => { await home(p); await nav(p, 'Daily Race'); },
  candidates: async (p) => { await home(p); await nav(p, 'Candidates'); },
  career: async (p) => { await home(p); await nav(p, 'Career'); },
  history: async (p) => { await home(p); await nav(p, 'Career'); await nav(p, 'Past campaigns'); },
  goals: async (p) => { await home(p); await nav(p, 'Career'); await nav(p, 'Goals'); },
  store: async (p) => { await home(p); await nav(p, 'Store'); },
  online: async (p) => { await home(p); await nav(p, 'Multiplayer'); await nav(p, 'Online'); },
  looks: async (p) => { await home(p); await nav(p, 'Store'); await nav(p, 'Looks'); },
  file: async (p) => { await home(p); await nav(p, 'Store'); await p.click('.st-card'); await wait(400); },
  signin: async (p) => { await home(p); await p.click('.hm-id'); await p.waitForSelector('.signin'); await wait(300); },
  help: async (p) => { await home(p); await p.click('.hm-gear'); await nav(p, 'How to play'); },
  lobby: async (p) => { await home(p); await online(p); await nav(p, 'Multiplayer'); await nav(p, 'Online'); },
  host: async (p) => { await home(p); await online(p); await nav(p, 'Multiplayer'); await nav(p, 'Online'); await nav(p, 'Host a game'); await p.click('.mp-roster button'); },
  join: async (p) => { await home(p); await online(p); await nav(p, 'Multiplayer'); await nav(p, 'Online'); await nav(p, 'Join a game'); },
  settings: async (p) => { await home(p); await p.click('.hm-gear'); },
  intro: async (p) => { await home(p); await nav(p, 'Play again'); await p.waitForSelector('.vs'); },
  guide: async (p) => { await p.evaluate(() => 0); await p.click('.landing__guest'); await p.waitForSelector('.vs'); await p.click('.vs'); await p.waitForSelector('.tip'); await wait(500); },
  handoff: async (p) => { await setup(p, ['harris', 'trump']); await inStore(p, 'S.setState((s)=>({players:s.players.map((q)=>({...q,isBot:false})),activePlayerIndex:1,handoffAckKey:null}))'); await wait(300); },
};
const want = sceneArg && sceneArg !== 'all' ? sceneArg.split(',') : Object.keys(scenes);
const browser = await puppeteer.launch({ headless: 'shell' });
/** Five pages at a time: more than that starves the browser and captures half-loaded screens. */
const queue = [...want];
let failed = 0;
const shoot = async (name) => {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  if (!['guide', 'first'].includes(name)) await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, firstRunCoachDismissed: true, guidedOnboardingDone: true })));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
      // E2_NOTCH=1 applies an iPhone's camera and home-bar insets, which a plain browser reports as zero.
      if (process.env.E2_NOTCH) await (await page.createCDPSession()).send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, bottom: 21, top: 0 } });
  await page.goto(url, { waitUntil: 'networkidle2' });
  if (!['front', 'guide'].includes(name)) await page.click('.landing__guest').catch(() => {});
  await wait(400);
  try { await scenes[name](page); } catch (e) { failed++; console.log(name, 'FAILED', e.message.split('\n')[0], await page.evaluate(() => document.body.innerText.slice(0, 200))); }
  for (const [w, h] of sizes) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: Number(process.env.E2_SCALE) || (w < 1000 ? 2 : 1) });
    await wait(700);
    await page.screenshot(process.env.E2_PNG ? { path: `${out}/${name}-${w}x${h}.png` } : { path: `${out}/${name}-${w}x${h}.jpg`, type: 'jpeg', quality: 82 });
    // Text cut off sideways: scores in the results table, labels in a row of choices.
    const cut = await page.evaluate(() => [...document.querySelectorAll('.res-scroll, .res-rank td, .pick button, .pick > div, .night-seat b')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className || e.tagName}:${e.textContent.slice(0, 20)}`));
    if (cut.length) { failed++; console.log(name, `${w}x${h}`, 'CUT OFF', cut); }
    if (name === 'board') console.log(w, h, 'map', await page.evaluate(() => { const r = document.querySelector('.bd-map')?.getBoundingClientRect(); return r ? `${Math.round((r.width * r.height) / innerWidth / innerHeight * 100)}%` : 'none'; }));
  }
  await page.browserContext().close();
};
await Promise.all(Array.from({ length: 5 }, async () => { for (let n = queue.shift(); n; n = queue.shift()) await shoot(n); }));
await browser.close();
if (failed) { console.error(`${failed} scenes failed`); process.exit(1); }
