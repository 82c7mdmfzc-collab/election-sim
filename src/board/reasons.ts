/** Why a move is not available, in the player's words. */
export function reasonText(reason?: string): string {
  if (!reason) return 'Not available';
  if (reason.startsWith('Insufficient')) return 'Not enough cash';
  const cap = reason.match(/can only buy (\d+)/);
  if (cap) return `First visit: ${cap[1]} at most`;
  if (reason.startsWith('Exceeds')) return 'Already full';
  return reason;
}
