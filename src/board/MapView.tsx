/**
 * The map. Purely presentational: callers hand it one Tile per state, so the board,
 * the recap, election night, results and home all share the same picture.
 *
 * Three steps of one colour say who has a state: pale is ahead, solid is held,
 * deep with a lock is secured. Grey means nobody has been there.
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { STATE_MAP } from '../game/statesData';
import type { PlayerColorId } from '../game/candidates';
import { themePaper } from '../game/mapTheme';
import { inkOf, mix } from '../ui/ink';
import { MAP_H, SHAPES } from './mapData';
import './map.css';

export interface Tile {
  owner?: PlayerColorId;
  /** 0 nobody · 1 ahead · 2 held · 3 secured */
  level: 0 | 1 | 2 | 3;
  /** Somebody has influence here but nobody is ahead. */
  entered?: boolean;
  /** Another campaign is within one influence. */
  rival?: PlayerColorId;
  /** Influence planned this round. */
  plan?: number;
  dim?: boolean;
  /** Asks to be tapped: a debate, or the state a tip is about. */
  news?: boolean;
  lit?: boolean;
  /** One-off reaction; `beat` restarts it. */
  fx?: 'flip' | 'secure' | 'clash' | 'call';
  beat?: number;
}
export type Tiles = Record<string, Tile>;

const DARK = '#14171b';
function tileFill(t: Tile): string {
  if (!t.owner || !t.level) return t.entered ? mix(themePaper(), DARK, 0.16) : themePaper();
  const ink = inkOf(t.owner);
  return t.level === 1 ? mix(themePaper(), ink, 0.36) : t.level === 2 ? ink : mix(ink, DARK, 0.36);
}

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
const NUDGE: Record<string, [number, number]> = { FL: [4, -4], LA: [-6, -2], MI: [4, 6], HI: [-42, -14], KY: [-4, 4], TN: [8, 0], NY: [-6, 2], WV: [-4, 3], ID: [8, 6], ME: [2, 9], CA: [-2, -8] };

const VIEW = `16 14 986 ${MAP_H - 26}`;

/** What a screen reader says for a state: name, size, standing and this round's plan. */
const STANDING = ['untouched', 'leaning', 'held', 'secured'];
function spoken(id: string, tile: Tile): string {
  const s = STATE_MAP[id];
  const how = tile.level === 0 && tile.entered ? 'nobody ahead' : STANDING[tile.level];
  return `${s.name}, ${s.electoralVotes} electoral votes, ${how}${tile.owner && tile.level ? ` by ${tile.owner}` : ''}${tile.rival ? `, ${tile.rival} close behind` : ''}${tile.plan ? `, ${tile.plan} planned` : ''}`;
}

const Shape = memo(function Shape({ id, tile, live }: { id: string; tile: Tile; live: boolean }) {
  return (
    <g className={`mv-s${tile.dim ? ' is-dim' : ''}`} data-state={id} {...(live ? { tabIndex: 0, role: 'button', 'aria-label': spoken(id, tile) } : {})}>
      <path d={SHAPES[id].d} fill={tileFill(tile)} />
      {tile.lit && <path d={SHAPES[id].d} className="mv-lit" />}
    </g>
  );
}, (a, b) => a.live === b.live && sameTile(a, b));

function sameTile(a: { id: string; tile: Tile }, b: { id: string; tile: Tile }) {
  const x = a.tile, y = b.tile;
  return x.owner === y.owner && x.level === y.level && x.entered === y.entered && x.rival === y.rival && x.plan === y.plan && x.dim === y.dim && x.news === y.news && x.lit === y.lit && x.fx === y.fx && x.beat === y.beat;
}

