import type { CandidateDef } from '../game/candidates';
import { Portrait } from './Portrait';
import { playerColorHex } from '../game/playerColors';

/** A readable overview; the existing stats dialog keeps the full modifier sheet. */
export function CandidateSpotlight({ candidate, onInspect }: { candidate: CandidateDef; onInspect: () => void }) {
  const advantages = [
    ...Object.entries(candidate.affinities).filter(([, n]) => n > 0).map(([name, n]) => ({ name, value: `${Math.round(n * 100)}% cheaper` })),
    ...Object.entries(candidate.payoutModifiers).filter(([, n]) => n > 0).map(([name, n]) => ({ name, value: `+${Math.round(n * 100)}% income` })),
  ].slice(0, 3);
  return (
    <aside className="candidate-spotlight" style={{ ['--p-color' as string]: playerColorHex(candidate.color) }}>
      <Portrait className="candidate-spotlight__portrait" src={candidate.portraitUrl} initials={candidate.portrait} name={candidate.name} />
      <div className="candidate-spotlight__info">
        <span className="game-eyebrow">CAMPAIGN DOSSIER</span>
        <h2>{candidate.name}</h2>
        <p>{candidate.tagline}</p>
        <span className="candidate-spotlight__budget">${candidate.startingCash}k <small>starting budget</small></span>
        <ul>{advantages.map(({ name, value }) => <li key={`${name}:${value}`}><span>{name}</span><strong>{value}</strong></li>)}</ul>
        <button type="button" onClick={onInspect}>Full candidate stats <span aria-hidden="true">↗</span></button>
      </div>
    </aside>
  );
}
