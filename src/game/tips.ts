/** How-to-play copy. One place, so every screen explains the same rules. */
export interface HelpSection { readonly title: string; readonly body: string }

export const HOW_TO_PLAY: readonly HelpSection[] = [
  { title: 'Reach 270', body: 'Every state is worth electoral votes. On election night each state goes to one campaign. Reach 270 and you win.' },
  { title: 'Plan in secret', body: 'Everyone plans at once, then all plans are revealed together. Tap a state, buy influence, and end your turn. Act in as many states as you can pay for.' },
  { title: 'Ahead, held, secured', body: 'Pale means a campaign is ahead. Solid means it holds the state, which then counts toward its total and its coalitions. A lock means secured: nobody can take it.' },
  { title: 'Collisions', body: 'If two campaigns finish level in a state, neither moves and each gets half its money back. In a state nobody has entered, each keeps one influence.' },
  { title: 'Coalitions', body: 'States belong to groups such as Swing States. Hold more than 35% of a group’s votes, and more than anyone else, and it pays you in full every round. If a rival draws level, the campaign that already has it keeps it. That money can only be spent in its own states.' },
  { title: 'Losing a coalition', body: 'You lose its income and every dollar left in its reserve. Your influence in the states stays. Spend reserves before a rival can break them.' },
  { title: 'Networks', body: 'National networks such as the Youth Vote pay cash you can spend anywhere.' },
  { title: 'When the election comes', body: 'Quick lasts eight rounds. In Standard, once every state has been entered there is a 50% chance after each round that the election is called. Everyone then gets one final round. If a campaign secures 270 votes, nobody can catch it, so the next round is the last. Round 24 is always the last.' },
  { title: 'Undecided states', body: 'A state nobody holds goes to whoever has the most support there. Controlling one of its coalitions adds one, but only if you have campaigned in the state. A tie goes to more influence there, then to more votes held across its coalitions. If still level, nobody gets it.' },
  { title: 'Three or four players', body: 'If nobody reaches 270, last place drops out and their states pass to the next choice. When two are left, the most votes wins, even below 270.' },
  { title: 'Abilities', body: 'Each candidate has one ability to use once per campaign. Everyone can see whether a rival still has theirs.' },
];

/** For saved campaigns and online rooms still running the previous rules. */
export const HOW_TO_PLAY_V2: readonly HelpSection[] = [
  { title: 'Win 270 votes', body: 'Every state is worth electoral votes. On Election Day, whoever has the most influence in a state wins them. Reach 270 and you win the campaign.' },
  { title: 'Plan in secret', body: 'Each round everyone plans at once, then all plans are revealed together. Tap a state, buy influence, and commit when you are ready.' },
  { title: 'Lead, carry, secure', body: 'Any lead wins the votes. Carry a state to make it count toward its coalition. Fill the whole track to secure it, and nobody can ever take it from you.' },
  { title: 'Clashes', body: 'If two campaigns finish level in the same state, neither moves and each gets half its money back. Watch who needs what before you spend.' },
  { title: 'Coalitions', body: 'States belong to groups such as Swing States. Carry more than half of a group and it pays you every round, into a reserve you can only spend on that group.' },
  { title: 'Networks', body: 'National networks such as the Youth Vote pay cash you can spend anywhere. Lead one to collect.' },
  { title: 'Your signature move', body: 'Every candidate has one ability, used once per campaign. Everyone can see whether a rival still has theirs.' },
  { title: 'Election Day', body: 'The date is fixed and always on screen. If nobody reaches 270, states without a leader follow their neighbors. With three or four players, last place drops out and their states pass on.' },
];
