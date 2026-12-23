#!/usr/bin/env node
/**
 * Generates src/board/mapData.ts and public/assets/board/map-relief.webp.
 * The app ships finished paths, so no projection runs on the device.
 *   node scripts/e2/build-map.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { geoAlbersUsa, geoPath } from 'd3-geo';
import { feature, merge, mesh } from 'topojson-client';
import puppeteer from 'puppeteer';

const W = 1040, H = 610;
const FIPS = { '01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT','10':'DE','11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL','18':'IN','19':'IA','20':'KS','21':'KY','22':'LA','23':'ME','24':'MD','25':'MA','26':'MI','27':'MN','28':'MS','29':'MO','30':'MT','31':'NE','32':'NV','33':'NH','34':'NJ','35':'NM','36':'NY','37':'NC','38':'ND','39':'OH','40':'OK','41':'OR','42':'PA','44':'RI','45':'SC','46':'SD','47':'TN','48':'TX','49':'UT','50':'VT','51':'VA','53':'WA','54':'WV','55':'WI','56':'WY' };
const load = (f) => JSON.parse(readFileSync(new URL(`../../node_modules/us-atlas/${f}`, import.meta.url)));

/** Douglas-Peucker on whole arcs, so neighbours keep sharing identical borders. */
function simplify(topo, tolerance) {
  const { scale, translate } = topo.transform;
  const proj = projection();
  topo.arcs = topo.arcs.map((arc) => {
    let x = 0, y = 0;
    const abs = arc.map(([dx, dy]) => [x += dx, y += dy]);
    const px = abs.map(([a, b]) => proj([a * scale[0] + translate[0], b * scale[1] + translate[1]]) ?? [-9e3, -9e3]);
    const keep = new Set([0, abs.length - 1]);
    const ring = abs.length > 2 && abs[0][0] === abs[abs.length - 1][0] && abs[0][1] === abs[abs.length - 1][1];
    const walk = (a, b) => {
      let worst = 0, at = -1;
      const [ax, ay] = px[a], [bx, by] = px[b], len = Math.hypot(bx - ax, by - ay);
      for (let i = a + 1; i < b; i++) {
        const d = len ? Math.abs((bx - ax) * (ay - px[i][1]) - (ax - px[i][0]) * (by - ay)) / len : Math.hypot(px[i][0] - ax, px[i][1] - ay);
        if (d > worst) { worst = d; at = i; }
      }
      if (at > 0 && worst > tolerance) { keep.add(at); walk(a, at); walk(at, b); }
    };
    if (ring) { const m = abs.length >> 1; keep.add(m); walk(0, m); walk(m, abs.length - 1); } else walk(0, abs.length - 1);
    let lx = 0, ly = 0;
    return [...keep].sort((a, b) => a - b).map((i) => { const p = [abs[i][0] - lx, abs[i][1] - ly]; [lx, ly] = abs[i]; return p; });
  });
  return topo;
}
const projection = () => geoAlbersUsa().scale(1240).translate([470, 296]);

const topo = simplify(load('states-10m.json'), 0.45);
const raw = geoPath(projection());
const path = (g) => raw(g).replace(/-?\d+\.\d+/g, (n) => String(+(+n).toFixed(1)));
/** Drop specks: islands too small to see cost bytes and make outlines noisy. */
const clean = (d) => d.split('Z').filter(Boolean).filter((ring) => {
  const n = ring.match(/-?[\d.]+/g).map(Number);
  let a = 0;
  for (let i = 0; i < n.length; i += 2) { const j = (i + 2) % n.length; a += n[i] * n[j + 1] - n[j] * n[i + 1]; }
  return Math.abs(a / 2) > 6;
}).map((r) => `${r}Z`).join('');

