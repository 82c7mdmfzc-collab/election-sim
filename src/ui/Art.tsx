/** Campaign poster art. Every poster has a blank ribbon; the game prints on it. */
import { CANDIDATE_MAP } from '../game/candidates';
import type { BotDifficulty } from '../game/types';
import { MEDALS } from '../utils/career';

export const posterOf = (candidateId: string) => (CANDIDATE_MAP[candidateId]?.portraitUrl ?? '').replace('/portraits/', '/victory/');

export function Poster({ candidateId, ribbon, className = '', eager }: { candidateId: string; ribbon: string; className?: string; eager?: boolean }) {
  const size = Math.min(92, 900 / Math.max(6, ribbon.length));
  return (
    <div className={`poster ${className}`}>
      <img src={posterOf(candidateId)} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
      <svg viewBox="0 0 1024 576" aria-hidden>
        <path id={`rb-${candidateId}`} d="M 90 122 Q 512 74 934 122" fill="none" />
        <text fontSize={size} dy={size * 0.34 - 24} textAnchor="middle"><textPath href={`#rb-${candidateId}`} startOffset="50%">{ribbon}</textPath></text>
      </svg>
    </div>
  );
}

export const LEVEL: Record<BotDifficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', impossible: 'Impossible' };

/** Four campaign buttons: struck once you beat that difficulty with this candidate. */
export function Medals({ won, labels, fresh, only }: { won: readonly BotDifficulty[]; labels?: boolean; fresh?: readonly BotDifficulty[]; /** Leave out the ones still to win. */ only?: boolean }) {
  return (
    <ul className={`medals${labels ? ' medals--labels' : ''}`} aria-label={won.length ? `Beaten: ${MEDALS.filter((m) => won.includes(m)).map((m) => LEVEL[m]).join(', ')}` : 'No medals yet'}>
      {MEDALS.map((m, i) => (only && !won.includes(m)) ? null : (
        <li key={m} className={`medal medal--${m}${won.includes(m) ? ' is-won' : ''}${fresh?.includes(m) ? ' is-fresh' : ''}`} title={LEVEL[m]}>
          <svg viewBox="0 0 40 40" aria-hidden>
            <circle cx="20" cy="20" r="17" className="medal-rim" />
            <circle cx="20" cy="20" r="13" className="medal-face" />
            {i === 3
              ? <path d="M20 9l3 6.6 7.2.7-5.4 4.8 1.6 7.1L20 24.500l-6.400 3.700 1.600-7.100-5.400-4.800 7.200-.7z" className="medal-mark" />
              : Array.from({ length: i + 1 }, (_, n) => <rect key={n} x={20 - (i * 6 + 4) / 2 + n * 6} y={13} width={4} height={14} rx={1} className="medal-mark" />)}
          </svg>
          {labels && <span>{LEVEL[m]}</span>}
        </li>
      ))}
    </ul>
  );
}
