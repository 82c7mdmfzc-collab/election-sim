import { CANDIDATE_MAP } from '../game/candidates';
import type { BotDifficulty } from '../game/types';

export const posterOf = (candidateId: string) => (CANDIDATE_MAP[candidateId]?.portraitUrl ?? '').replace('/portraits/', '/victory/');

export const LEVEL: Record<BotDifficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', impossible: 'Impossible' };
