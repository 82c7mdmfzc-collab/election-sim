/**
 * Nothing may give the result away between the final round and the count.
 *   node scripts/e2/conceal.mjs      (needs the dev server on 5199, or E2_URL)
 * Plays real matches through the interface's own store and reads the page as a
 * player, a screen reader and a reloader would.
 */
import puppeteer from 'puppeteer';
const url = process.env.E2_URL ?? 'http://localhost:5199/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); };
const browser = await puppeteer.launch({ headless: 'shell' });

const expose = (page) => page.evaluate(async () => {
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/game/store.ts')).pop();
  window.S = (await import(loaded ?? '/src/game/store.ts')).useGameStore;
  window.planBot = (await import('/src/game/campaign.ts')).planBot;
});
const state = (page) => page.evaluate(() => { const s = window.S.getState(); return { phase: s.phase, turn: s.turn, final: s.electionScheduled, players: s.players.map((p) => ({ id: p.id, name: p.name, ev: s.electionResult?.evByPlayer[p.id] })), winner: s.electionResult?.winner }; });
/** Everything a person or an assistive tool could read, plus coloured states. */
const readable = (page) => page.evaluate(() => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden'; };
  const labels = [...document.querySelectorAll('[aria-label],[title],[alt]')].filter(seen).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('alt')].filter(Boolean).join(' '));
  return { text: `${document.title}\n${document.body.innerText}\n${labels.join('\n')}`, owned: [...document.querySelectorAll('.mv-states .mv-s > path:first-child')].map((e) => e.getAttribute('fill')).filter((f, _i, a) => f !== a[0]).length };
});
/** Any final figure or a winner's name beside "wins". */
const leaks = (r, s) => s.players.filter((p) => p.ev > 0 && new RegExp(`(^|\\D)${p.ev}(\\D|$)`).test(r.text)).map((p) => p.ev).concat(/ wins\b/.test(r.text) ? ['wins'] : []);

async function match(mode, seats) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 844, height: 390 });
  await page.evaluateOnNewDocument(() => localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, guidedOnboardingDone: true })));
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.click('.landing__guest'); await page.waitForSelector('.hm-main'); await expose(page);
  await page.evaluate(async ({ mode, seats }) => {
    const { CANDIDATE_MAP } = await import('/src/game/candidates.ts');
    window.S.getState().startGame(seats.map((i) => CANDIDATE_MAP[i]), null, Object.fromEntries(seats.slice(1).map((i) => [i, 'medium'])), { mode });
    window.S.getState().clearVersus();
  }, { mode, seats });
  const label = `${mode}, ${seats.length} players`;
  const plan = () => page.evaluate(() => { const s = window.S.getState(), me = s.players[0]; const plan = window.planBot(s, { ...me, isBot: true, botDifficulty: 'medium' }); for (const p of plan) s.allocate(p.kind, p.targetId, p.rungs); });
  const phase = (not) => page.waitForFunction((x) => { const s = window.S.getState(); return `${s.phase}${s.turn}` !== x; }, { timeout: 15000 }, not);
  for (let i = 0; i < 25; i++) {
    await page.waitForSelector('.commit:not(.is-done)', { timeout: 15000 });
    const s = await state(page);
    if (s.final || (mode === 'quick' && s.turn === 8)) break;
    await plan(); await page.evaluate(() => window.S.getState().submitTurn());
    await phase(`PLANNING${s.turn}`); await page.evaluate(() => window.S.getState().confirmResolution()); await phase(`RESOLUTION${s.turn}`);
  }
  const announced = await readable(page);
  check(`${label}: the final round is announced`, /final (turn|round)/i.test(announced.text), announced.text.slice(0, 200));

  // Reload during the final round: still the same round, still announced, no new roll.
  const before = await state(page);
  await page.reload({ waitUntil: 'networkidle2' }); await page.click('.landing__guest').catch(() => {}); await page.waitForSelector('.hm-main'); await expose(page);
  const after = await state(page);
  check(`${label}: reloading cannot change the call`, before.turn === after.turn && before.final === after.final && after.phase === 'PLANNING', JSON.stringify(after));
  await page.click('.hm-main'); await page.waitForSelector('.commit'); await wait(300); await expose(page);

  await plan(); await page.evaluate(() => window.S.getState().submitTurn());
  await page.waitForSelector('.night', { timeout: 15000 });
  const s = await state(page); let r = await readable(page);
  check(`${label}: the last plans go straight to the count`, s.phase === 'ELECTION', s.phase);
  check(`${label}: the count opens on an empty map with no totals`, r.owned === 0 && !leaks(r, s).length, `${r.owned} states, ${leaks(r, s)}`);

  // Leave mid-count: Home must keep the secret.
  await page.reload({ waitUntil: 'networkidle2' }); await page.click('.landing__guest').catch(() => {}); await page.waitForSelector('.hm-main'); await wait(400); await expose(page);
  r = await readable(page);
  check(`${label}: Home after a reload does not give it away`, r.owned === 0 && !leaks(r, s).length && /votes are in/i.test(r.text), `${r.owned} states, ${leaks(r, s)}`);
  await page.click('.hm-main'); await page.waitForSelector('.night'); await wait(200);
  r = await readable(page);
  check(`${label}: resuming starts the count from the beginning`, r.owned === 0 && !leaks(r, s).length, `${r.owned} states, ${leaks(r, s)}`);
  // The two figures on screen must stay short of the finished totals until the last call.
  await wait(3500); r = await readable(page);
  const over = await page.$('.night.is-over');
  check(`${label}: part-way through, no winner is named`, !over && !/ wins\b/.test(r.text), r.text.slice(0, 160));
  await page.click('.night'); await page.waitForSelector('.night.is-over'); r = await readable(page);
  check(`${label}: skipping shows the full, correct result`, !!s.winner && s.players.every((p) => p.ev === undefined || new RegExp(`(^|\\D)${p.ev}(\\D|$)`).test(r.text)) && r.text.includes(`${s.players.find((p) => p.id === s.winner)?.name} wins`), r.text.slice(0, 200));
  await page.browserContext().close();
}
const outcome = await Promise.allSettled([match('quick', ['harris', 'trump']), match('standard', ['harris', 'trump']), match('standard', ['tooley', 'trump', 'lincoln'])]);
for (const o of outcome) if (o.status === 'rejected') { results.push(false); console.log('STOPPED', o.reason.message); }
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
