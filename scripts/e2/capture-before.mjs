/** Captures the pre-2.0 screens. Needs a dev server; pass its URL as argv[2]. */
import puppeteer from 'puppeteer';
const url = process.argv[2] ?? 'http://localhost:5199/';
const out = 'docs/elector-2/before';
const sizes = [[568,320],[667,375],[812,375],[844,390],[852,393],[932,430],[1194,834],[1440,900]];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ headless: 'shell' });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, firstRunCoachDismissed: true })));
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
await page.goto(url, { waitUntil: 'networkidle2' });
const shot = async (n) => { await wait(500); await page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 78 }); };
await shot('title-844x390');
await page.click('.landing__guest'); await page.waitForSelector('.home__hero'); await wait(700); await shot('home-844x390');
await page.click('.home__hero'); await page.waitForSelector('.play-mode__modes');
await page.locator('button::-p-text(Solo Campaign)').click(); await page.waitForSelector('.roster-stage'); await wait(500); await shot('setup-844x390');
await page.evaluate(async () => {
  const { useGameStore } = await import('/src/game/store.ts');
  const { CANDIDATES } = await import('/src/game/candidates.ts');
  const { runDemo } = { runDemo: null };
  void runDemo;
  useGameStore.getState().startGame(CANDIDATES.slice(0, 2), null, undefined, { modifierIds: [] });
  useGameStore.getState().clearVersus();
  const s = useGameStore.getState();
  const a = s.players[0].id, b = s.players[1].id;
  const rungs = JSON.parse(JSON.stringify(s.rungs));
  const put = (ids, id, n) => ids.forEach((x, i) => { rungs[x][id] = n + (i % 3); });
  put(['TX','FL','OH','NC','GA','TN','AL','LA','MO'], a, 4); put(['CA','NY','IL','PA','WA','OR','MN','VA'], b, 4); put(['PA','MI'], a, 3);
  useGameStore.setState({ rungs, turn: 7, handoffAckKey: null, securedBy: { ...s.securedBy, TX: a } });
});
await wait(900);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /ready|continue|start/i.test(b.textContent ?? '') && b.closest('.handoff'))?.click());
for (const [w, h] of sizes) { await page.setViewport({ width: w, height: h, deviceScaleFactor: w < 1000 ? 2 : 1 }); await shot(`board-${w}x${h}`); }
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
await page.$eval('.rsm-geography[aria-label^="Pennsylvania,"]', (el) => el.focus()); await page.keyboard.press('Enter'); await shot('state-844x390');
await browser.close(); console.log('ok');
