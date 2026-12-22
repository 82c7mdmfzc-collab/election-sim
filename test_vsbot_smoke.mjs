/** Solo smoke test against npm run dev -- --port 5174. */
import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true })));
  await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle2' });
  await page.click('.landing__guest');
  await page.waitForSelector('.home__hero');
  await page.click('.home__hero');
  await page.waitForSelector('.play-mode__modes');
  await page.locator('button::-p-text(Solo Campaign)').click();
  await page.waitForSelector('.setup--bot .setup__start');
  await page.click('.setup--bot .setup__start');
  await page.waitForSelector('.native-turn-button', { visible: true });
  await page.waitForSelector('.versus', { hidden: true });
  await page.click('.native-turn-button');
  await page.waitForSelector('.confirm-dialog .btn-cta', { visible: true });
  await page.click('.confirm-dialog .btn-cta');
  await page.waitForSelector('.round-resolution, .res-card, .resolution', { timeout: 15000 });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('SMOKE PASS: guest → lobby → solo setup → planning → confirmation → bot resolution');
} finally {
  await browser.close();
}
