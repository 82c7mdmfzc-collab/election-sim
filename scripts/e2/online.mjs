/**
 * Two real browser clients play one online match, end to end, on this machine.
 *   node scripts/e2/online.mjs [outDir]
 *
 * What is real: both clients (built by Vite from src), supabase-js, and
 * supabase/functions/resolve-turn/index.ts with the vendored engine.
 * What is a stand-in: the database. The lobby RPCs below restate the rules in
 * supabase/lobbies.sql, so this does NOT prove the SQL itself; run that against
 * a staging project before release. Nothing here contacts a live service.
 */
import { createServer as http } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createServer as vite } from 'vite';
import { rolldown } from 'rolldown';
import { WebSocketServer } from 'ws';
import puppeteer from 'puppeteer';

const out = process.argv[2] ?? 'sim-output/online';
mkdirSync(out, { recursive: true });
/**
 * Second argument picks a variant:
 *   hostgone   the host's device vanishes after both players commit
 *   standard   a Standard match, ending when the server calls the election
 *   oldserver  a server that predates Rules 3: rooms must stay on Rules 2
 */
const variant = process.argv[3] ?? 'quick', N = Math.max(0, ['quick', 'hostgone', 'standard', 'oldserver'].indexOf(variant));
const hostGone = variant === 'hostgone', standard = variant === 'standard', oldServer = variant === 'oldserver';
const RULES = oldServer ? 2 : 3, MODE = standard ? 'standard' : 'quick';
const API = 5398 - N * 2, WEB = API - 1, base = `http://localhost:${API}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

// ── Stand-in database ─────────────────────────────────────────────────────────
const USERS = { host: randomUUID(), guest: randomUUID(), old: randomUUID() };
const lobbies = new Map(), plans = new Map(), seats = [], sockets = new Set();
/** Times a submitted plan was visible to other players before the reveal. */
let exposed = 0;
const fail = (message) => ({ status: 400, body: { message, code: 'P0001' } });
const now = () => new Date().toISOString();
function changed(row) {
  row.updated_at = now();
  const record = JSON.parse(JSON.stringify(row));
  if (Object.values(record.game_state.pendingSubmissions ?? {}).some((p) => p.length)) exposed++;
  for (const s of sockets) for (const t of s.topics) if (t.filter === `id=eq.${row.id}`) {
    s.ws.send(JSON.stringify([null, null, t.topic, 'postgres_changes', { ids: [t.id], data: { type: 'UPDATE', schema: 'public', table: 'lobbies', commit_timestamp: row.updated_at, columns: [], record, old_record: { id: row.id }, errors: null } }]));
  }
}
const asSeat = (p, isHost) => ({ id: p.id, candidateId: p.candidateId, name: p.name, isHost });
const open = (uid, max) => [...lobbies.values()].filter((l) => l.status === 'waiting' && l.is_public && l.host_uid !== uid && (l.game_state.rulesVersion ?? 1) <= max);
const rpc = {
  create_lobby(uid, a) {
    const g = a.p_game_state, host = asSeat(g.players[0], true);
    const state = { playerCount: a.p_player_count, hostPlayerId: host.id, players: [host] };
    if (['2', '3'].includes(String(g.rulesVersion))) Object.assign(state, { rulesVersion: Number(g.rulesVersion), mode: g.mode === 'quick' ? 'quick' : 'standard' });
    const row = { id: randomUUID(), room_code: a.p_room_code, is_public: a.p_is_public, status: 'waiting', player_count: a.p_player_count, game_state: state, host_uid: uid, crazy_mode: false, created_at: now(), updated_at: now() };
    lobbies.set(row.id, row); seats.push({ lobby_id: row.id, auth_uid: uid, player_id: host.id });
    return [row];
  },
  find_lobby_by_code: (_u, a) => [...lobbies.values()].filter((l) => l.room_code === a.p_room_code && l.status === 'waiting'),
  list_public_lobbies: (uid) => open(uid, 1),
  list_public_lobbies_v2: (uid) => open(uid, 2),
  list_public_lobbies_v3: (uid) => open(uid, 3),
  online_rules_version: () => 3,
  join_lobby_player(uid, a) {
    const row = lobbies.get(a.p_lobby_id);
    if ((row.game_state.rulesVersion ?? 1) > Number(a.p_player.rulesVersion ?? 1)) return fail('UPDATE_REQUIRED');
    if (row.game_state.players.some((p) => p.candidateId === a.p_player.candidateId)) return fail('candidate already taken');
    row.game_state = { ...row.game_state, players: [...row.game_state.players, asSeat(a.p_player, false)] };
    seats.push({ lobby_id: row.id, auth_uid: uid, player_id: a.p_player.id });
    changed(row);
    return null;
  },
  ensure_participant: () => null,
  submit_turn_pending(_u, a) {
    const row = lobbies.get(a.p_lobby_id), g = row.game_state;
    if (g.phase !== 'PLANNING') return fail('lobby not accepting submissions');
    if (!oldServer) plans.set(a.p_player_id, { lobby_id: row.id, player_id: a.p_player_id, turn: g.turn, pending: a.p_pending });
    row.game_state = { ...g, ...(oldServer ? { pendingSubmissions: { ...g.pendingSubmissions, [a.p_player_id]: a.p_pending } } : {}), submittedPlayers: [...new Set([...g.submittedPlayers, a.p_player_id])] };
    changed(row);
    return null;
  },
};
if (oldServer) { delete rpc.list_public_lobbies_v3; delete rpc.online_rules_version; }
/** The small part of PostgREST the function and the clients use. */
function table(name, method, query, body) {
  if (name === 'profiles') {
    const key = Object.keys(USERS).find((k) => `eq.${USERS[k]}` === query.get('id'));
    return [{ campaign_funds: 0, unlocked_characters: [], stats: {}, achievement_counters: {}, daily_streak: 0, candidate_mastery: { harris: 5 }, display_name: key, equipped_banner: null, avatar: null }];
  }
  const all = name === 'lobby_plans' ? [...plans.values()] : name === 'lobbies' ? [...lobbies.values()] : name === 'lobby_participants' ? seats : [];
  const hits = all.filter((r) => [...query].every(([k, v]) => {
    if (['select', 'limit', 'order'].includes(k) || !v.startsWith('eq.')) return true;
    const [col, path] = k.split('->>');
    return String(path ? r[col]?.[path] : r[col]) === v.slice(3);
  }));
  if (method === 'PATCH') for (const r of hits) { Object.assign(r, body); changed(r); }
  return hits;
}

// ── The real edge function, with only `Deno` and the database supplied ────────
execFileSync('node', ['scripts/build-edge-function.mjs']);
let edge;
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon' })[k] }, serve: (h) => { edge = h; } };
const bundle = await rolldown({ input: 'supabase/functions/resolve-turn/index.ts', logLevel: 'silent', platform: 'node', plugins: [{ name: 'jsr', resolveId: (id) => id.startsWith('jsr:') ? resolve('node_modules/@supabase/supabase-js/dist/index.mjs') : null }] });
const code = await bundle.generate({ format: 'esm', codeSplitting: false });
const file = join(mkdtempSync(join(resolve('sim-output'), 'edge-')), 'fn.mjs');
writeFileSync(file, code.output[0].code);
await import(pathToFileURL(file));

const token = (id) => `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: id, exp: 4102444800, role: 'authenticated' })).toString('base64url')}.c2ln`;
const uidOf = (h) => { try { return JSON.parse(Buffer.from(h.split('.')[1], 'base64url')).sub; } catch { return null; } };
const userOf = (id) => ({ id, aud: 'authenticated', role: 'authenticated', email: 'player@example.test', app_metadata: {}, user_metadata: {}, created_at: now() });
let guestSubmitFails = 0;
const intents = [];
const server = http(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString(), u = new URL(req.url, base), uid = uidOf(req.headers.authorization ?? '');
  const send = (status, body) => { res.writeHead(status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  if (req.method === 'OPTIONS') return send(200, {});
  const body = text ? JSON.parse(text) : {};
  if (u.pathname.startsWith('/auth/')) return send(200, u.pathname.endsWith('/user') ? userOf(uid) : {});
  if (u.pathname.startsWith('/functions/')) {
    if (body.action === 'submitTurn') { if (uid === USERS.guest && guestSubmitFails-- > 0) return send(500, { error: 'simulated outage' }); intents.push({ uid, intents: body.intents }); }
    const r = await edge(new Request(`${base}${u.pathname}`, { method: 'POST', headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json' }, body: text }));
    return send(r.status, await r.json());
  }
  let hit;
  const call = u.pathname.match(/\/rpc\/(\w+)/)?.[1];
  if (call) { if (!rpc[call]) return send(404, { message: `no ${call}`, code: 'PGRST202' }); hit = rpc[call](uid, body); if (hit?.status) return send(hit.status, hit.body); if (hit === null) return send(204); }
  else if (oldServer && u.pathname.endsWith('/lobby_plans')) return send(404, { code: 'PGRST205', message: 'no such table' });
  else hit = table(u.pathname.split('/').pop(), req.method, u.searchParams, body);
  if ((req.headers.accept ?? '').includes('vnd.pgrst.object')) return hit.length === 1 ? send(200, hit[0]) : send(406, { code: 'PGRST116', message: 'not one row', details: `The result contains ${hit.length} rows` });
  return send(200, hit);
});
server.listen(API);
new WebSocketServer({ server }).on('connection', (ws) => {
  const me = { ws, topics: [] }; sockets.add(me);
  ws.on('close', () => sockets.delete(me));
  ws.on('message', (raw) => {
    const [joinRef, ref, topic, event, payload] = JSON.parse(raw);
    let response = {};
    if (event === 'phx_join') {
      response = { postgres_changes: (payload.config?.postgres_changes ?? []).map((c) => { const id = Math.floor(Math.random() * 1e9); me.topics.push({ topic, id, filter: c.filter }); return { ...c, id }; }) };
    }
    if (event === 'phx_leave') me.topics = me.topics.filter((t) => t.topic !== topic);
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
  });
});

// ── Two clients ───────────────────────────────────────────────────────────────
process.env.VITE_SUPABASE_URL = base; process.env.VITE_SUPABASE_ANON_KEY = 'anon';
const web = await vite({ server: { port: WEB, strictPort: true, hmr: false }, cacheDir: `node_modules/.vite-online${N ? `-${N + 1}` : ''}`, logLevel: 'error' });
await web.listen();
const browser = await puppeteer.launch({ headless: 'shell' });
const errors = [];
/** Test-only handles on the same store and planner the app has loaded. */
const expose = (page) => page.addScriptTag({ type: 'module', content: "import { useGameStore } from '/src/game/store.ts'; import { planBot } from '/src/game/campaign.ts'; window.__s = useGameStore; window.__planBot = planBot;" }).then(() => page.waitForFunction(() => window.__s));
async function client(name) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setRequestInterception(true);
  page.on('request', (r) => { const h = new URL(r.url()); ['localhost', ''].includes(h.hostname) ? r.continue() : r.abort(); });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument((id, access, user) => {
    localStorage.setItem('election-sim-prefs-v1', JSON.stringify({ tutorialSeen: true, muted: true, firstRunCoachDismissed: true, guidedOnboardingDone: true, firstWinSocialSeen: true }));
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: access, refresh_token: 'r', token_type: 'bearer', expires_in: 1e9, expires_at: 4102444800, user }));
  }, USERS[name], token(USERS[name]), userOf(USERS[name]));
  await page.goto(`http://localhost:${WEB}/`, { waitUntil: 'load' });
  await expose(page);
  return page;
}
const nav = async (page, text) => { await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((b) => !b.disabled && b.textContent.includes(t)), { timeout: 30000 }, text); await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => !b.disabled && b.textContent.includes(t)).click(), text); await wait(250); };
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 });
const read = (page) => page.evaluate(() => { const s = window.__s.getState(); return { phase: s.phase, turn: s.turn, rungs: s.rungs, cash: s.players.map((p) => p.nationalCash), rules: s.rulesVersion, mode: s.mode, seed: s.matchSeed, local: s.localPlayerId, used: s.abilityUsed, result: s.electionResult, mult: s.players.map((p) => p.affinities) }; });
let code1 = 1;
try {
  const [host, guest] = await Promise.all([client('host'), client('guest')]);
  await Promise.all([host, guest].map(async (p) => { await nav(p, 'Multiplayer'); await nav(p, 'Online'); }));
  await nav(host, 'Host a game'); await nav(host, 'Harris'); if (standard) await nav(host, 'Standard'); await shot(host, 'host'); await nav(host, 'Open to anyone');
  await host.waitForSelector('.mp-code strong');
  const room = await host.$eval('.mp-code strong', (e) => e.textContent.trim());
  const row = [...lobbies.values()][0];
  check(`A new room is stamped with Rules ${RULES}`, row.game_state.rulesVersion === RULES && row.game_state.mode === MODE);
  check('Older apps do not see the room', rpc.list_public_lobbies(USERS.old).length === 0 && (oldServer || rpc.list_public_lobbies_v2(USERS.old).length === 0));
  check('Newer apps do see the room', (rpc.list_public_lobbies_v3 ?? rpc.list_public_lobbies_v2)(USERS.old).length === 1);
  const refused = rpc.join_lobby_player(USERS.old, { p_lobby_id: row.id, p_player: { id: randomUUID(), candidateId: 'joe_biden', name: 'old', rulesVersion: RULES - 1 } });
  check('An older app is told to update instead of joining', refused?.body?.message === 'UPDATE_REQUIRED' && row.game_state.players.length === 1);
  await nav(guest, 'Join a game'); await guest.waitForSelector('.mp-public'); await shot(guest, 'join');
  await guest.type('.mp-join__input', room); await nav(guest, 'Find game'); await nav(guest, 'Trump'); await shot(guest, 'pick'); await nav(guest, 'Join');
  await host.waitForFunction(() => !document.body.innerText.includes('more to start'), { timeout: 8000 });
  await wait(300); await Promise.all([shot(host, 'room-host'), shot(guest, 'room-guest')]);
  await nav(host, 'Start');
  const begin = async (p) => { await p.waitForFunction(() => document.querySelector('.vs') || document.querySelector('.commit'), { timeout: 15000 }); await p.evaluate(() => document.querySelector('.vs')?.click()); await p.waitForSelector('.commit', { timeout: 15000 }); };
  await Promise.all([begin(host), begin(guest)]);
  let [h, g] = await Promise.all([read(host), read(guest)]);
  check('Both clients start on the same rules, mode and seed', h.rules === RULES && g.rules === RULES && h.mode === MODE && h.seed === g.seed && h.seed > 0);
  check('Saved mastery gives no edge online', JSON.stringify(h.mult) === JSON.stringify(row.game_state.players.map((p) => p.affinities)));

  /** Plan with a real bot but click the real Commit button, so the client path is exercised. */
  const plan = (p) => p.evaluate(() => {
    const useGameStore = window.__s, planBot = window.__planBot;
    const s = useGameStore.getState(), me = s.players.find((q) => q.id === s.localPlayerId);
    useGameStore.setState({ pendingByPlayer: { ...s.pendingByPlayer, [me.id]: planBot({ ...s, players: s.players.map((q) => ({ ...q, botDifficulty: 'hard' })) }, { ...me, botDifficulty: 'hard' }) } });
  });
  const commit = async (p) => { await plan(p); await wait(80); await p.evaluate(() => document.querySelector('.commit')?.click()); await wait(450); /* a faster second tap is ignored on purpose */ await p.evaluate(() => document.querySelector('.commit.is-asking')?.click()); };
  if (hostGone) {
    await commit(guest); await wait(400);
    const once = edge; let down = true; edge = (r) => down ? Promise.resolve(new Response('{"error":"offline"}', { status: 500 })) : once(r);
    // The host's submit is stored, then the device is gone before it can ask for the resolve.
    const s = await read(host); rpc.submit_turn_pending(null, { p_lobby_id: row.id, p_player_id: s.local, p_pending: [] });
    await host.close(); down = false;
    const t0 = Date.now();
    await guest.waitForFunction(() => window.__s.getState().phase === 'RESOLUTION', { timeout: 20000 });
    check('The guest resolves the round when the host has gone', true, `${Math.round((Date.now() - t0) / 1000)}s`);
    await guest.waitForFunction(() => window.__s.getState().phase === 'PLANNING' && window.__s.getState().turn === 2, { timeout: 45000 });
    check('The next round opens without the host', true, `${Math.round((Date.now() - t0) / 1000)}s`);
    throw new Error('done');
  }
  let rounds = 0, same = true, finals = [];
  for (; rounds < 26; rounds++) {
    const turn = (await read(host)).turn;
    if (standard) finals = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__s.getState().electionScheduled && /final (turn|round)/i.test(document.body.innerText))));
    if (rounds === 1) guestSubmitFails = 1;
    await commit(guest);
    if (rounds === 1) {
      await guest.waitForFunction(() => document.querySelector('.commit') && !document.querySelector('.commit.is-done'), { timeout: 5000 });
      check('A failed submit gives the turn back', true); await shot(guest, 'retry');
      await commit(guest);
    }
    if (rounds === 0) { await guest.waitForSelector('.commit.is-done'); await wait(300); await shot(guest, 'waiting'); }
    await commit(host);
    await Promise.all([host, guest].map((p) => p.waitForFunction((t) => { const s = window.__s?.getState(); if (!s) return false; return s.phase !== 'PLANNING' || s.turn > t; }, { timeout: 15000 }, turn)));
    [h, g] = await Promise.all([read(host), read(guest)]);
    same &&= JSON.stringify(h.rungs) === JSON.stringify(g.rungs) && JSON.stringify(h.cash) === JSON.stringify(g.cash);
    if (rounds === 0) { await wait(1200); await Promise.all([shot(host, 'recap-host'), shot(guest, 'recap-guest')]); }
    if (rounds === 2) { // Drop the guest mid-match: a reload must land back in the same match.
      await guest.reload({ waitUntil: 'load' }); await expose(guest);
      await guest.waitForFunction((id) => window.__s?.getState().lobbyId === id, { timeout: 15000 }, row.id).then(() => check('A reloaded guest rejoins the match', true), () => check('A reloaded guest rejoins the match', false));
      await wait(500); await shot(guest, 'rejoined');
    }
    await host.evaluate(() => { const s = window.__s.getState(); if (s.phase === 'RESOLUTION') s.confirmResolution(); });
    await Promise.all([host, guest].map((p) => p.waitForFunction((t) => { const s = window.__s?.getState(); if (!s) return false; return s.phase !== 'RESOLUTION' && (s.phase !== 'PLANNING' || s.turn > t); }, { timeout: 15000 }, turn)));
    if ((await read(host)).phase !== 'PLANNING') { rounds++; break; }
    await Promise.all([host, guest].map(async (p) => { await p.waitForSelector('.recap', { timeout: 1500 }).then(() => p.evaluate(() => document.querySelector('.recap')?.click())).catch(() => {}); await p.waitForSelector('.commit:not(.is-done)', { timeout: 20000 }); }));
  }
  check('Both clients agreed on the board after every round', same, `${rounds} rounds`);
  if (!oldServer) check('No plan was ever visible to the other player', exposed === 0 && plans.size === 2, `${exposed} times`);
  check('Signature abilities travelled through the server', intents.some((i) => i.intents.some((x) => x.kind === 'ability')) && Object.keys(row.game_state.abilityUsed ?? {}).length > 0);
  if (standard) {
    check('The server announced the final round to both players first', finals.length === 2 && finals.every(Boolean), JSON.stringify(finals));
    check('The match ended on the call, by round 24', rounds >= 8 && rounds <= 24, `${rounds} rounds`);
  }
  await wait(3500); await Promise.all([shot(host, 'night-host'), shot(guest, 'night-guest')]);
  for (let i = 0; i < 40 && (await read(host)).phase !== 'GAME_OVER'; i++) { await host.evaluate(() => { document.querySelector('.night')?.click(); document.querySelector('.night-third button')?.click(); }); await wait(500); }
  await guest.waitForFunction(() => window.__s?.getState().phase === 'GAME_OVER', { timeout: 15000 });
  for (let i = 0; i < 6; i++) { await guest.evaluate(() => { document.querySelector('.night')?.click(); document.querySelector('.night-third button')?.click(); }); await wait(500); }
  [h, g] = await Promise.all([read(host), read(guest)]);
  check('Both clients see the same winner', !!h.result?.winner && h.result.winner === g.result?.winner, JSON.stringify(h.result?.evByPlayer));
  check('The room is closed when the match ends', row.status === 'finished');
  await wait(1200); await Promise.all([shot(host, 'results-host'), shot(guest, 'results-guest')]);
  check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  code1 = results.every(Boolean) ? 0 : 1;
} catch (e) { if (hostGone && e.message === 'done') code1 = results.every(Boolean) ? 0 : 1; else { results.push(false); console.log('STOPPED', e.message, errors.slice(0, 5), [...lobbies.values()][0]?.game_state.phase, [...sockets].map((k) => k.topics.length));
  for (const c of browser.browserContexts()) for (const p of await c.pages()) console.log(await read(p).then((s) => `${s.phase} ${s.turn}`, (x) => x.message)); for (const [i, c] of browser.browserContexts().entries()) for (const p of await c.pages()) await shot(p, `stopped-${i}`).catch(() => {}); } }
await browser.close(); await web.close(); server.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(code1);
