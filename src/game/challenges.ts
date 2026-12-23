/** One standing challenge per candidate (pure). Each asks you to play to who they are. */
import { STATE_GROUPS, NATIONAL_GROUPS } from './config';
import { STATE_MAP } from './statesData';
import type { ElectoralResult, GameState, PlayerId } from './types';

export interface Challenge { readonly title: string; readonly text: string; readonly met: (s: GameState, r: ElectoralResult, me: PlayerId) => boolean }

const won = (r: ElectoralResult, me: PlayerId) => r.winner === me;
const holds = (r: ElectoralResult, me: PlayerId, ...ids: string[]) => ids.every((id) => r.stateLeaders[id] === me);
const secured = (s: GameState, me: PlayerId) => Object.keys(s.securedBy).filter((id) => s.securedBy[id] === me);
const coalitions = (s: GameState, me: PlayerId) => STATE_GROUPS.filter((g) => s.stateGroupDominance[g.id] === me).length;
const carried = (r: ElectoralResult, me: PlayerId) => Object.values(r.stateLeaders).filter((p) => p === me).length;

export const CHALLENGES: Record<string, Challenge> = {
  tooley: { title: 'Every platform', text: 'Win while leading 30 states.', met: (_, r, me) => won(r, me) && carried(r, me) >= 30 },
  trump: { title: 'The big ones', text: 'Win with Florida, Texas and Pennsylvania.', met: (_, r, me) => won(r, me) && holds(r, me, 'FL', 'TX', 'PA') },
  harris: { title: 'Broad church', text: 'Win while leading 8 coalitions.', met: (s, r, me) => won(r, me) && coalitions(s, me) >= 8 },
  lincoln: { title: 'A house united', text: 'Win with Illinois, Virginia and Georgia.', met: (_, r, me) => won(r, me) && holds(r, me, 'IL', 'VA', 'GA') },
  joe_biden: { title: 'Home state', text: 'Win with Pennsylvania secured.', met: (s, r, me) => won(r, me) && s.securedBy.PA === me },
  ronald_reagan: { title: 'Morning in America', text: 'Win with 400 votes or more.', met: (_, r, me) => won(r, me) && (r.evByPlayer[me] ?? 0) >= 400 },
  washington: { title: 'The original thirteen', text: 'Win while leading 9 of the first 13 states.', met: (_, r, me) => won(r, me) && ['DE', 'PA', 'NJ', 'GA', 'CT', 'MA', 'MD', 'SC', 'NH', 'VA', 'NY', 'NC', 'RI'].filter((id) => r.stateLeaders[id] === me).length >= 9 },
  starmer: { title: 'Fully costed', text: 'Win with less than $50k left.', met: (s, r, me) => won(r, me) && (s.players.find((p) => p.id === me)?.nationalCash ?? 99) < 50 },
  farage: { title: 'Outsider', text: 'Win without California or New York.', met: (_, r, me) => won(r, me) && r.stateLeaders.CA !== me && r.stateLeaders.NY !== me },
  jfk: { title: 'To the moon', text: 'Win with 150 votes secured.', met: (s, r, me) => won(r, me) && secured(s, me).reduce((a, id) => a + (STATE_MAP[id]?.electoralVotes ?? 0), 0) >= 150 },
};
export const networkCount = NATIONAL_GROUPS.length;
