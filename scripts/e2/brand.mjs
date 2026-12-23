/**
 * Web icons and the link preview, drawn from the game's own mark, typeface and map.
 *   node scripts/e2/brand.mjs      (needs the dev server on 5199, or E2_URL)
 * Writes public/favicon.svg, public/icon-*.png, public/assets/brand/og-image.png and
 * the app icon sources in docs/elector-2.1/art/. To apply those to the native apps:
 *   scripts/apply-app-icon.sh
 */
import puppeteer from 'puppeteer';
import { mkdirSync, writeFileSync } from 'node:fs';
const url = process.env.E2_URL ?? 'http://localhost:5199/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The three result bars, centred. `pad` is the clear space around them as a share of the side. */
const icon = (pad, round = 0, { bg = '#16191D', ink } = {}) => {
  const h = 100 - pad * 2, k = h / 20, x = (100 - 16 * k) / 2;
  const bar = (y, w, fill) => `<rect x="${x.toFixed(2)}" y="${(pad + y * k).toFixed(2)}" width="${(w * k).toFixed(2)}" height="${(5.2 * k).toFixed(2)}" fill="${fill}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${bg ? `<rect width="100" height="100" rx="${round}" fill="${bg}"/>` : ''}${bar(0, 16, ink ?? '#F4F6F7')}${bar(7.4, 9.5, ink ?? '#D23B34')}${bar(14.8, 13, ink ?? '#2F6BD8')}</svg>`;
};
writeFileSync('public/favicon.svg', icon(23, 18));
mkdirSync('docs/elector-2.1/art', { recursive: true });
const browser = await puppeteer.launch({ headless: 'shell' });
const page = await browser.newPage();
for (const [path, size, svg] of [
  ['public/icon-16.png', 16, icon(16)], ['public/icon-32.png', 32, icon(18)], ['public/icon-180.png', 180, icon(21)], ['public/icon-192.png', 192, icon(21)], ['public/icon-512.png', 512, icon(21)],
  // Android may crop a maskable icon to its middle 80%.
  ['public/icon-maskable-512.png', 512, icon(28)], ['docs/elector-2.1/art/app-icon-1024.png', 1024, icon(21)], ['public/assets/brand/icon-1024.png', 1024, icon(21)],
  // Android shows only the middle two thirds of these layers, cut to the phone's own shape.
  ['docs/elector-2.1/art/android-foreground.png', 1024, icon(31, 0, { bg: null })], ['docs/elector-2.1/art/android-monochrome.png', 1024, icon(31, 0, { bg: null, ink: '#FFFFFF' })],
]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path, omitBackground: true });
}
// The preview shows a real position from a real match, on the real map.
await page.setViewport({ width: 1200, height: 630 });
await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true })));
await page.goto(url, { waitUntil: 'networkidle2' });
await page.click('.landing__guest'); await page.waitForSelector('.hm-main');
await page.evaluate(async () => {
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/game/store.ts')).pop();
  const { useGameStore } = await import(loaded ?? '/src/game/store.ts');
  const { CANDIDATE_MAP } = await import('/src/game/candidates.ts');
  const { planBot } = await import('/src/game/campaign.ts');
  const { resolveTurn } = await import('/src/game/engine.ts');
  useGameStore.getState().startGame([CANDIDATE_MAP.harris, CANDIDATE_MAP.trump], null, { trump: 'hard' }, { seed: 'preview', mode: 'standard' });
  useGameStore.getState().clearVersus();
  let g = useGameStore.getState();
  g = { ...g, players: g.players.map((p) => ({ ...p, botDifficulty: 'hard' })) };
  for (let t = 1; t <= 11; t++) g = { ...g, ...resolveTurn(g, Object.fromEntries(g.players.map((p) => [p.id, planBot(g, p)]))).state, turn: t + 1 };
  useGameStore.setState({ ...g, phase: 'PLANNING', electionScheduled: false });
});
await wait(1200);
await page.evaluate(() => {
  const map = document.querySelector('.bd-map svg').outerHTML;
  const mark = '<svg viewBox="0 0 16 20" style="height:50px;width:40px;flex:none;display:block"><path d="M0 0h16v5.200H0zM0 7.400h9.500v5.200H0zM0 14.800h13v5.200H0z" fill="#F4F6F7"/></svg>';
  document.getElementById('root').remove();
  const el = document.createElement('div');
  el.innerHTML = `<div style="position:fixed;inset:0;display:grid;grid-template-columns:416px 1fr;background:#E9ECEE;font-family:Archivo,sans-serif">
    <div style="background:#16191D;color:#F4F6F7;padding:52px 40px;display:flex;flex-direction:column">
      <div style="display:flex;align-items:center;gap:4px;font-weight:800;font-size:70px;line-height:50px;letter-spacing:-.02em">${mark}<span>LECTOR</span></div>
      <div style="margin-top:auto;font-size:33px;font-weight:700;line-height:1.08;letter-spacing:-.01em">Build your coalition.<br>Win the states.<br>Reach 270.</div>
      <div style="margin-top:26px;font-size:21px;color:#A3ADB6">Play free at playelector.com</div>
    </div><div style="display:grid;place-items:center;padding:14px" class="ogmap">${map}</div></div>`;
  document.body.append(el);
  const svg = el.querySelector('.ogmap svg'); svg.style.cssText = 'width:760px;height:560px;position:static';
});
await wait(400);
await page.screenshot({ path: 'public/assets/brand/og-image.png' });
await browser.close();
