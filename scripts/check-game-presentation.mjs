/** UI regression checks against the local Vite dev server (port 5174, or ELECTOR_URL).
 * Fixtures modify only the isolated browser's local game store, never an account.
 * Screenshots are written outside the repository for visual inspection.
 */
import puppeteer from 'puppeteer';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.env.ELECTOR_URL ?? 'http://127.0.0.1:5174';
const output = join(tmpdir(), 'elector-presentation');
const screenshots = process.argv.includes('--screenshots');
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ headless: 'shell', protocolTimeout: 30000 });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Every size the game promises to support. */
const SIZES = [[568, 320], [667, 375], [812, 375], [844, 390], [852, 393], [932, 430], [1194, 834], [1440, 900]];
const open = async (width, height, prefs = {}) => {
  const page = await (await browser.createBrowserContext()).newPage();
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(String(error)));
  await page.evaluateOnNewDocument((p) => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true, ...p })), prefs);
  await page.setViewport({ width, height });
  await page.goto(url, { waitUntil: 'networkidle2' });
  return page;
};
const shot = async (page, name) => { await pause(350); if (screenshots) await page.screenshot({ path: join(output, `${name}.png`) }); };
const need = (ok, message) => { if (!ok) throw new Error(message); };
/** Nothing scrolls the document, nothing interactive hangs off the screen, and no visible control is too small to tap. */
const fits = async (page, label) => {
  const bad = await page.evaluate(() => {
    const out = [];
    const el = document.scrollingElement;
    if (el.scrollWidth - el.clientWidth > 1 || el.scrollHeight - el.clientHeight > 1) out.push(`document overflow ${el.scrollWidth - el.clientWidth},${el.scrollHeight - el.clientHeight}`);
    const scrolls = (n) => { for (let p = n.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflow + getComputedStyle(p).overflowX + getComputedStyle(p).overflowY)) return p; return null; };
    for (const b of document.querySelectorAll('button, input, a[href]')) {
      const r = b.getBoundingClientRect(), s = getComputedStyle(b);
      if (!r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0' || b.closest('[aria-hidden="true"], .screen-layer--exit')) continue;
      const name = `${b.className || b.tagName} "${(b.textContent || b.ariaLabel || '').trim().slice(0, 24)}"`;
      if (!scrolls(b) && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1)) out.push(`off screen: ${name}`);
      if (b.type !== 'range' && b.tagName !== 'A' && (r.width < 30 || r.height < 30)) out.push(`too small ${Math.round(r.width)}x${Math.round(r.height)}: ${name}`);
    }
    return out;
  });
  need(!bad.length, `${label}: ${bad.slice(0, 6).join('; ')}`);
};
const tap = (page, id) => page.evaluate((state) => document.querySelector(`[data-state="${state}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id);
/** Start a match straight in the store (fixture only). */
const fixture = async (page, count, bots) => {
  await page.evaluate(async ({ count, bots }) => {
    // After a hot reload the app's store lives at a versioned URL; use the same one.
    const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/game/store.ts')).pop();
    const { useGameStore } = await import(loaded ?? '/src/game/store.ts');
    const { CANDIDATES } = await import('/src/game/candidates.ts');
    window.__store = useGameStore;
    const picks = CANDIDATES.slice(0, count);
    useGameStore.getState().startGame(picks, null, bots ? Object.fromEntries(picks.slice(1).map((c) => [c.id, 'easy'])) : undefined, { modifierIds: [] });
    useGameStore.getState().clearVersus();
  }, { count, bots });
  await page.waitForSelector('.commit', { visible: true });
  await pause(900);
};

const checks = {
  /** Front door, sign-in focus handling, Home and Setup at every size. */
  async shell() {
    const page = await open(1440, 900);
    await page.waitForSelector('.landing__guest', { visible: true });
    await fits(page, 'front'); await shot(page, 'front-desktop');
    await page.click('.landing__guest');
    await page.waitForSelector('.hm-main', { visible: true });
    for (const [w, h] of SIZES) { await page.setViewport({ width: w, height: h }); await pause(350); await fits(page, `home ${w}x${h}`); await shot(page, `home-${w}`); }
    await page.focus('.hm-id'); await page.keyboard.press('Enter');
    await page.waitForSelector('[role="dialog"]', { visible: true });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    need(await page.$eval('.hm-id', (el) => el === document.activeElement), 'Sign-in dialog did not restore focus');
    await page.locator('button::-p-text(Single player)').click();
    await page.waitForSelector('.su-match', { visible: true });
    for (const [w, h] of SIZES) { await page.setViewport({ width: w, height: h }); await pause(350); await fits(page, `setup ${w}x${h}`); await shot(page, `setup-${w}`); }
    return page;
  },
  /** Every primary control stays on screen with four campaigns, on web and native. */
  async board() {
    const page = await open(844, 390);
    await page.click('.landing__guest'); await page.waitForSelector('.hm-main');
    await fixture(page, 4, false);
    for (const native of [false, true]) {
      await page.evaluate((on) => document.documentElement.classList.toggle('native', on), native);
      for (const [w, h] of SIZES) {
        await page.setViewport({ width: w, height: h }); await pause(400);
        const label = `board ${w}x${h}${native ? ' native' : ''}`;
        await fits(page, label);
        const seen = await page.evaluate(() => ['.rb', '.rb-menu', '.rl', '.commit', '.tabs', '.mv-states'].filter((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return !r || !r.width || r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1; }));
        need(!seen.length, `${label}: missing or outside the screen: ${seen}`);
        const share = await page.evaluate(() => { const r = document.querySelector('.mv-states').getBoundingClientRect(); return r.width * r.height / innerWidth / innerHeight; });
        need(share >= (w === 844 ? 0.45 : 0.33), `${label}: map fills only ${Math.round(share * 100)}%`);
        await shot(page, `board-${w}`);
      }
    }
    return page;
  },
  /** Keyboard play, colour-blind and reduced motion, commit confirmation, private handoff. */
  async play() {
    const page = await open(568, 320);
    await page.click('.landing__guest'); await page.waitForSelector('.hm-main');
    await fixture(page, 2, false);
    await page.$eval('[data-state="CA"]', (el) => el.focus()); await page.keyboard.press('Enter');
    await page.waitForSelector('.act--one', { visible: true });
    need((await page.$eval('.rl', (el) => el.textContent)).includes('California'), 'Keyboard did not open California');
    await fits(page, 'state panel'); await shot(page, 'state-panel-compact');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.act--one', { hidden: true });
    need(await page.$eval('[data-state="CA"]', (el) => el === document.activeElement), 'State panel did not restore map focus');
    await page.setViewport({ width: 852, height: 393 });
    await page.evaluate(() => document.documentElement.classList.add('reduce-motion', 'cb-safe'));
    await page.click('.commit'); await page.waitForSelector('.commit.is-asking', { visible: true });
    await pause(450); // a faster second tap is ignored on purpose
    await page.click('.commit.is-asking');
    await page.waitForSelector('.handoff', { timeout: 3000 });
    need(!(await page.$('.plan-row')), 'The next player can see a plan behind the handoff');
    await fits(page, 'handoff'); await shot(page, 'local-handoff');
    return page;
  },
  /** The finished match at phone, compact and desktop sizes. */
  async results() {
    const page = await open(844, 390);
    await page.click('.landing__guest'); await page.waitForSelector('.hm-main');
    await fixture(page, 2, true);
    // Presentation-only final result; no signed-in account or remote writes.
    await page.evaluate(async () => {
      const { ALL_STATES } = await import('/src/game/statesData.ts');
      const { fullCount } = await import('/src/game/engine.ts');
      const state = window.__store.getState();
      const securedBy = Object.fromEntries(ALL_STATES.map((s, i) => [s.id, state.players[i % 3 ? 0 : 1].id]));
      const rungs = Object.fromEntries(ALL_STATES.map((s) => [s.id, { [securedBy[s.id]]: 12 }]));
      window.__store.setState({ securedBy, rungs, electionResult: fullCount({ ...state, securedBy, rungs }), phase: 'GAME_OVER', viewingGame: true });
    });
    await page.waitForSelector('.res', { visible: true });
    for (const [w, h] of SIZES) { await page.setViewport({ width: w, height: h }); await pause(350); await fits(page, `results ${w}x${h}`); await shot(page, `results-${w}`); }
    return page;
  },
  /** Upright phones are asked to rotate and nothing shows through. */
  async portrait() {
    const page = await open(844, 390);
    await page.emulate({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true }, userAgent: await browser.userAgent() });
    await pause(300); await shot(page, 'portrait');
    need(await page.evaluate(() => { const el = document.elementFromPoint(195, 422); return !!el?.closest('.orient-gate, [class*="orient"]'); }), 'Portrait gate does not cover the game');
    return page;
  },
};
let failed = 0;
try {
  await Promise.all(Object.entries(checks).map(async ([name, run]) => {
    try { const page = await run(); if (page.errors.length) throw new Error(page.errors.join('\n')); console.log(`PASS  ${name}`); }
    catch (error) { failed++; console.error(`FAIL  ${name}: ${error.message}`); }
  }));
} finally { await browser.close(); }
if (failed) process.exit(1);
console.log(`Presentation checks passed.${screenshots ? ` Screenshots: ${output}` : ' Use --screenshots to capture images.'}`);
