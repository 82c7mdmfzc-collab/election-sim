/** Map ink for each seat. Deeper than the UI accents so white type stays readable on it. */
import { isColorblindPaletteActive } from '../game/playerColors';
import type { PlayerColorId } from '../game/candidates';

const INK: Record<PlayerColorId, string> = { red: '#b8203a', blue: '#1f55bd', green: '#1c7f4f', purple: '#6f3fb8' };
const INK_CB: Record<PlayerColorId, string> = { red: '#c65200', blue: '#00629c', green: '#007f5d', purple: '#a8447c' };
/** The same hues, lifted for text and thin marks on the navy room. */
const BRIGHT: Record<PlayerColorId, string> = { red: '#ff7d8d', blue: '#7fadff', green: '#5fd598', purple: '#b999f5' };
const BRIGHT_CB: Record<PlayerColorId, string> = { red: '#ff9d57', blue: '#5cb8f2', green: '#3fd3ab', purple: '#eaa3cb' };

export const inkOf = (id: PlayerColorId) => (isColorblindPaletteActive() ? INK_CB : INK)[id];
export const brightOf = (id: PlayerColorId) => (isColorblindPaletteActive() ? BRIGHT_CB : BRIGHT)[id];

export const PAPER = '#efe3c8';

export function mix(a: string, b: string, t: number): string {
  const n = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t)).join(',')})`;
}
export const money = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(k % 1000 === 0 ? 0 : 2)}M` : Math.round(k) === 0 ? '$0' : `$${Math.round(k)}k`);
