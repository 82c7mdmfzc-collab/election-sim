import type { GamePhase } from './types';

export function canResumeCampaign(phase: GamePhase): boolean {
  return ['PLANNING', 'RESOLUTION', 'ELECTION', 'ELECTION_TALLY', 'GAME_OVER'].includes(phase);
}

export function hasUnfinishedCampaign(phase: GamePhase): boolean {
  return canResumeCampaign(phase) && phase !== 'GAME_OVER';
}
