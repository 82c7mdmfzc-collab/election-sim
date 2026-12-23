/** The mark of a candidate's signature ability, on a button-sized seal or struck onto the map. */
import { EMBLEMS } from './emblems';

function Mark({ id }: { id: string }) {
  const art = EMBLEMS[id] ?? EMBLEMS.tooley;
  return (
    <>
      {art.f && <path d={art.f} fill="currentColor" fillRule="evenodd" />}
      {art.s && <path d={art.s} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />}
    </>
  );
}

export function Emblem({ id, big, className = '' }: { id: string; big?: boolean; className?: string }) {
  return <i className={`sig${big ? ' sig--big' : ''} ${className}`} aria-hidden><svg viewBox="0 0 24 24"><Mark id={id} /></svg></i>;
}

/** Drawn inside the map's own SVG, in map units, over the state it was used on. */
export function EmblemStamp({ id, x, y, ink }: { id: string; x: number; y: number; ink: string }) {
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <circle r="46" className="stamp-ring" stroke={ink} />
      <g className="stamp">
        <circle r="40" fill={ink} /><circle r="34" className="stamp-in" />
        <g transform="translate(-24 -24) scale(2)" color="#fff"><Mark id={id} /></g>
      </g>
    </g>
  );
}
