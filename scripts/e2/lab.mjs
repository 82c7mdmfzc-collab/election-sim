/** node scripts/e2/lab.mjs <experiment> [games]: bundle the lab, run it across cores, print a report. */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (!isMainThread) {
  const { runJob } = await import(workerData);
  parentPort.on('message', (job) => parentPort.postMessage(runJob(job)));
} else {
  const { rolldown } = await import('rolldown');
  const [name, games = '40', json] = process.argv.slice(2);
  const build = await rolldown({ input: 'src/game/sim/experiments.ts', logLevel: 'silent' });
  const { output } = await build.generate({ format: 'esm' });
  const file = join(mkdtempSync(join(tmpdir(), 'elector-lab-')), 'lab.mjs');
  writeFileSync(file, output[0].code);
  const { plan } = await import(pathToFileURL(file));
  const started = Date.now();
  const n = Math.max(1, availableParallelism() - 1);
  const pool = Array.from({ length: n }, () => new Worker(fileURLToPath(import.meta.url), { workerData: pathToFileURL(file).href }));
  /** Small chunks keep every core busy; chunks of one job are merged again. */
  const run = (list) => new Promise((done, fail) => {
    const size = 6;
    const queue = list.flatMap((job, id) => Array.from({ length: Math.ceil(job.games / size) }, (_, i) => ({ ...job, id, from: job.from + i * size, games: Math.min(size, job.games - i * size) })));
    const total = queue.length;
    const merged = new Map();
    let got = 0;
    for (const w of pool) {
      w.removeAllListeners();
      const next = () => { const j = queue.shift(); if (j) w.postMessage(j); };
      w.on('error', fail);
      w.on('message', (s) => {
        const m = merged.get(s.job.id);
        if (m) m.results.push(...s.results); else merged.set(s.job.id, s);
        next();
        if (++got === total) done([...merged.values()].sort((a, b) => a.job.id - b.job.id));
      });
      next();
    }
  });
  if (name === 'tune' || name === 'tune-quick') {
    // Nudge each candidate's round income toward an even record. Tuning seeds only.
    const quick = name === 'tune-quick';
    const { ROUND_INCOME, QUICK_INCOME } = await import(pathToFileURL(file));
    let income = { ...(quick ? QUICK_INCOME : ROUND_INCOME) };
    for (let round = 0; round < Number(json ?? 5); round++) {
      const out = await run((quick ? plan('tunequick', Number(games)) : [...plan('cast', Number(games)), ...plan('castmed', Number(games))]).map((j) => ({ ...j, income, seedBase: j.seedBase + round * 37 })));
      const won = {}; const played = {};
      for (const s of out) for (const r of s.results) { for (const x of s.job.seats) { const c = x.split(':')[1]; played[c] = (played[c] ?? 0) + 1; } const c = r.winner.split(':')[1]; won[c] = (won[c] ?? 0) + 1; }
      console.log(round, Object.keys(income).map((c) => `${c} ${income[c]}:${Math.round((won[c] ?? 0) / played[c] * 100)}%`).join('  '));
      const step = (quick ? 130 : 90) * Math.pow(0.8, round);
      income = Object.fromEntries(Object.entries(income).map(([c, v]) => [c, Math.round(v + step * (0.5 - (won[c] ?? 0) / played[c]))]));
    }
    console.log(JSON.stringify(income));
    process.exit(0);
  }
  const slices = await run(plan(name, Number(games)));
  const pct = (x) => `${Math.round(x * 100)}%`;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
  const variants = [...new Set(slices.map((s) => s.job.variant))];
  const rows = [];
  for (const v of variants) {
    const mine = slices.filter((s) => s.job.variant === v);
    const all = mine.flatMap((s) => s.results);
    const wins = {}; const played = {};
    for (const s of mine) for (const r of s.results) { for (const n of s.job.seats) played[n] = (played[n] ?? 0) + 1; wins[r.winner] = (wins[r.winner] ?? 0) + 1; }
    const lop = mine.filter((s) => s.job.seats.length === 2 && Math.max(...s.job.seats.map((n) => s.results.filter((r) => r.winner === n).length)) / s.results.length >= 0.9).length;
    const by = {}; for (const r of all) by[r.decidedBy] = (by[r.decidedBy] ?? 0) + 1;
    const seat = {}; for (const r of all) seat[r.winnerSeat] = (seat[r.winnerSeat] ?? 0) + 1;
    rows.push({ v, n: all.length, stops: mean(all.map((r) => r.stops)).toFixed(1), rounds: `${q(all.map((r) => r.rounds), 0.5)}/${q(all.map((r) => r.rounds), 0.9)}`, timeout: pct(mean(all.map((r) => +r.timedOut))), outright: pct(mean(all.map((r) => +r.outright))), extra: mean(all.map((r) => r.extra)).toFixed(2), needsExtra: pct(mean(all.map((r) => +(r.extra > 0)))), lastLead: pct(mean(all.map((r) => r.lastLead))), comeback: pct(mean(all.map((r) => +r.comeback))), margin: Math.round(mean(all.map((r) => r.margin))), unclaimed: Math.round(mean(all.map((r) => r.unclaimed))), clashes: mean(all.map((r) => r.clashes)).toFixed(1), lateSwing: Math.round(mean(all.map((r) => r.lateSwing))), lopsided: `${lop}/${mine.length}`, by: Object.entries(by).map(([k, c]) => `${k} ${pct(c / all.length)}`).join(' '), pairs: mine.length <= 12 ? mine.filter((s) => s.job.seats.length === 2 && s.job.seats[0] !== s.job.seats[1]).map((s) => `${s.job.seats.join(' v ')} ${pct(s.results.filter((r) => r.winner === s.job.seats[0]).length / s.results.length)}`).join('  ') : '', seats: Object.values(seat).map((c) => pct(c / all.length)).join('/'), wins: Object.entries(played).map(([k, c]) => `${k} ${pct((wins[k] ?? 0) / c)}`).join('  ') });
  }
  if (json) writeFileSync(json, JSON.stringify(rows, null, 1));
  for (const r of rows) console.log(`\n${r.v}  n=${r.n}\n  rounds ${r.rounds} timeout ${r.timeout} | outright270 ${r.outright} needsExtra ${r.needsExtra} avgExtra ${r.extra} | ${r.by}\n  stops ${r.stops} lastLead ${r.lastLead} comeback ${r.comeback} margin ${r.margin} lateSwing ${r.lateSwing} unclaimed ${r.unclaimed} clashes ${r.clashes} lopsided ${r.lopsided} seats ${r.seats}\n  ${r.wins}${r.pairs ? `\n  ${r.pairs}` : ''}`);
  console.log(`\n${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(0);
}
