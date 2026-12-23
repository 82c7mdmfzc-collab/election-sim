/**
 * Plays whole campaigns through the interface with real taps, the way a person would:
 * follow the tip or the suggestion on the rail, buy what it asks for, end the turn.
 *   node scripts/e2/playthrough.mjs [outDir] [name,name…]     (dev server on 5199, or E2_URL)
 * It proves the game can be played start to finish and that nothing on screen is illegal,
 * covered or wrong. It says nothing about how long people take or whether they enjoy it.
 */
import puppeteer from 'puppeteer';
import { mkdirSync } from 'node:fs';
const [out = 'sim-output/play', only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const url = process.env.E2_URL ?? 'http://localhost:5199/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const browser = await puppeteer.launch({ headless: 'shell' });
const RETURNING = { tutorialSeen: true, muted: true, guidedOnboardingDone: true };

async function open(prefs = RETURNING, [width, height] = [844, 390]) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.setViewport({ width, height, hasTouch: true });
  if (prefs) await page.evaluateOnNewDocument((p) => { if (!localStorage.getItem('election-sim-prefs-v1')) localStorage.setItem('election-sim-prefs-v1', JSON.stringify(p)); }, prefs);
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.landing__guest', { visible: true });
  await page.tap('.landing__guest');
  return page;
}
/** Tap whatever is on top at an element's middle, so a covered control fails like it would for a person. */
const tap = async (page, sel, text) => {
  const at = await page.waitForFunction((s, t) => {
    const el = [...document.querySelectorAll(s)].find((e) => !e.disabled && (!t || e.textContent.includes(t)));
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return r.width && (el === top || el.contains(top)) ? { x, y } : null;
  }, { timeout: 8000 }, sel, text).then((h) => h.jsonValue()).catch(() => { throw new Error(`could not tap ${sel} ${text ?? ''}`); });
  await page.touchscreen.tap(at.x, at.y);
};
/** Tap a state where its label is drawn. */
const tapState = async (page, id) => {
  const at = await page.evaluate((s) => {
    const l = document.querySelector(`.mv-labels [data-state="${s}"]`), t = l?.querySelector('.mv-card') ?? l?.querySelector('text');
    const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, id);
  await page.touchscreen.tap(at.x, at.y);
};
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('election-sim-storage-v5')).state);
const NAMES = (await import('node:fs')).readFileSync('src/game/statesData.ts', 'utf8').matchAll(/id:\s*'([A-Z]{2})',\s*name:\s*'([^']+)'/g);
const ID = Object.fromEntries([...NAMES].map((m) => [m[2], m[1]]));

