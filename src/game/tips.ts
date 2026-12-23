/** How-to-play copy. One place, so every screen explains the same rules. */
export interface HelpSection { readonly title: string; readonly body: string }

export const HOW_TO_PLAY: readonly HelpSection[] = [
  { title: 'Win 270 votes', body: 'Every state is worth electoral votes. On Election Day, whoever has the most influence in a state wins them. Reach 270 and you win the campaign.' },
  { title: 'Plan in secret', body: 'Each round everyone plans at once, then all plans are revealed together. Tap a state, buy influence, and commit when you are ready.' },
  { title: 'Lead, carry, secure', body: 'Any lead wins the votes. Carry a state to make it count toward its coalition. Fill the whole track to secure it, and nobody can ever take it from you.' },
  { title: 'Clashes', body: 'If two campaigns finish level in the same state, neither moves and each gets half its money back. Watch who needs what before you spend.' },
  { title: 'Coalitions', body: 'States belong to groups such as Swing States. Carry more than half of a group and it pays you every round, into a reserve you can only spend on that group.' },
  { title: 'Networks', body: 'National networks such as the Youth Vote pay cash you can spend anywhere. Lead one to collect.' },
  { title: 'Your signature move', body: 'Every candidate has one ability, used once per campaign. Everyone can see whether a rival still has theirs.' },
  { title: 'Election Day', body: 'The date is fixed and always on screen. If nobody reaches 270, states without a leader follow their neighbors. With three or four players, last place drops out and their states pass on.' },
];
