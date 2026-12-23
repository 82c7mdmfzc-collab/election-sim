/** What each candidate is for, in the words of the selection screen. Prices and perks live in candidates.ts. */
import { CANDIDATE_MAP, type CandidateDef } from './candidates';
import { STATE_GROUPS_BY_STATE } from './config';
import { ALL_STATES } from './statesData';

export interface Brief {
  /** The kind of campaign this is. */
  plan: string;
  /** One sentence on how it wins. */
  how: string;
  opening: string;
  /** Two or three states to open with, shown on the map. */
  start: string[];
}

export const BRIEFS: Record<string, Brief> = {
  tooley: { plan: 'Generalist', how: 'Well funded, with no weak ground. Go wherever rivals are not.', opening: 'Hold Ohio and Indiana, then build Manufacturing Base.', start: ['OH', 'IN'] },
  trump: { plan: 'Industrial heartland', how: 'Cheap factories, oil and farms. Win the middle and let it pay.', opening: 'Hold Ohio and Pennsylvania for Manufacturing Base.', start: ['OH', 'PA'] },
  harris: { plan: 'Metro coalitions', how: 'High Tech states are cheap and the Women’s Movement pays her more.', opening: 'Hold Virginia and Michigan for High Tech.', start: ['VA', 'MI'] },
  lincoln: { plan: 'Swing-state broker', how: 'Swing States and Export Driven pay him more than anyone.', opening: 'Hold Georgia and North Carolina, then reach into Swing States.', start: ['GA', 'NC'] },
  joe_biden: { plan: 'Union defence', how: 'Cheap industrial and college states. Take them early and hold on.', opening: 'Hold Michigan and Illinois for Manufacturing Base.', start: ['MI', 'IL'] },
  ronald_reagan: { plan: 'Sun Belt sweep', how: 'Discounts from Virginia to Arizona. Swing States and Old South overlap.', opening: 'Hold North Carolina and Virginia: they count for both coalitions.', start: ['NC', 'VA'] },
  washington: { plan: 'Flexible balance', how: 'The deepest pockets and small perks. Outspend, do not specialise.', opening: 'Hold Ohio and Wisconsin, then follow the board.', start: ['OH', 'WI'] },
  starmer: { plan: 'Technocrat', how: 'The best prices in technology and college states, on the smallest budget.', opening: 'Hold Massachusetts and Virginia: both count twice.', start: ['MA', 'VA'] },
  farage: { plan: 'Southern insurgent', how: 'The cheapest route through the South, backed by the Gun Lobby.', opening: 'Hold Georgia and North Carolina for Old South.', start: ['GA', 'NC'] },
  jfk: { plan: 'Youth and technology', how: 'The Youth Vote pays early. High Tech pays late.', opening: 'Lead the Youth Vote, then hold Michigan and Virginia.', start: ['MI', 'VA'] },
};

/** Best discount or worst surcharge a candidate has in each state, for the selection map. */
export function favoured(c: CandidateDef): { good: string[]; bad: string[] } {
  const good: string[] = [], bad: string[] = [];
  for (const s of ALL_STATES) {
    const all = (STATE_GROUPS_BY_STATE[s.id] ?? []).map((g) => c.affinities[g] ?? 0);
    // The best of a state's coalitions sets the price, so one neutral group cancels a surcharge.
    const best = all.length ? Math.max(...all) : 0;
    if (best > 0) good.push(s.id); else if (best < 0) bad.push(s.id);
  }
  return { good, bad };
}

export const briefOf = (id: string): Brief => BRIEFS[id] ?? BRIEFS[CANDIDATE_MAP.tooley.id];
