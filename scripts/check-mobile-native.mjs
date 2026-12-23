import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer';

// ── Emoji-as-icon guard ──────────────────────────────────────────────────────
// Pictographic/colored emoji read as "AI-made" in a polished mobile game; the
// app uses the SVG set in components/icons.tsx instead. This static scan fails
// the build if a guarded emoji reappears in a .tsx source. Scoped to genuinely
// pictographic ranges (🔒 🎲 🗳️ 🔥 🏆 🥇 …) plus the two lightning/block symbols
// — NOT typographic marks like ✓ ✕ → ‹ which are legitimate in labels.
// Allowlist: the share-card PNG (baked-in emoji is fine) and its test.
const GUARDED_EMOJI = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F2FF}⚡⬛🔥]/u;
const EMOJI_ALLOWLIST = new Set(['ShareCard.tsx', 'ShareCard.test.tsx']);

function scanForEmoji(dir) {
  const hits = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) { hits.push(...scanForEmoji(full)); continue; }
    if (!entry.endsWith('.tsx') || EMOJI_ALLOWLIST.has(entry)) continue;
    const lines = readFileSync(full, 'utf8').split('\n');
    lines.forEach((line, i) => {
      // Skip comment lines (docblocks / trailing //) — those aren't rendered.
      const trimmed = line.trim();
      if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return;
      if (GUARDED_EMOJI.test(line)) hits.push(`${full}:${i + 1}  ${trimmed.slice(0, 80)}`);
    });
  }
  return hits;
}

const emojiHits = scanForEmoji('src');
if (emojiHits.length > 0) {
  console.error('Emoji-as-icon found in JSX (use components/icons.tsx instead):');
  for (const h of emojiHits) console.error(`  ${h}`);
  process.exit(1);
}
console.log('Emoji-icon guard passed (no guarded emoji in .tsx sources).');

const PORT = 4177;
const URL = `http://127.0.0.1:${PORT}/`;
const VIEWPORTS = [
  { width: 568, height: 320, name: 'compact iPhone landscape' },
  { width: 640, height: 360, name: 'compact Android landscape' },
  { width: 667, height: 375, name: 'small iPhone landscape' },
  { width: 852, height: 393, name: 'notched iPhone landscape' },
  { width: 812, height: 375, name: 'medium iPhone landscape' },
  { width: 844, height: 390, name: 'standard iPhone landscape' },
  { width: 932, height: 430, name: 'large iPhone landscape' },
  { width: 1024, height: 768, name: 'iPad landscape' },
  { width: 1138, height: 712, name: 'foldable landscape' },
  { width: 1366, height: 1024, name: 'large iPad landscape' },
];

const PREFS = {
  tutorialSeen: true,
  muted: true,
  lastAwardedGameId: null,
  selectedVictoryMessage: 'classic',
  pendingReferralCode: null,
  firstRunCoachDismissed: false,
  blockedPlayers: [],
  notifPermissionAsked: false,
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(proc) {
  const started = Date.now();
  while (Date.now() - started < 20_000) {
    if (proc.exitCode != null) throw new Error('vite preview exited before serving');
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch {
      // keep waiting
    }
    await wait(250);
  }
  throw new Error('timed out waiting for vite preview');
}

async function applyNative(page) {
  await page.evaluate((prefs) => {
    document.documentElement.classList.add('native');
    localStorage.setItem('election-sim-prefs-v1', JSON.stringify(prefs));
  }, PREFS);
}

async function assertNoDocumentScroll(page, label) {
  const metrics = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return {
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      text: document.body.innerText.slice(0, 120),
    };
  });
  const verticalOverflow = metrics.scrollHeight - metrics.clientHeight;
  const horizontalOverflow = metrics.scrollWidth - metrics.clientWidth;
  if (verticalOverflow > 1 || horizontalOverflow > 1) {
    throw new Error(`${label} overflows document: ${JSON.stringify(metrics)}`);
  }
}

async function clickByText(page, selector, text) {
  const clicked = await page.evaluate((selectorArg, textArg) => {
    const wanted = textArg.toLowerCase();
    const el = [...document.querySelectorAll(selectorArg)]
      .find((node) => (node.textContent ?? '').toLowerCase().includes(wanted));
    if (!(el instanceof HTMLElement)) return false;
    el.click();
    return true;
  }, selector, text);
  if (!clicked) throw new Error(`Could not click ${selector} containing "${text}"`);
}

