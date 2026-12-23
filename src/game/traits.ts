/** A candidate's strengths and weak spots in plain words, biggest first. */
import type { CandidateDef } from './candidates';
import { NATIONAL_GROUP_MAP, STATE_GROUP_MAP, groupDisplayName } from './config';

const groupName = (id: string) => { const g = STATE_GROUP_MAP[id] ?? NATIONAL_GROUP_MAP[id]; return g ? groupDisplayName(g) : id; };
const sign = (n: number, up: string, down: string) => `${Math.round(Math.abs(n) * 100)}% ${n > 0 ? up : down}`;

/** One line per group: a group that is cheaper and pays more reads as a single strength. */
export function traits(c: CandidateDef): { good: string[]; bad: string[] } {
  const all = [...new Set([...Object.keys(c.affinities), ...Object.keys(c.payoutModifiers)])].map((id) => {
    const cost = c.affinities[id] ?? 0, pay = c.payoutModifiers[id] ?? 0;
    const parts = [cost && sign(cost, 'cheaper', 'dearer'), pay && `pays ${sign(pay, 'more', 'less')}`].filter(Boolean);
    return { n: cost + pay, text: `${groupName(id)} ${parts.join(', ')}`, parts: parts.length };
  }).filter((t) => t.parts > 0).sort((a, b) => Math.abs(b.n) - Math.abs(a.n));
  return { good: all.filter((t) => t.n >= 0).map((t) => t.text), bad: all.filter((t) => t.n < 0).map((t) => t.text) };
}
