/** UI regression checks against the local Vite dev server (port 5174).
 * Fixtures modify only the isolated browser's local game store, never an account.
 * Screenshots are written outside the repository for visual inspection.
 */
import puppeteer from 'puppeteer';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const output = join(tmpdir(), 'elector-presentation');
const screenshots = process.argv.includes('--screenshots');
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ headless: 'shell', protocolTimeout: 30000 });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true })));
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle2' });
  const shot = async (name) => { console.log('Checking',name); await pause(350); if (screenshots) await page.screenshot({ path: join(output, `${name}.png`) }); };
  const fits = async (label) => {
    const overflow = await page.evaluate(() => {
      const el = document.scrollingElement;
      return { x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight };
    });
    if (overflow.x > 1 || overflow.y > 1) throw new Error(`${label}: document overflow ${JSON.stringify(overflow)}`);
  };
  await shot('title-desktop');
  await page.click('.title-scene__signin');
  await page.waitForSelector('.title-account');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.title-account', { hidden: true });
  if (!await page.$eval('.title-scene__signin', (el) => el === document.activeElement)) throw new Error('Sign-in dialog did not restore focus');
  await page.click('.landing__guest');
  await page.waitForSelector('.home__hero');
  await fits('lobby'); await shot('lobby-desktop');
  await page.click('.home__hero');
  await page.waitForSelector('.play-mode__modes');
  await page.locator('button::-p-text(Solo Campaign)').click();
  await page.waitForSelector('.roster-stage');
  await fits('roster'); await shot('roster-desktop');
  await page.setViewport({ width: 568, height: 320 });
  await shot('roster-compact');
  await page.click('.setup__start');
  await page.waitForSelector('.shell');
  await page.waitForSelector('.versus', { hidden: true });
  await page.waitForSelector('.native-turn-button');
  await page.waitForSelector('.modroll', { hidden: true });
  // Reach a state by keyboard and ensure its contextual panel traps/restores focus.
  const state = '.rsm-geography[aria-label^="California,"]';
  await page.$eval(state, (el) => el.focus()); await page.keyboard.press('Enter');
  await page.waitForSelector('.state-card--pinned');
  if (!await page.$eval('.state-card--pinned', (el) => el.contains(document.activeElement))) throw new Error('State panel did not receive focus');
  await shot('state-panel-compact');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.state-card--pinned', { hidden: true });
  if (!await page.$eval(state, (el) => el === document.activeElement)) throw new Error('State panel did not restore map focus');
  await page.evaluate(() => { window.__presentationFixture = (async () => {
    const { useGameStore } = await import('/src/game/store.ts');
    const { CANDIDATES } = await import('/src/game/candidates.ts');
    useGameStore.getState().startGame(CANDIDATES.slice(0, 4), null, undefined, { modifierIds: [] });
    useGameStore.getState().clearVersus();
  })(); });
  await page.evaluate(() => window.__presentationFixture);
  await page.waitForSelector('.native-turn-button', { visible: true });
  for (const [name, width, height, native] of [['compact',568,320,false],['phone',852,393,true],['tablet',1024,768,true],['desktop',1440,900,false],['narrow',480,800,false]]) {
    await page.setViewport({ width, height });
    await page.evaluate((native) => document.documentElement.classList.toggle('native',native),native);
    await fits(name);
    const controlsFit = await page.$$eval('.native-turn-button, .native-active-tray__cash, .native-corner', (els) => els.length >= 4 && els.every(el => {
      const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1 && r.top>=0 && r.bottom<=innerHeight+1;
    }));
    if (!controlsFit) throw new Error(`${name}: a primary control is outside viewport`);
    await shot(`board-${name}`);
  }
  await page.setViewport({width:852,height:393});
  await page.evaluate(() => document.documentElement.classList.add('reduce-motion','cb-safe'));
  await page.click('.native-turn-button');
  await page.waitForSelector('.confirm-dialog');
  await page.click('.confirm-dialog .btn-cta');
  await page.waitForSelector('.handoff', { timeout:3000 });
  await shot('local-handoff');
  // Presentation-only final result fixture; no signed-in account or remote writes.
  await page.evaluate(() => { window.__presentationFixture = (async () => {
    const { useGameStore } = await import('/src/game/store.ts');
    const { ALL_STATES } = await import('/src/game/statesData.ts');
    const { tallyElectoralVotes } = await import('/src/game/engine.ts');
    const state=useGameStore.getState();
    const securedBy=Object.fromEntries(ALL_STATES.map(s=>[s.id,state.players[0].id]));
    const electionResult=tallyElectoralVotes({...state,securedBy});
    useGameStore.setState({securedBy,electionResult,phase:'GAME_OVER',viewingGame:true});
  })(); });
  await page.evaluate(() => window.__presentationFixture);
  await page.waitForSelector('.victory-podium'); await fits('victory'); await shot('victory-phone');
  await page.setViewport({width:568,height:320}); await fits('victory compact'); await shot('victory-compact');
  await page.setViewport({width:1440,height:900});await shot('victory-desktop');
  if(errors.length) throw new Error(errors.join('\n'));
  console.log(`Presentation checks passed.${screenshots ? ` Screenshots: ${output}` : ' Use --screenshots to capture images.'}`);
} finally { await browser.close(); }
