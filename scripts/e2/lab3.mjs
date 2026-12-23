/** node scripts/e2/lab3.mjs <experiment> [games] [json-overrides]: Rules 3 matches across all cores. */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (!isMainThread) {
  const { runJob3 } = await import(workerData);
  parentPort.on('message', (job) => parentPort.postMessage(runJob3(job)));
} else {
  const { rolldown } = await import('rolldown');
  const [name, gamesArg = '40', over = '{}'] = process.argv.slice(2);
  const games = Number(gamesArg); const base = JSON.parse(over);
  const build = await rolldown({ input: 'src/game/sim/lab3.ts', logLevel: 'silent' });
  const { output } = await build.generate({ format: 'esm' });
  const file = join(mkdtempSync(join(tmpdir(), 'elector-lab3-')), 'lab3.mjs');
  writeFileSync(file, output[0].code);
  const { NAMES } = await import(pathToFileURL(file));
  const { dev, held, candidates } = NAMES;
  const job = (variant, seats, n = games, extra = {}) => ({ variant, seats, from: 0, games: n, seedBase: 1e6, ...base, ...extra });
  const mirror = (b, n) => job(`${b} x${n}`, Array(n).fill(b), games * (n > 2 ? 1 : 2));
  const cross = (bots, scripts, seedBase) => bots.flatMap((b) => scripts.filter((s) => s !== b).map((s) => job(`${s} v ${b}`, [s, b], games, { seedBase })));
  const PLANS = {
    core: () => [mirror('medium', 2), mirror('hard', 2), mirror('medium', 3), mirror('hard', 3), mirror('medium', 4), mirror('hard', 4), job('easy v medium', ['easy', 'medium'], games * 2), job('medium v hard', ['medium', 'hard'], games * 2)],
    mirrors: () => [2, 3, 4].flatMap((n) => ['easy', 'medium', 'hard'].map((b) => mirror(b, n))),
    ladder: () => [job('easy v medium', ['easy', 'medium']), job('medium v hard', ['medium', 'hard']), job('hard v impossible', ['hard', 'impossible'])],
    scripts: () => cross(['easy', 'medium', 'hard'], dev, 2e6),
    round: () => dev.flatMap((a, i) => dev.slice(i + 1).map((b) => job(`${a} v ${b}`, [a, b], games, { seedBase: 3e6, group: 'field' }))),
    heldbots: () => cross(['medium', 'hard'], held, 7e8),
    heldfield: () => held.flatMap((a, i) => held.slice(i + 1).map((b) => job(`${a} v ${b}`, [a, b], games, { seedBase: 8e8 }))),
    parts: () => ['noCoalition', 'noNetwork', 'noAbility', 'noTiming', 'noDisrupt', 'noDodge', 'mediumDodge', 'calm', 'seesAll', 'softSecure', 'halfNet'].map((x) => job(`${x} v hard`, [x, 'hard'])),
    stall4: () => [job('4 stallers', Array(4).fill('stall')), job('3 stallers + hard', ['stall', 'stall', 'stall', 'hard']), job('2 stallers', ['stall', 'stall']), job('stall v hard', ['stall', 'hard']), job('4 fortresses', Array(4).fill('fortress')), job('bargain x4', Array(4).fill('bargain')), job('rush + 3 hard', ['rush', 'hard', 'hard', 'hard'])],
    cast: () => candidates.flatMap((a, i) => candidates.slice(i + 1).flatMap((b, j) => (base.skills ?? ['medium', 'hard']).map((k) => job(`candidates ${k}`, [`${k}:${a}`, `${k}:${b}`], games, { cast: [a, b], seedBase: 4e6 + i * 1000 + j * 31000 })))),
    // Random tables: every candidate meets every mix of rivals.
    cast4: () => Array.from({ length: 60 }, (_, i) => { const r = (k) => { const x = Math.sin(i * 97.3 + k * 41.7) * 1e4; return x - Math.floor(x); }; const four = candidates.map((c, k) => [r(k), c]).sort((x, y) => x[0] - y[0]).slice(0, 4).map((x) => x[1]); return job('candidates x4', four.map((c) => `hard:${c}`), games, { cast: four, seedBase: 5e6 + i * 999 }); }),
    seats: () => [2, 3, 4].map((n) => mirror('hard', n)),
  };
  const n = Math.max(1, availableParallelism() - 1);
  const pool = Array.from({ length: n }, () => new Worker(fileURLToPath(import.meta.url), { workerData: pathToFileURL(file).href }));
  const run = (list) => new Promise((done, fail) => {
    const size = 4;
    const queue = list.flatMap((j, id) => Array.from({ length: Math.ceil(j.games / size) }, (_, i) => ({ ...j, id, from: i * size, games: Math.min(size, j.games - i * size) })));
    const total = queue.length; const out = list.map((j) => ({ job: j, results: [] })); let got = 0;
    for (const w of pool) {
      w.removeAllListeners(); w.on('error', fail);
      const next = () => { const j = queue.shift(); if (j) w.postMessage(j); };
      w.on('message', (s) => { out[s.job.id].results.push(...s.results); next(); if (++got === total) done(out); });
      next();
    }
  });
  const started = Date.now();
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const pct = (x) => `${Math.round(x * 100)}%`; const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
  const f1 = (a) => mean(a).toFixed(1); const rate = (a, f) => pct(mean(a.map((r) => +f(r)))); const some = (a, f) => { const x = a.map(f).filter((v) => v != null); return x.length ? pct(mean(x.map(Number))) : '-'; };
  if (name === 'tune') {
    // Nudge each candidate's income toward an even record. Tuning seeds only.
    const steps = base.steps ?? 5; delete base.steps; const size = base.step; 
    let incomes = base.incomes ?? Object.fromEntries(candidates.map((c) => [c, 250]));
    for (let i = 0; i < steps; i++) {
      const out = await run(PLANS.cast().map((j) => ({ ...j, incomes, seedBase: j.seedBase + i * 77 })));
      const won = {}; const played = {};
      for (const s of out) for (const r of s.results) { for (const c of r.cands) played[c] = (played[c] ?? 0) + 1; won[r.cand] = (won[r.cand] ?? 0) + 1; }
      console.log(i, candidates.map((c) => `${c} ${incomes[c]}:${pct((won[c] ?? 0) / played[c])}`).join('  '));
      const step = (size ?? 110) * Math.pow(0.75, i);
      incomes = Object.fromEntries(candidates.map((c) => [c, Math.round(incomes[c] + step * (0.5 - (won[c] ?? 0) / played[c]))]));
    }
    console.log(JSON.stringify(incomes)); process.exit(0);
  }
  const slices = await run(PLANS[name]());
  const groups = new Map(); for (const s of slices) { const g = groups.get(s.job.variant) ?? { seats: s.job.seats, r: [], cast: !!s.job.cast }; g.r.push(...s.results); groups.set(s.job.variant, g); }
  const field = {};
  for (const [v, { seats, r, cast }] of groups) {
    const a = seats[0]; const same = seats.every((x) => x === a);
    const win = cast ? '' : same ? `seats ${seats.map((_, i) => rate(r, (x) => x.seat === i)).join('/')}` : `${a} wins ${rate(r, (x) => x.winner === a)}`;
    if (!same && !cast) for (const s of seats) { (field[s] ??= []).push(mean(r.map((x) => +(x.winner === s)))); }
    const w = r.map((x) => x.rounds); const fc = r.map((x) => x.firstCoalition).filter((x) => x != null); const pb = r.flatMap((x) => x.netPayback);
    if (process.env.BRIEF) { console.log(`${v.padEnd(18)} ${win.padEnd(24)} r${f1(w)} p90 ${q(w, 0.9)} lim ${rate(r, (x) => x.cap)} sec ${f1(r.map((x) => x.secured))}/0:${rate(r, (x) => !x.secured)} co ${f1(r.map((x) => x.coalitions))}/0:${rate(r, (x) => !x.coalitions)} 1st ${f1(fc)} inc ${pct(mean(r.map((x) => x.share.coalition)))}+${pct(mean(r.map((x) => x.share.network)))} loss ${f1(r.map((x) => x.breaks))} eco ${some(r, (x) => x.ecoLeadWon)} early ${some(r, (x) => x.earlyEcoWon)} kept ${some(r, (x) => x.ecoKept)} swaps ${f1(r.map((x) => x.ecoSwaps))} vote ${some(r, (x) => x.voteLeadWon)} back ${rate(r, (x) => x.comeback)} margin ${Math.round(mean(r.map((x) => x.margin)))} und ${f1(r.map((x) => x.undecidedEv))} sup ${f1(r.map((x) => x.supportEv))} unc ${f1(r.map((x) => x.uncalled))} 270 ${rate(r, (x) => x.outright)}`); continue; }
    console.log(`${v.padEnd(20)} n=${r.length} ${win}\n   rounds ${f1(w)} (${Math.min(...w)}-${Math.max(...w)}, p10 ${q(w, 0.1)} p90 ${q(w, 0.9)}) entered r${f1(r.map((x) => x.full).filter((x) => x != null))} limit ${rate(r, (x) => x.cap)} | winner: secured ${f1(r.map((x) => x.secured))} none ${rate(r, (x) => !x.secured)}, coalitions ${f1(r.map((x) => x.coalitions))} none ${rate(r, (x) => !x.coalitions)}, networks ${f1(r.map((x) => x.networks))}; first coal r${f1(fc)} first secure r${f1(r.map((x) => x.earlySecure).filter((x) => x != null))}\n   income base/coal/net ${pct(mean(r.map((x) => x.share.base)))}/${pct(mean(r.map((x) => x.share.coalition)))}/${pct(mean(r.map((x) => x.share.network)))} netPayback ${pb.length ? f1(pb) : '-'} | losses/game ${f1(r.map((x) => x.breaks))} with money ${f1(r.map((x) => x.forfeits))} avg $${Math.round(mean(r.filter((x) => x.forfeits).map((x) => x.forfeited / x.forfeits)))}k\n   ecoLeadWins ${some(r, (x) => x.ecoLeadWon)} voteLeadWins ${some(r, (x) => x.voteLeadWon)} comeback ${rate(r, (x) => x.comeback)} lastLead ${pct(mean(r.map((x) => x.lastLead)))} margin ${f1(r.map((x) => x.margin))} | undecided ${f1(r.map((x) => x.undecidedEv))} support ${f1(r.map((x) => x.supportEv))} uncalled ${f1(r.map((x) => x.uncalled))} first270 ${rate(r, (x) => x.outright)} tiebreak ${rate(r, (x) => x.decidedBy === 'tiebreak')} clinch ${rate(r, (x) => x.clinchRound != null)} clashes ${f1(r.map((x) => x.clashes))} stops ${f1(r.map((x) => x.stops))}`);
    if (cast) { const won = {}; const played = {}; for (const x of r) { for (const c of x.cands) played[c] = (played[c] ?? 0) + 1; won[x.cand] = (won[x.cand] ?? 0) + 1; } console.log('   ' + candidates.map((c) => `${c} ${pct((won[c] ?? 0) / played[c])}`).join('  ')); }
  }
  const names = Object.entries(field).filter(([, a]) => a.length > 1).sort((a, b) => mean(b[1]) - mean(a[1]));
  if (names.length) console.log(`\nfield: ${names.map(([k, a]) => `${k} ${pct(mean(a))}`).join('  ')}`);
  console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(0);
}
