/**
 * Runs supabase/lobbies.sql for real, in an in-memory Postgres, and checks which
 * apps can see, join and host which rooms. Never contacts a server.
 *   PGLITE=/path/to/@electric-sql/pglite node scripts/e2/sql.mjs
 * Covers the lobby functions only: row policies and Realtime still need a staging run.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const from = process.env.PGLITE;
if (!from) { console.error('Set PGLITE to an installed @electric-sql/pglite folder.'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(join(from, 'dist/index.js')));
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); };

/** What Supabase supplies before any of our files run. */
const PLATFORM = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema extensions; create schema cron; create schema net;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, is_anonymous boolean default false, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', email_confirmed_at timestamptz default now(), created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated') $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create publication supabase_realtime;
  -- Supabase opens every new table to these roles by default; our files must close what matters.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  -- The base profiles table lives only in the hosted project; these functions read one column of it.
  create table public.profiles (id uuid primary key, unlocked_characters text[] not null default '{}');
  grant usage on schema public, auth to anon, authenticated, service_role;
`;
const FILES = ['app_config', 'lobbies'];

async function database(lobbies) {
  const db = await PGlite.create();
  await db.exec(PLATFORM);
  for (const f of FILES) {
    const sql = f === 'lobbies' ? lobbies : readFileSync(`supabase/${f}.sql`, 'utf8');
    try { await db.exec(sql); } catch (e) { throw new Error(`${f}.sql: ${e.message}`); }
  }
  /** Call an RPC as a signed-in player, with that role's real permissions. */
  const as = async (uid, sql, args = []) => {
    try {
      return await db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
        await tx.exec('set local role authenticated');
        return (await tx.query(sql, args)).rows;
      });
    } catch (e) { return { error: e.message }; }
  };
  const user = async () => { const id = randomUUID(); await db.query('insert into auth.users (id) values ($1)', [id]); return id; };
  return { db, as, user };
}
let code = 1000;
const player = (candidateId, name, isHost) => ({ id: randomUUID(), candidateId, name, isHost });
const host = async ({ as }, uid, extra) => {
  const p = player('harris', 'host_one', true);
  return as(uid, 'select * from public.create_lobby($1, true, 2, $2)', [String(++code), { playerCount: 2, hostPlayerId: p.id, players: [p], ...extra }]);
};
const join_ = ({ as }, uid, lobby, extra) => as(uid, 'select public.join_lobby_player($1, $2)', [lobby, { ...player('trump', 'guest_one', false), ...extra }]);
const list = async ({ as }, uid, fn) => { const r = await as(uid, `select * from public.${fn}()`); return Array.isArray(r) ? r.map((x) => x.game_state.rulesVersion ?? 1).sort() : r; };

const now = readFileSync('supabase/lobbies.sql', 'utf8');
const d = await database(now);
const [a, b, c, guest] = await Promise.all([d.user(), d.user(), d.user(), d.user()]);
const [r1] = await host(d, a, {}), [r2] = await host(d, b, { rulesVersion: 2, mode: 'quick' }), [r3] = await host(d, c, { rulesVersion: 3, mode: 'standard' });
check('Each host gets the rules their app asked for', !r1.game_state.rulesVersion && r2.game_state.rulesVersion === 2 && r3.game_state.rulesVersion === 3 && r3.game_state.mode === 'standard', JSON.stringify([r1, r2, r3]));
for (const [fn, want] of [['list_public_lobbies', [1]], ['list_public_lobbies_v2', [1, 2]], ['list_public_lobbies_v3', [1, 2, 3]]]) { const got = await list(d, guest, fn); check(`${fn} shows rules ${want.join(', ')}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got)); }
for (const v of [undefined, 1, 2, 'x', '-3', '3.5', '99999999999']) { const r = await join_(d, guest, r3.id, v === undefined ? {} : { rulesVersion: v }); check(`Rules 3 room refuses an app reporting ${v ?? 'nothing'}`, /UPDATE_REQUIRED/.test(r.error ?? ''), JSON.stringify(r)); }
const joined = await join_(d, guest, r3.id, { rulesVersion: 3 });
check('Rules 3 room accepts an app that knows Rules 3', !joined.error, joined.error);
const g2 = await d.user(), g1 = await d.user(), g3 = await d.user();
const older = await join_(d, g2, r2.id, { rulesVersion: 3 });
check('A Rules 3 app can still join a Rules 2 room', !older.error, older.error);
const oldest = await join_(d, g1, r1.id, {});
check('The oldest apps still join their own rooms', !oldest.error, oldest.error);
const odd = await host(d, g3, { rulesVersion: 4 });
check('An unknown version is never stamped on a room', Array.isArray(odd) && odd[0].game_state.rulesVersion === undefined, JSON.stringify(odd));
check('The server says which rules it hosts', (await d.as(guest, 'select public.online_rules_version() as v'))[0]?.v === 3);
// Plans: submitted through the service role, invisible to everyone in the match.
const me = (await d.db.query('select player_id from public.lobby_participants where lobby_id = $1 and auth_uid = $2', [r3.id, c])).rows[0].player_id;
await d.db.query(`update public.lobbies set status = 'in_progress', game_state = game_state || '{"phase":"PLANNING","turn":4,"submittedPlayers":[],"pendingSubmissions":{}}' where id = $1`, [r3.id]);
const submit = (plan) => d.db.query('select public.submit_turn_pending($1, $2, $3, $4)', [r3.id, me, plan, c]);
await submit([{ kind: 'state', targetId: 'OH', rungs: 2 }]); await submit([{ kind: 'state', targetId: 'PA', rungs: 1 }]);
const seen = (await d.as(guest, 'select game_state from public.lobbies where id = $1', [r3.id]))[0].game_state;
check('A submitted plan never appears in the row players can read', !/OH|PA/.test(JSON.stringify(seen.pendingSubmissions)) && JSON.stringify(seen.submittedPlayers) === JSON.stringify([me]), JSON.stringify(seen));
check('and players cannot read the table it is kept in', /permission denied/.test((await d.as(guest, 'select * from public.lobby_plans')).error ?? ''));
const stored = await d.db.transaction(async (tx) => { await tx.exec('set local role service_role'); return (await tx.query('select turn, pending from public.lobby_plans')).rows; });
check('The server reads the latest plan for the round, once', stored.length === 1 && stored[0].turn === 4 && stored[0].pending[0].targetId === 'PA', JSON.stringify(stored));
check('A player cannot submit directly or for someone else', /permission denied/.test((await d.as(guest, 'select public.submit_turn_pending($1, $2, $3, $4)', [r3.id, me, '[]', guest])).error ?? '') && await d.db.query('select public.submit_turn_pending($1, $2, $3, $4)', [r3.id, me, '[]', guest]).then(() => false, (e) => /another player/.test(e.message)));
const anon = await d.db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query('select public.online_rules_version()').then(() => 'allowed', (e) => e.message); }).catch((e) => e.message);
check('Signed-out callers cannot use the new functions', /permission denied/.test(anon), anon);
await d.db.exec(now).then(() => check('The file can be run twice', true), (e) => check('The file can be run twice', false, e.message));

// The upgrade itself: today's released schema, with a room open, then this file on top.
const released = execFileSync('git', ['show', 'main:supabase/lobbies.sql'], { encoding: 'utf8' });
const u = await database(released);
const [h, g] = await Promise.all([u.user(), u.user()]);
const [open] = await host(u, h, { rulesVersion: 2, mode: 'quick' });
check('Before the upgrade, the server has no Rules 3 functions', /does not exist/.test((await u.as(g, 'select public.online_rules_version()')).error ?? ''));
const asked = await host(u, g, { rulesVersion: 3 });
check('An un-upgraded server never stamps Rules 3', Array.isArray(asked) && asked[0].game_state.rulesVersion === undefined, JSON.stringify(asked));
await u.db.exec(now);
const kept = await u.db.query('select game_state, status from public.lobbies where id = $1', [open.id]);
check('Rooms open during the upgrade are untouched', JSON.stringify(kept.rows[0].game_state) === JSON.stringify(open.game_state) && kept.rows[0].status === 'waiting');
const late = await join_(u, await u.user(), open.id, { rulesVersion: 2 });
check('and today’s app can still join them', !late.error, late.error);
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