function rings(d) {
  return d.split('Z').filter(Boolean).map((r) => { const n = r.match(/-?[\d.]+/g).map(Number); const o = []; for (let i = 0; i < n.length; i += 2) o.push([n[i], n[i + 1]]); return o; });
}
/** The roomiest point inside the shape: where a label fits best, and how much room it has. */
function roomiest(d) {
  const all = rings(d);
  const xs = all.flat().map((p) => p[0]), ys = all.flat().map((p) => p[1]);
  const inside = (x, y) => all.reduce((c, r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }, false);
  // Labels are wider than tall, so measure room with x squeezed.
  const room = (x, y) => { let m = 1e9; for (const r of all) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, ay] = r[i], [bx, by] = r[j]; const vx = (bx - ax) / 1.35, vy = by - ay; const L = vx * vx + vy * vy; const t = L ? Math.max(0, Math.min(1, (((x - ax) / 1.35) * vx + (y - ay) * vy) / L)) : 0; m = Math.min(m, Math.hypot((x - ax) / 1.35 - t * vx, y - ay - t * vy)); } return m; };
  let best = [0, 0, -1];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let pass = 0, sx = x0, sy = y0, ex = x1, ey = y1; pass < 3; pass++) {
    const step = Math.max((ex - sx), (ey - sy)) / 36;
    for (let x = sx; x <= ex; x += step) for (let y = sy; y <= ey; y += step) if (inside(x, y)) { const r = room(x, y); if (r > best[2]) best = [x, y, r]; }
    [sx, sy, ex, ey] = [best[0] - step * 2, best[1] - step * 2, best[0] + step * 2, best[1] + step * 2];
  }
  return { x: +best[0].toFixed(1), y: +best[1].toFixed(1), r: +best[2].toFixed(1), box: [x0, y0, x1, y1].map((v) => Math.round(v)) };
}

const shapes = feature(topo, topo.objects.states).features.filter((f) => FIPS[f.id]).map((f) => {
  const d = clean(path(f)) || path(f);
  return [FIPS[f.id], { d, ...roomiest(d) }];
}).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const nation = clean(path(merge(topo, topo.objects.states.geometries.filter((g) => FIPS[g.id]))));
writeFileSync('src/board/mapData.ts', `/** Generated by scripts/e2/build-map.mjs. Do not edit. */
export interface StateShape { d: string; x: number; y: number; r: number; box: [number, number, number, number] }
export const MAP_W = ${W};
export const MAP_H = ${H};
export const NATION = '${nation}';
export const SHAPES: Record<string, StateShape> = {
${shapes.map(([id, s]) => `  ${id}: { x: ${s.x}, y: ${s.y}, r: ${s.r}, box: [${s.box}], d: '${s.d}' },`).join('\n')}
};
`);

// ── Relief: county lines, lit edges. One transparent overlay. ──
const counties = simplify(load('counties-10m.json'), 0.35);
const lines = path(mesh(counties, counties.objects.counties, (a, b) => a !== b && String(a.id).slice(0, 2) === String(b.id).slice(0, 2)));
const browser = await puppeteer.launch({ headless: true });
const page = await browser.newPage();
const data = await page.evaluate(async ({ W, H, nation, lines }) => {
  const k = 2, c = document.createElement('canvas'); c.width = W * k; c.height = H * k;
  const g = c.getContext('2d'); g.scale(k, k);
  const land = new Path2D(nation);
  g.save(); g.clip(land);
  // Light falls from the upper left; the far corner sits in shade.
  const lit = g.createRadialGradient(330, 130, 40, 430, 260, 640);
  lit.addColorStop(0, 'rgba(255,248,226,.20)'); lit.addColorStop(.45, 'rgba(255,248,226,0)'); lit.addColorStop(1, 'rgba(10,18,34,.30)');
  g.fillStyle = lit; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(28,22,10,.13)'; g.lineWidth = .55; g.stroke(new Path2D(lines));
  // Raised card edge: bright on the lit side, dark on the other.
  g.save(); g.translate(1.6, 1.8); g.strokeStyle = 'rgba(255,252,238,.55)'; g.lineWidth = 3; g.filter = 'blur(.8px)'; g.stroke(land); g.restore();
  g.save(); g.translate(-2, -2.4); g.strokeStyle = 'rgba(18,12,4,.42)'; g.lineWidth = 5; g.filter = 'blur(2px)'; g.stroke(land); g.restore();
  g.restore();
  return c.toDataURL('image/webp', .6);
}, { W, H, nation, lines });
await browser.close();
writeFileSync('public/assets/board/map-relief.webp', Buffer.from(data.split(',')[1], 'base64'));