/** One human turn from what the rail says. Returns how many purchases were made. */
async function turn(page, log) {
  let bought = 0;
  for (let i = 0; i < 9; i++) {
    const see = await page.evaluate(() => {
      const tip = document.querySelector('.tip'), map = document.querySelector('.bd-map').getBoundingClientRect(), t = tip?.getBoundingClientRect();
      return { tip: tip?.textContent ?? null, covers: t ? t.left < map.right - 1 : false, notice: document.querySelectorAll('.notice').length, news: !!document.querySelector('.mv-news') };
    });
    if (see.covers) log.covered++;
    if (see.tip) log.tips.add(see.tip.replace(/Got it.*/, ''));
    // A tip that names a state: go there. Otherwise the first suggestion's first state.
    const named = see.tip ? Object.keys(ID).filter((n) => see.tip.includes(n)).sort((a, b) => b.length - a.length)[0] : null;
    if (named && see.tip) await tapState(page, ID[named]);
    else if (see.notice) {
      await tap(page, '.notice'); await wait(60);
      const step = await page.$('.grp-more .route button');
      if (!step) { await tap(page, '.rl-x'); break; }
      await step.evaluate((e) => { e.scrollIntoView({ block: 'nearest' }); }); await wait(30);
      await tap(page, '.grp-more .route button');
    } else break;
    await page.waitForSelector('.st', { timeout: 3000 }); await wait(40);
    if (!log.first) log.first = Date.now() - log.t0;
    const goal = await page.evaluate(() => [...document.querySelectorAll('.act--goal:not([disabled])')].find((b) => /Hold|Lead|limit/.test(b.textContent))?.textContent ?? null);
    const before = await page.$eval('.till strong', (e) => e.textContent);
    if (goal) await tap(page, '.act--goal:not([disabled])', goal);
    else if (await page.$('.act--one:not([disabled])')) await tap(page, '.act--one');
    else { await tap(page, '.rl-x'); break; }
    bought++; await wait(40);
    log.taps += 3; void before;
    await tap(page, '.rl-x'); await wait(30);
    if (await page.$('.tip')) await tap(page, '.tip button').catch(() => {});
  }
  return bought;
}
/** Spend what is left: finish ground already begun, then open somewhere new. Each seat looks in its own order. */
async function spread(page, seat) {
  const s = await saved(page), me = s.players[seat], ids = Object.values(ID);
  const mixed = ids.map((id, i) => [((i + 1) * (seat * 14 + 17)) % 53, id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const mine = mixed.filter((id) => (s.rungs[id]?.[me.id] ?? 0) > 0 && !s.securedBy[id]).slice(0, 8);
  const fresh = mixed.filter((id) => !Object.values(s.rungs[id] ?? {}).some((n) => n > 0) && !['CA', 'TX', 'NY', 'FL'].includes(id)).slice(0, 5);
  let bought = 0;
  for (const id of [...mine, ...fresh]) {
    await tapState(page, id); await page.waitForSelector('.st', { timeout: 3000 }); await wait(30);
    const goal = await page.evaluate(() => [...document.querySelectorAll('.act--goal:not([disabled])')].find((b) => /Hold|Lead/.test(b.textContent))?.textContent ?? null);
    if (goal) { await tap(page, '.act--goal:not([disabled])', goal); bought++; }
    else if (await page.$('.act--one:not([disabled])')) { await tap(page, '.act--one'); bought++; }
    else { await tap(page, '.rl-x'); break; }
    await tap(page, '.rl-x'); await wait(20);
  }
  return bought;
}
async function endTurn(page) {
  await tap(page, '.commit'); await wait(80);
  if (await page.$('.commit.is-asking')) { await wait(420); await tap(page, '.commit.is-asking'); }
}
/** From the first planning screen to the results. */
async function campaign(page, name, { people = 1, shots = [] } = {}) {
  const log = { covered: 0, tips: new Set(), taps: 0, first: 0, t0: Date.now() };
  let rounds = 0, idle = 0;
  for (; rounds < 25; rounds++) {
    for (let seat = 0; seat < people; seat++) {
      if (people > 1) { if (seat) { await page.waitForSelector('.handoff button'); await tap(page, '.handoff button'); } await wait(120); }
      await page.waitForSelector('.commit:not(.is-done)', { timeout: 8000 });
      if (shots.includes(rounds + 1) && !seat) { await wait(350); await page.screenshot({ path: `${out}/${name}-r${rounds + 1}.jpg`, type: 'jpeg', quality: 82 }); }
      if (!(await turn(page, log))) idle++;
      await spread(page, seat);
      await endTurn(page); await wait(120);
    }
    await page.waitForFunction(() => document.querySelector('.rc .commit, .night'), { timeout: 15000 });
    if (await page.$('.night')) { rounds++; break; }
    if (shots.includes(rounds + 1)) { await wait(2500); await page.screenshot({ path: `${out}/${name}-r${rounds + 1}-recap.jpg`, type: 'jpeg', quality: 82 }); }
    await page.touchscreen.tap(200, 200); await wait(100);
    await tap(page, '.rc .commit'); await wait(150);
  }
  await wait(2200); await page.touchscreen.tap(400, 200); await page.waitForSelector('.night.is-over', { timeout: 8000 });
  await wait(400); await page.screenshot({ path: `${out}/${name}-night.jpg`, type: 'jpeg', quality: 82 });
  await tap(page, '.night-third button'); await page.waitForSelector('.res', { timeout: 8000 }); await wait(900);
  await page.screenshot({ path: `${out}/${name}-results.jpg`, type: 'jpeg', quality: 82 });
  const s = await saved(page), text = await page.$eval('.res', (e) => e.innerText);
  const r = s.electionResult, w = s.players.find((p) => p.id === r.winner);
  check(`${name}: played to a result`, !!w && Object.values(r.evByPlayer).some((n) => n > 0) && text.includes(String(r.evByPlayer[w.id])), `${rounds} rounds, ${w?.name} ${Object.values(r.evByPlayer).join('-')}, held ${Object.values(s.stateGroupDominance).filter((x) => x === s.players[0].id).length} coalitions`);
  if (process.env.HIST) console.log(name, text.replace(/\n/g, ' / '), JSON.stringify(s.history.map((h) => Object.values(h.held).join('-'))));
  if (log.covered) check(`${name}: tips stay off the map`, false, `${log.covered} covered`);
  if (page.errors.length) check(`${name}: no page errors`, false, page.errors.join('; '));
  return { log, s, rounds, idle };
}
const pick = async (page, { length, difficulty, rivals }) => {
  await page.waitForSelector('.hm-main'); await wait(250);
  await tap(page, '.hm-second', 'Single player'); await page.waitForSelector('.su-match'); await wait(250);
  await tap(page, '.su-match button', length); if (rivals) await tap(page, '.su-match button', String(rivals)); await tap(page, '.su-match button', difficulty);
  await tap(page, '.su-match .btn--main'); await page.waitForSelector('.vs'); await wait(200); await page.touchscreen.tap(400, 200); await page.waitForSelector('.commit');
};

const runs = {
  /** Never opened the app before. */
  async newcomer() {
    const page = await open(null);
    await page.evaluate(() => { const k = 'election-sim-prefs-v1'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), muted: true })); });
    await page.waitForSelector('.vs', { timeout: 8000 }); await page.touchscreen.tap(400, 200); await page.waitForSelector('.tip', { timeout: 8000 });
    const { log, s, rounds } = await campaign(page, 'newcomer', { shots: [1, 2, 3, 5, 8, 12] });
    check('newcomer: first state open within a few taps', log.first < 20000, `${(log.first / 1000).toFixed(1)}s for the script`);
    check('newcomer: tips taught several ideas', log.tips.size >= 6, [...log.tips].map((t) => t.split('.')[0]).join(' | '));
    check('newcomer: following the advice won at least one coalition', (s.history ?? []).some((h) => (h.books?.[s.players[0].id]?.coalition ?? 0) > 0), `${rounds} rounds, ${s.mode}`);
    await page.reload({ waitUntil: 'networkidle2' }); await page.tap('.landing__guest').catch(() => {}); await page.waitForSelector('.hm-main');
    check('newcomer: the result is still there after a reload', /See the result|Play again/.test(await page.$eval('.hm-main', (e) => e.textContent)));
  },
  async 'quick-easy'() { const p = await open(); await pick(p, { length: 'Quick', difficulty: 'Easy' }); await campaign(p, 'quick-easy', { shots: [4] }); },
  async 'quick-medium'() { const p = await open(); await pick(p, { length: 'Quick', difficulty: 'Medium' }); await campaign(p, 'quick-medium'); },
  async 'standard-medium'() { const p = await open(); await pick(p, { length: 'Standard', difficulty: 'Medium' }); await campaign(p, 'standard-medium', { shots: [9] }); },
  async 'standard-hard'() { const p = await open(); await pick(p, { length: 'Standard', difficulty: 'Hard', rivals: 3 }); await campaign(p, 'standard-hard', { shots: [6, 10] }); },
  async impossible() { const p = await open(); await pick(p, { length: 'Quick', difficulty: 'Impossible' }); await campaign(p, 'impossible'); },
  async daily() {
    const p = await open(); await p.waitForSelector('.hm-main'); await wait(250); await tap(p, '.hm-second', 'Daily Race'); await wait(500);
    await tap(p, '.btn--main'); await p.waitForSelector('.vs, .commit'); await wait(300); await p.touchscreen.tap(400, 200); await p.waitForSelector('.commit');
    await campaign(p, 'daily');
  },
  /** Three people, one phone. */
  async table() {
    const p = await open(); await p.waitForSelector('.hm-main'); await wait(250);
    await tap(p, '.hm-second', 'Multiplayer'); await tap(p, 'button', 'Pass and play'); await wait(500);
    await tap(p, 'button', '3'); await wait(200); await p.screenshot({ path: `${out}/table-setup.jpg`, type: 'jpeg' });
    await tap(p, '.btn--main'); await p.waitForSelector('.vs, .handoff, .commit'); await wait(300); if (await p.$('.vs')) await p.touchscreen.tap(400, 200);
    await campaign(p, 'table', { people: 3 });
  },
  /** Every state can be opened by touch on the smallest phone. */
  async reach() {
    const p = await open(RETURNING, [568, 320]); await pick(p, { length: 'Quick', difficulty: 'Easy' });
    const missed = [];
    for (const [name, id] of Object.entries(ID)) {
      await tapState(p, id);
      const ok = await p.waitForFunction((n) => document.querySelector('.st .rl-title strong')?.textContent === n, { timeout: 1500 }, name).then(() => true, () => false);
      if (!ok) missed.push(`${id} opened ${await p.evaluate(() => document.querySelector('.rl-title strong')?.textContent ?? 'nothing')}`);
      if (await p.$('.rl-x')) await tap(p, '.rl-x');
    }
    check('568x320: all 51 places open by touch', !missed.length && Object.keys(ID).length === 51, missed.join(', ') || `${Object.keys(ID).length}`);
  },
};
const queue = Object.entries(runs).filter(([n]) => !only || only.split(',').includes(n));
await Promise.all([0, 1, 2, 3].map(async () => { for (let r = queue.shift(); r; r = queue.shift()) await r[1]().catch((e) => check(`${r[0]} finished`, false, e.message.split('\n')[0])); }));
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
