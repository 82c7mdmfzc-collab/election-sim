/** Campaign colours. White type is readable on every ink; dark type on every tint. */
import { isColorblindPaletteActive } from '../game/playerColors';
import type { PlayerColorId } from '../game/candidates';

const INK: Record<PlayerColorId, string> = { red: '#d0342c', blue: '#2a62cc', green: '#24794d', purple: '#7a4fc4' };
const INK_CB: Record<PlayerColorId, string> = { red: '#c65200', blue: '#00629c', green: '#007f5d', purple: '#a8447c' };
/** The same hues, lifted for text and thin marks on charcoal. */
const BRIGHT: Record<PlayerColorId, string> = { red: '#ff8178', blue: '#86aefb', green: '#6fcf9b', purple: '#bda0f2' };
const BRIGHT_CB: Record<PlayerColorId, string> = { red: '#ff9d57', blue: '#5cb8f2', green: '#3fd3ab', purple: '#eaa3cb' };

export const inkOf = (id: PlayerColorId) => (isColorblindPaletteActive() ? INK_CB : INK)[id];
export const brightOf = (id: PlayerColorId) => (isColorblindPaletteActive() ? BRIGHT_CB : BRIGHT)[id];
/** CSS variables for anything drawn in a campaign's colour. */
export const inkVars = (id?: PlayerColorId) => ({ ['--ink' as string]: inkOf(id ?? 'blue'), ['--bright' as string]: brightOf(id ?? 'blue') });

export function mix(a: string, b: string, t: number): string {
  const n = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t)).join(',')})`;
}
export const money = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(k % 1000 === 0 ? 0 : 2)}M` : Math.round(k) === 0 ? '$0' : `$${Math.round(k)}k`);