/** Named controls must be on screen and big enough for a thumb. */
async function assertControls(page, label, selectors, min = 44) {
  const bad = await page.evaluate((list, minArg) => list.flatMap((sel) => {
    const el = document.querySelector(sel);
    const r = el?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return [`${sel} missing`];
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return [`${sel} off screen`];
    return Math.min(r.width, r.height) < minArg - 0.5 ? [`${sel} only ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
  }), selectors, min);
  if (bad.length) throw new Error(`${label}: ${bad.join('; ')}`);
}

/** The open rail view must be a full-height side panel, never a cover over the map. */
async function assertSidePanel(page, label) {
  await wait(350); // let the slide-in finish
  const m = await page.evaluate(() => {
    const r = document.querySelector('.rl').getBoundingClientRect();
    const map = document.querySelector('.bd-map').getBoundingClientRect();
    return { w: r.width / innerWidth, h: r.height / innerHeight, overlap: Math.max(0, map.right - r.left) };
  });
  if (m.h < 0.75 || m.w > 0.5 || m.overlap > 1) throw new Error(`${label}: not a side panel ${JSON.stringify(m)}`);
}

async function assertNativeGameBoard(page, label) {
  await page.waitForSelector('.commit', { visible: true, timeout: 5_000 });
  await wait(700);
  await assertNoDocumentScroll(page, `${label}: game board`);
  await assertControls(page, label, ['.rb-menu', '.commit', '.till', '.tabs button']);

  const hasDebate = await page.evaluate(() => /\bCandidate Debate\b/i.test(document.body.innerText));
  if (hasDebate) throw new Error(`${label}: retired Debate feature is showing`);

  // The country itself, not its container, has to fill the screen.
  const board = await page.evaluate(() => {
    const m = document.querySelector('.mv-states').getBoundingClientRect();
    return {
      share: (m.width * m.height) / (innerWidth * innerHeight),
      inside: m.left >= -1 && m.top >= -1 && m.right <= innerWidth + 1 && m.bottom <= innerHeight + 1,
      states: document.querySelectorAll('.mv-s[data-state]').length,
      // Pixels, not map units: labels must stay readable at every size.
      label: Math.min(...[...document.querySelectorAll('.mv-l text')].map((t) => parseFloat(t.getAttribute('font-size')) * t.getScreenCTM().a)),
    };
  });
  if (board.states !== 51) throw new Error(`${label}: expected 51 places on the map, found ${board.states}`);
  if (!board.inside || board.share < 0.33) throw new Error(`${label}: map too small or cut off ${JSON.stringify(board)}`);
  if (board.label < 10.4) throw new Error(`${label}: smallest map label is ${board.label.toFixed(1)}px`);

  // Money: tapping it opens the whole budget.
  await page.click('.till');
  await page.waitForSelector('.fin .is-sum', { visible: true, timeout: 2_000 });
  await assertSidePanel(page, `${label}: finances`);
  await assertNoDocumentScroll(page, `${label}: finances`);
  const books = await page.$eval('.fin', (el) => el.textContent ?? '');
  if (!/Cash/.test(books) || !/Fundraising\$\d/.test(books) || !/Income\$\d/.test(books)) throw new Error(`${label}: finances incomplete (${books.slice(0, 160)})`);
  await page.click('.rl-x');
  await clickByText(page, '.tabs button', 'Coalitions');
  await page.waitForSelector('.grp:not(.grp--net)', { visible: true, timeout: 2_000 });
  await assertSidePanel(page, `${label}: coalitions`);
  await assertNoDocumentScroll(page, `${label}: coalitions`);
  const groups = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.grp')];
    return {
      rows: rows.length,
      named: rows.filter((r) => (r.querySelector('.grp-name')?.textContent ?? '').length > 3).length,
      paid: rows.filter((r) => /\$\d/.test(r.querySelector('.grp-pay')?.textContent ?? '')).length,
      standing: rows.filter((r) => /You \d+ of \d+|Yours/i.test(r.querySelector('.grp-sub')?.textContent ?? '')).length,
      bars: rows.map((r) => r.querySelectorAll('.bars > i').length),
    };
  });
  const players = await page.$$eval('.rb-seat', (els) => els.length);
  if (groups.rows < 8 || groups.named !== groups.rows || groups.paid !== groups.rows || groups.standing !== groups.rows) {
    throw new Error(`${label}: coalition rows incomplete ${JSON.stringify(groups)}`);
  }
  if (players < 2 || groups.bars.some((n) => n !== players)) {
    throw new Error(`${label}: coalitions missing per-player bars for ${players} players ${JSON.stringify(groups)}`);
  }
  // Choosing one lights its states and dims the rest.
  await page.click('.grp');
  await page.waitForFunction(() => { const n = document.querySelectorAll('.mv-s.is-dim').length; return n > 20 && n < 51; }, { timeout: 2_000 });
  await assertControls(page, `${label}: coalitions`, ['.rl-x']);
  await page.click('.rl-x');
  await page.waitForSelector('.tabs', { visible: true, timeout: 2_000 });

  // Two networks and a state, then clear the lot.
  await clickByText(page, '.tabs button', 'Networks');
  await page.waitForSelector('.grp--net', { visible: true, timeout: 2_000 });
  await assertSidePanel(page, `${label}: networks`);
  await assertNoDocumentScroll(page, `${label}: networks`);
  await page.click('.grp--net .mini--add');
  await page.waitForSelector('.grp--net .mini[aria-label^="Undo"]', { visible: true, timeout: 2_000 });
  await page.click('.rl-x');
  await page.evaluate(() => document.querySelector('.mv-s[data-state="OH"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await page.waitForSelector('.act--one', { visible: true, timeout: 2_000 });
  await assertSidePanel(page, `${label}: state`);
  await assertControls(page, `${label}: state`, ['.act--one', '.rl-x']);
  await page.click('.act--one');
  await page.click('.rl-x');
  await page.waitForFunction(() => document.querySelectorAll('.plan-row').length === 2, { timeout: 2_000 });
  await page.$eval('.plan-clear', (el) => el.scrollIntoView({ block: 'nearest' }));
  await assertControls(page, `${label}: plan`, ['.plan-clear']);
  await page.click('.plan-clear');
  await page.waitForSelector('.plan-clear.is-asking', { timeout: 2_000 });
  if ((await page.$$('.plan-row')).length !== 2) throw new Error(`${label}: Clear plan did not ask first`);
  await page.click('.plan-clear.is-asking');
  await page.waitForFunction(() => !document.querySelector('.plan-row'), { timeout: 2_000 });

  // Leaving keeps the campaign, and Home offers it back.
  await page.click('.rb-menu');
  await page.waitForFunction(() => [...document.querySelectorAll('.menu-btn')].some((b) => /save and leave/i.test(b.textContent)), { timeout: 2_000 });
  await clickByText(page, '.menu-btn', 'Save and leave');
  await page.waitForSelector('.hm-main', { visible: true, timeout: 3_000 });
  const resume = await page.$eval('.hm-main', (el) => el.textContent ?? '');
  if (!/Resume/i.test(resume)) throw new Error(`${label}: Home lost the campaign save (${resume})`);
  await wait(300);
  await assertNoDocumentScroll(page, `${label}: saved campaign Home`);
  await clickByText(page, '.hm-second', 'Single player');
  await page.waitForSelector('.su-match .btn--main', { visible: true, timeout: 3_000 });
  await wait(300);
  const setup = await page.evaluate(() => ({ faces: document.querySelectorAll('.su-strip button').length, plan: document.querySelector('.su-read')?.textContent ?? '', tabs: document.querySelectorAll('.su-tabs button').length }));
  if (setup.faces !== 10 || !/Opening/.test(setup.plan) || setup.tabs < 3) throw new Error(`${label}: candidate select incomplete ${JSON.stringify(setup)}`);
  await clickByText(page, '.su-tabs button', 'Strengths');
  await page.waitForFunction(() => document.querySelectorAll('.su-traits li').length >= 2, { timeout: 2_000 });
  await assertControls(page, `${label}: candidate select`, ['.su-match .btn--main']);
  await assertNoDocumentScroll(page, `${label}: candidate select`);
  // Starting over a saved campaign must ask before replacing it.
  await page.click('.su-match .btn--main');
  await page.waitForSelector('.confirm-dialog', { visible: true, timeout: 2_000 });
}

/** One size from front door to saved campaign. Every size runs in its own clean browser context. */
async function checkViewport(browser, viewport) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ ...viewport, isMobile: true, hasTouch: true });
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await applyNative(page);
  await page.reload({ waitUntil: 'networkidle0' });
  await applyNative(page);
  await wait(250);
  await assertNoDocumentScroll(page, `${viewport.name}: landing`);
  await assertControls(page, `${viewport.name}: landing`, ['.landing__guest']);
  await page.click('.landing__guest');
  await page.waitForSelector('.hm-main', { visible: true, timeout: 3_000 });
  await wait(300);
  await assertNoDocumentScroll(page, `${viewport.name}: Home`);
  await assertControls(page, `${viewport.name}: Home`, ['.hm-main', '.hm-gear', '.hm-nav button']);
  await clickByText(page, '.hm-second', 'Single player');
  await page.waitForSelector('.su-match .btn--main', { visible: true, timeout: 3_000 });
  await wait(300);
  await page.click('.su-match .btn--main');
  await page.waitForSelector('.vs', { visible: true, timeout: 3_000 });
  await assertNoDocumentScroll(page, `${viewport.name}: match intro`);
  await page.click('.vs');
  await page.waitForSelector('.vs', { hidden: true, timeout: 3_000 });
  await assertNativeGameBoard(page, viewport.name);
  if (errors.length) throw new Error(`${viewport.name}: ${errors.join('; ')}`);
  await context.close();
  console.log(`Mobile layout passed: ${viewport.name}`);
}

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT)], {
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await waitForServer(server);
  const browser = await puppeteer.launch({ headless: 'shell' });
  try {
    // Two at a time: quick, without the animations of one starving the other.
    const queue = [...VIEWPORTS];
    const failures = [];
    await Promise.all([0, 1].map(async () => {
      for (let v = queue.shift(); v; v = queue.shift()) await checkViewport(browser, v).catch((e) => failures.push(`${v.name}: ${e.message} ${/check-mobile-native.mjs:\d+/g.exec(e.stack ?? '')?.[0] ?? ''}`));
    }));
    if (failures.length) throw new Error(failures.join('\n'));
  } finally {
    await browser.close();
  }
} finally {
  server.kill('SIGTERM');
}

console.log(`Native viewport checks passed for ${VIEWPORTS.length} landscape sizes.`);
