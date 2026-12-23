/**
 * The war-room map. Purely presentational: callers hand it one Tile per state, so
 * the board, the recap, election night and results all share the same picture.
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { STATE_MAP } from '../game/statesData';
import type { PlayerColorId } from '../game/candidates';
import { themePaper } from '../game/mapTheme';
import { inkOf, mix } from '../ui/ink';
import { MAP_H, MAP_W, NATION, SHAPES } from './mapData';

export interface Tile {
  owner?: PlayerColorId;
  /** 0 nobody · 1 leading · 2 carried · 3 secured */
  level: 0 | 1 | 2 | 3;
  /** Someone else is within one influence of the lead. */
  rival?: PlayerColorId;
  /** Influence planned this round. */
  plan?: number;
  dim?: boolean;
  /** Tonight's debate: a brass outline that asks to be tapped. */
  news?: boolean;
  lit?: boolean;
  /** One-off reaction; `beat` restarts it. */
  fx?: 'flip' | 'secure' | 'clash' | 'call';
  beat?: number;
}
export type Tiles = Record<string, Tile>;

const STRENGTH = [0, 0.68, 0.93, 1];
const tileFill = (t: Tile) => (t.owner ? mix(themePaper(), inkOf(t.owner), STRENGTH[t.level]) : themePaper());

/** States too small to label or tap: they get a card in the open water beside them. */
const CARDS: Record<string, [number, number]> = {
  VT: [731, 52], NH: [795, 52],
  MA: [938, 146], RI: [938, 208], CT: [938, 270],
  NJ: [872, 294], DE: [872, 356], MD: [872, 418], DC: [872, 480],
};
const CARD_W = 60, CARD_H = 54;
/** On the smallest phones the cards widen toward open water and hold one line of readable type. */
const SLIM_W = 74;
const SLIM_X: Record<number, number> = { 731: 708, 795: 786, 938: 925, 872: 847 };
const INLINE = new Set(['TN', 'KY', 'NC', 'VA', 'IN', 'SC', 'LA', 'MS']);
const NUDGE: Record<string, [number, number]> = { FL: [4, -4], LA: [-6, -2], MI: [4, 6], HI: [-42, -14], KY: [-4, 4], TN: [8, 0], NY: [-6, 2], WV: [-4, 3], ID: [8, 6], ME: [3, 0], CA: [-2, -8] };

const VIEW = `16 14 986 ${MAP_H - 26}`;
const HATCH: PlayerColorId[] = ['red', 'blue', 'green', 'purple'];

/** What a screen reader says for a state: name, size, standing and this round's plan. */
const STANDING = ['no one leads', 'influence placed', 'carried', 'secured'];
function spoken(id: string, tile: Tile): string {
  const s = STATE_MAP[id];
  return `${s.name}, ${s.electoralVotes} electoral votes, ${STANDING[tile.level]}${tile.owner && tile.level ? ` by ${tile.owner}` : ''}${tile.plan ? `, ${tile.plan} planned` : ''}`;
}

const Shape = memo(function Shape({ id, tile, live }: { id: string; tile: Tile; live: boolean }) {
  return (
    <g className={`mv-s${tile.dim ? ' is-dim' : ''}`} data-state={id} {...(live ? { tabIndex: 0, role: 'button', 'aria-label': spoken(id, tile) } : {})}>
      <path d={SHAPES[id].d} fill={tileFill(tile)} />
      {tile.rival && tile.level < 3 && <path d={SHAPES[id].d} fill={`url(#hatch-${tile.rival})`} className="mv-hatch" />}
      {tile.lit && <path d={SHAPES[id].d} className="mv-lit" />}
    </g>
  );
}, (a, b) => a.live === b.live && sameTile(a, b));

function sameTile(a: { id: string; tile: Tile }, b: { id: string; tile: Tile }) {
  const x = a.tile, y = b.tile;
  return x.owner === y.owner && x.level === y.level && x.rival === y.rival && x.plan === y.plan && x.dim === y.dim && x.news === y.news && x.lit === y.lit && x.fx === y.fx && x.beat === y.beat;
}

