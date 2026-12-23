/** Medals for beating each difficulty with a candidate. */
import type { BotDifficulty } from '../game/types';
import { MEDALS } from '../utils/career';
import { LEVEL } from './posters';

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
