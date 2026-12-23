/**
 * Slow-device and reduced-motion check. Slows the CPU 4x, then drags and zooms the map and
 * opens states while timing every frame. Then plays a round with reduced motion on.
 *   node scripts/e2/slow.mjs        E2_URL (default 5199). Measures desktop Chrome, not a phone GPU.
 */
import puppeteer from 'puppeteer';
const url = process.env.E2_URL ?? 'http://localhost:5199/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ headless: 'shell' });
const page = await browser.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true });
const open = async (prefs) => {
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.evaluate((p) => { localStorage.clear(); localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true, ...p })); }, prefs);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.click('.landing__guest'); await page.waitForSelector('.hm-main'); await page.click('.hm-main');
  await page.waitForSelector('.vs, .tabs'); await page.click('.vs').catch(() => {}); await page.waitForSelector('.tabs button'); await wait(800);
};
const frames = async (label, act) => {
  await page.evaluate(() => { const f = []; let last = performance.now(); window.__run = true; window.__f = f; const tick = (t) => { f.push(t - last); last = t; if (window.__run) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await act();
  const f = (await page.evaluate(() => { window.__run = false; return window.__f; })).slice(2).sort((a, b) => a - b);
  const q = (p) => Math.round(f[Math.floor((f.length - 1) * p)]);
  console.log(`${label.padEnd(24)} median ${q(.5)}ms  95th ${q(.95)}ms  worst ${q(1)}ms  (${f.length} frames)`);
};
await open({});
await page.emulateCPUThrottling(4);
await frames('zoom', async () => { await page.mouse.move(280, 200); for (let i = 0; i < 25; i++) { await page.mouse.wheel({ deltaY: -60 }); await wait(16); } });
await frames('drag', async () => { await page.mouse.down(); for (let i = 0; i < 60; i++) { await page.mouse.move(280 - i * 2, 200 + Math.sin(i / 8) * 20); } await page.mouse.up(); });
await frames('open states and invest', async () => { for (const id of ['OH', 'TX', 'CO', 'GA']) { await page.evaluate((id) => document.querySelector(`[data-state="${id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id); await wait(250); await page.evaluate(() => document.querySelector('.act--one')?.click()); await wait(200); } });
await page.emulateCPUThrottling(1);

await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await open({ reduceMotion: true });
await page.evaluate(() => document.querySelector('[data-state="OH"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
await wait(200); await page.evaluate(() => document.querySelector('.act--one').click()); await wait(200);
await page.click('.commit'); await wait(150); await page.evaluate(() => document.querySelector('.commit.is-asking')?.click());
await page.waitForSelector('.rc-beat', { timeout: 15000 }); await wait(400);
const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().duration > 50).map((a) => `${a.animationName ?? a.transitionProperty} on ${a.effect.target.className?.baseVal ?? a.effect.target.className}`));
console.log('reduced motion: beats shown', await page.$$eval('.rc-beat', (b) => b.length), '| still moving:', moving.length ? moving.join(', ') : 'nothing');
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
