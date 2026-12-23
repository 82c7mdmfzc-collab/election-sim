/**
 * Solo smoke test: a guest starts a campaign, invests by tapping the map, commits,
 * sees the round play out and reaches the next one.
 *   npm run dev -- --port 5174   (or set ELECTOR_URL)
 */
import puppeteer from 'puppeteer';
const url = process.env.ELECTOR_URL ?? 'http://127.0.0.1:5174';
const browser = await puppeteer.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true })));
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.click('.landing__guest');
  await page.waitForSelector('.hm-main', { visible: true });
  await page.locator('button::-p-text(Single player)').click();
  await page.waitForSelector('.su-match', { visible: true });
  await page.locator('.su-match .btn--main::-p-text(Start)').click();
  await page.waitForSelector('.vs', { visible: true });
  await page.click('.vs');
  await page.waitForSelector('.commit', { visible: true });
  // Invest through the map itself, not the store.
  await page.waitForSelector('.vs', { hidden: true });
  for (const state of ['OH', 'IA']) {
    await page.waitForFunction((id) => document.querySelector(`[data-state="${id}"]`), {}, state);
    await page.evaluate((id) => document.querySelector(`[data-state="${id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), state);
    await page.waitForSelector('.act--one:not([disabled])', { visible: true });
    await page.click('.act--one');
    await page.click('.rl-x');
    await page.waitForSelector('.plan-row', { visible: true });
  }
  const planned = await page.$$eval('.plan-row', (rows) => rows.length);
  if (planned !== 2) throw new Error(`expected 2 planned moves, found ${planned}`);
  // Most of the money is unspent, so committing must ask once before it goes through.
  await page.click('.commit');
  await page.waitForSelector('.commit.is-asking', { visible: true });
  if (await page.$('.rc')) throw new Error('committed without the unspent-cash confirmation');
  // An accidental double tap must not answer the question.
  await page.click('.commit.is-asking');
  if (!(await page.$('.commit.is-asking')) || await page.$('.rc')) throw new Error('a double tap ended the turn');
  await new Promise((r) => setTimeout(r, 450));
  await page.click('.commit.is-asking');
  await page.waitForSelector('.rc', { visible: true, timeout: 15000 });
  await page.click('.rc');
  await page.waitForSelector('.rc .commit:not([disabled])', { visible: true });
  await page.click('.rc .commit');
  await page.waitForFunction(() => !document.querySelector('.rc') && document.querySelector('.commit'), { timeout: 8000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('election-sim-storage-v5')).state);
  if (saved.turn !== 2 || saved.phase !== 'PLANNING') throw new Error(`expected round 2 planning, got ${saved.phase} ${saved.turn}`);
  if (saved.rulesVersion !== 3) throw new Error('campaign is not on Rules 3');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('SMOKE PASS: guest → home → setup → invest on the map → confirm → recap → round 2');
} finally {
  await browser.close();
}
