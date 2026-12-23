/**
 * Every picture of a candidate comes from here. To replace the artwork, drop new
 * files into public/assets/cast with the same names: docs/elector-2.1/ART_SPEC.md.
 */
const CAST = '/assets/cast';
const known = new Set(['tooley', 'trump', 'harris', 'lincoln', 'joe_biden', 'ronald_reagan', 'washington', 'starmer', 'farage', 'jfk']);

/** Head and shoulders on a transparent ground, standing on the bottom edge. */
export const bustOf = (id?: string) => (id && known.has(id) ? `${CAST}/${id}-bust.webp` : '');
/** A square crop of the face for lists, the race bar and tokens. */
export const headOf = (id?: string) => (id && known.has(id) ? `${CAST}/${id}-head.webp` : '');