const Star = ({ x, y, s }: { x: number; y: number; s: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s / 10})`} className="mv-star">
    <circle r="8.6" /><path d="M0-5.6 1.6-1.9 5.6-1.6 2.6 1 3.5 5 0 2.8-3.5 5-2.6 1-5.6-1.6-1.6-1.9Z" />
  </g>
);

const Label = memo(function Label({ id, tile, size }: { id: string; tile: Tile; size: number }) {
  const s = SHAPES[id];
  const ev = STATE_MAP[id].electoralVotes;
  const [dx, dy] = NUDGE[id] ?? [0, 0];
  const x = s.x + dx, y = s.y + dy;
  const card = CARDS[id];
  const onInk = tile.level >= 1;
  const cls = `mv-l${onInk ? ' on-ink' : ''}${id === 'HI' ? ' at-sea' : ''}${tile.dim ? ' is-dim' : ''}`;
  const plan = tile.plan ? (px: number, py: number) => (
    <g className="mv-plan" transform={`translate(${px} ${py})`} key={tile.plan}>
      <rect x={-size * 0.95} y={-size * 0.62} width={size * 1.9} height={size * 1.24} rx={size * 0.3} />
      <text y={size * 0.35} fontSize={size}>+{tile.plan}</text>
    </g>
  ) : null;

  if (card) {
    const cy = card[1];
    const slim = size > 24;
    const cx = slim ? SLIM_X[card[0]] : card[0], w = slim ? SLIM_W : CARD_W;
    return (
      <g className={cls} data-state={id}>
        <path className="mv-lead" d={`M${s.x} ${s.y}L${cx < 850 ? cx + w / 2 : cx} ${cx < 850 ? cy + CARD_H : cy + CARD_H / 2}`} />
        <rect className="mv-card" x={cx} y={cy} width={w} height={CARD_H} rx="7" fill={tileFill(tile)} />
        {tile.rival && tile.level < 3 && <rect x={cx} y={cy} width={w} height={CARD_H} rx="7" fill={`url(#hatch-${tile.rival})`} className="mv-hatch" />}
        {tile.level === 3 && <rect className="mv-card-brass" x={cx + 2.5} y={cy + 2.5} width={w - 5} height={CARD_H - 5} rx="5" />}
        {slim
          ? <text x={cx + w / 2} y={cy + CARD_H * 0.68} fontSize={size}>{id}<tspan className="mv-ev" dx={size * 0.16} fontSize={size * 0.88}>{ev}</tspan></text>
          : <>
              <text x={cx + w / 2} y={cy + CARD_H * 0.46} fontSize="25">{id}</text>
              <text x={cx + w / 2} y={cy + CARD_H * 0.88} fontSize={Math.max(20, size * 0.88)} className="mv-ev">{ev}</text>
            </>}
        {plan?.(cx + w - 4, cy + 2)}
      </g>
    );
  }
  const roomy = s.r * 2 > size * 1.75 || id === 'FL' || id === 'MI' || id === 'NY';
  const inline = !roomy && INLINE.has(id) && s.box[2] - s.box[0] > size * 2.6;
  return (
    <g className={cls} data-state={id}>
      {inline
        ? <text x={x} y={y + size * 0.34} fontSize={size}>{id}<tspan className="mv-ev" dx={size * 0.2} fontSize={size * 0.86}>{ev}</tspan></text>
        : <>
            <text x={x} y={y + (roomy ? 0 : size * 0.34)} fontSize={size}>{id}</text>
            {roomy && <text x={x} y={y + size * 0.88} fontSize={size * 0.9} className="mv-ev">{ev}</text>}
          </>}
      {tile.level === 3 && <Star x={x} y={y - size * (roomy ? 1.3 : 1)} s={size * 0.62} />}
      {plan?.(x + (roomy ? 0 : size), y - size * 1.35)}
    </g>
  );
}, (a, b) => a.size === b.size && sameTile(a, b));

const IDS = Object.keys(SHAPES);
const NONE: Tile = { level: 0 };

export function MapView({ tiles, selected, onSelect, children, className = '' }: {
  tiles: Tiles;
  selected?: string | null;
  /** Null when the player taps open water. */
  onSelect?: (id: string | null) => void;
  /** Extra SVG drawn above the labels, in map units. */
  children?: ReactNode;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [scale, setScale] = useState(0.55);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width) setScale(Math.min(r.width / 986, r.height / (MAP_H - 26)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Never below 11px on screen, never comically large on a desktop.
  const size = Math.round(Math.max(18, Math.min(33, 12.6 / scale)));

  function pick(e: React.MouseEvent<SVGSVGElement>) {
    if (!onSelect) return;
    const hit = (e.target as Element).closest('[data-state]')?.getAttribute('data-state');
    if (hit) return onSelect(hit);
    // Fingers are bigger than Hawaii: take the nearest state within 24px.
    const m = ref.current!.getScreenCTM();
    if (!m) return;
    const x = (e.clientX - m.e) / m.a, y = (e.clientY - m.f) / m.d;
    let best: string | null = null, near = 24 / scale;
    for (const id of IDS) {
      const s = SHAPES[id];
      const d = Math.hypot(Math.max(s.box[0] - x, 0, x - s.box[2]), Math.max(s.box[1] - y, 0, y - s.box[3]));
      if (d < near && Math.hypot(s.x - x, s.y - y) < near + 60) { near = d; best = id; }
    }
    onSelect(best);
  }

  function press(e: React.KeyboardEvent<SVGSVGElement>) {
    const id = (e.target as Element).getAttribute('data-state');
    if (!onSelect || !id || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onSelect(id);
  }

  const fx = useMemo(() => IDS.filter((id) => tiles[id]?.fx), [tiles]);
  return (
    <svg ref={ref} className={`mv ${className}`} viewBox={VIEW} onClick={pick} onKeyDown={press} role="group" aria-label="Campaign map of the United States">
      <defs>
        {HATCH.map((c) => (
          <pattern key={c} id={`hatch-${c}`} width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5.5" height="13" fill={inkOf(c)} />
          </pattern>
        ))}
      </defs>
      <path d={NATION} className="mv-shadow" transform="translate(5 13)" />
      <path d={NATION} className="mv-side" transform="translate(1.5 6)" />
      <g className="mv-states">{IDS.map((id) => <Shape key={id} id={id} live={!!onSelect} tile={tiles[id] ?? NONE} />)}</g>
      <image href="/assets/board/map-relief.webp" width={MAP_W} height={MAP_H} className="mv-relief" />
      <g className="mv-over">
        {IDS.map((id) => {
          const t = tiles[id];
          if (!t || (t.level !== 3 && !t.plan && !t.news)) return null;
          return <path key={id} d={SHAPES[id].d} className={t.plan ? 'mv-planline' : t.level === 3 ? 'mv-brass' : 'mv-news'} />;
        })}
        {fx.map((id) => <path key={`${id}${tiles[id].beat}`} d={SHAPES[id].d} className={`mv-fx mv-fx--${tiles[id].fx}`} />)}
        {selected && SHAPES[selected] && <path d={SHAPES[selected].d} className="mv-selected" />}
      </g>
      <g className="mv-labels" aria-hidden="true">{IDS.map((id) => <Label key={id} id={id} tile={tiles[id] ?? NONE} size={size} />)}</g>
      {children}
    </svg>
  );
}