const Lock = ({ x, y, s }: { x: number; y: number; s: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s / 10})`} className="mv-lock">
    <rect x="-4.6" y="-0.6" width="9.2" height="6.8" rx="1.3" /><path d="M-2.7-.6v-2.2a2.7 2.7 0 0 1 5.4 0v2.2" />
  </g>
);

const Label = memo(function Label({ id, tile, size, quiet }: { id: string; tile: Tile; size: number; quiet?: boolean }) {
  const s = SHAPES[id];
  const ev = STATE_MAP[id].electoralVotes;
  const [dx, dy] = NUDGE[id] ?? [0, 0];
  const x = s.x + dx, y = s.y + dy;
  const card = CARDS[id];
  const locked = tile.level === 3 && !quiet;
  const cls = `mv-l${tile.level >= 2 ? ' on-ink' : ''}${id === 'HI' ? ' at-sea' : ''}${tile.dim ? ' is-dim' : ''}`;
  /** The votes line. This round's planned influence takes its place, so it never lands on a neighbour. */
  const votes = (px: number, py: number, fs: number) => {
    if (tile.plan) return (
      <g className="mv-plan" transform={`translate(${px} ${py - fs * 0.34})`} key={tile.plan}>
        <rect x={-fs * 0.88} y={-fs * 0.6} width={fs * 1.76} height={fs * 1.2} rx={fs * 0.22} />
        <text y={fs * 0.36} fontSize={fs}>+{tile.plan}</text>
      </g>
    );
    const w = String(ev).length * fs * 0.29;
    return <>
      {locked && <Lock x={px - w - fs * 0.02} y={py - fs * 0.38} s={fs * 0.62} />}
      <text x={locked ? px + fs * 0.36 : px} y={py} fontSize={fs} className="mv-ev">{ev}</text>
    </>;
  };
  /** A dot in a rival's colour: they are one influence behind, or level. */
  const threat = (px: number, py: number) => (tile.rival && tile.level < 3 ? <circle className="mv-rival" cx={px} cy={py} r={size * 0.27} fill={inkOf(tile.rival)} /> : null);

  if (card) {
    const cy = card[1];
    const slim = size > 24;
    const cx = slim ? SLIM_X[card[0]] : card[0], w = slim ? SLIM_W : CARD_W;
    return (
      <g className={cls} data-state={id}>
        <path className="mv-lead" d={`M${s.x} ${s.y}L${cx < 850 ? cx + w / 2 : cx} ${cx < 850 ? cy + CARD_H : cy + CARD_H / 2}`} />
        <rect className="mv-card" x={cx} y={cy} width={w} height={CARD_H} rx="5" fill={tileFill(tile)} />
        {slim
          ? <><text x={cx + w * 0.29} y={cy + CARD_H * 0.68} fontSize={size}>{id}</text>{votes(cx + w * 0.72, cy + CARD_H * 0.68, size * 0.88)}</>
          : <><text x={cx + w / 2} y={cy + CARD_H * 0.46} fontSize="25">{id}</text>{votes(cx + w / 2, cy + CARD_H * 0.88, Math.max(20, size * 0.88))}</>}
        {threat(cx + w - 2, cy + 3)}
      </g>
    );
  }
  const roomy = s.r * 2 > size * 1.75 || id === 'FL' || id === 'MI' || id === 'NY';
  const inline = !roomy && INLINE.has(id) && s.box[2] - s.box[0] > size * 2.6;
  return (
    <g className={cls} data-state={id}>
      {inline
        ? <><text x={x - size * 0.5} y={y + size * 0.34} fontSize={size}>{id}</text>{votes(x + size * 0.72, y + size * 0.34, size * 0.86)}</>
        : <>
            {(roomy || !tile.plan) && <text x={x} y={y + (roomy ? 0 : size * 0.34)} fontSize={size}>{id}</text>}
            {roomy ? votes(x, y + size * 0.88, size * 0.9)
              : tile.plan ? votes(x, y + size * 0.34, size)
              : locked && <Lock x={x} y={y - size * 0.62} s={size * 0.55} />}
          </>}
      {threat(x + size * (inline ? 1.35 : 1.02), y - size * (inline ? 0.3 : 0.6))}
    </g>
  );
}, (a, b) => a.size === b.size && sameTile(a, b));

const IDS = Object.keys(SHAPES);
const NONE: Tile = { level: 0 };

export function MapView({ tiles, selected, onSelect, children, className = '', bare, quiet }: {
  tiles: Tiles;
  selected?: string | null;
  /** Null when the player taps open water. */
  onSelect?: (id: string | null) => void;
  /** Extra SVG drawn above the labels, in map units. */
  children?: ReactNode;
  className?: string;
  /** No labels or cards: for pictures too small to read. */
  bare?: boolean;
  /** Leave out locks: the deeper colour is enough when nobody is planning. */
  quiet?: boolean;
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
  const size = Math.round(Math.max(17, Math.min(32, 12.2 / scale)));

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
      <g className="mv-states">{IDS.map((id) => <Shape key={id} id={id} live={!!onSelect} tile={tiles[id] ?? NONE} />)}</g>
      <g className="mv-over">
        {IDS.map((id) => {
          const t = tiles[id];
          if (!t || (!t.plan && !t.news)) return null;
          return <path key={id} d={SHAPES[id].d} className={t.plan ? 'mv-planline' : 'mv-news'} />;
        })}
        {fx.map((id) => <path key={`${id}${tiles[id].beat}`} d={SHAPES[id].d} className={`mv-fx mv-fx--${tiles[id].fx}`} />)}
        {selected && SHAPES[selected] && <><path d={SHAPES[selected].d} className="mv-halo" /><path d={SHAPES[selected].d} className="mv-selected" /></>}
      </g>
      {!bare && <g className="mv-labels" aria-hidden="true">{IDS.map((id) => <Label key={id} id={id} tile={tiles[id] ?? NONE} size={size} quiet={quiet} />)}</g>}
      {children}
    </svg>
  );
}

/** A coalition drawn as the states in it: its icon everywhere in the game. */
export const GroupMap = memo(function GroupMap({ members, className = '' }: { members: readonly string[]; className?: string }) {
  const on = new Set(members);
  return (
    <svg className={`gm ${className}`} viewBox="20 36 900 556" aria-hidden="true">
      {IDS.map((id) => <path key={id} d={SHAPES[id].d} className={on.has(id) ? 'on' : ''} />)}
    </svg>
  );
});
