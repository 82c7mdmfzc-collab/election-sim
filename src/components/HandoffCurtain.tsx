/**
 * Pass-and-play curtain: an opaque screen between secret plans. The timer is held
 * until the next player taps (the ack key is shared with useTurnTimer).
 */
import { CANDIDATE_MAP } from '../game/candidates';
import { useGameStore, useHandoffAckKey, usePlayerColors } from '../game/store';
import { inkOf } from '../ui/ink';
import { Portrait } from './Portrait';

export function HandoffCurtain() {
  const phase = useGameStore((s) => s.phase);
  const turn = useGameStore((s) => s.turn);
  const index = useGameStore((s) => s.activePlayerIndex);
  const players = useGameStore((s) => s.players);
  const single = useGameStore((s) => s.multiplayerMode === 'single');
  const acknowledge = useGameStore((s) => s.acknowledgeHandoff);
  const ackKey = useHandoffAckKey();
  const colors = usePlayerColors();
  const next = players.filter((p) => !p.eliminated)[index];
  // Nobody has planned yet when the first seat starts, so there is nothing to hide.
  if (phase !== 'PLANNING' || !single || index === 0 || !next || next.isBot || ackKey === `${turn}:${index}`) return null;
  return (
    <div className="handoff" style={{ ['--ink' as string]: inkOf(colors[next.id]?.id ?? 'blue') }}>
      <Portrait src={CANDIDATE_MAP[next.candidateId]?.portraitUrl ?? ''} initials={next.name.slice(0, 2)} name="" />
      <div><span>Pass the device to</span><h2>{next.name}</h2><button type="button" className="btn btn--main handoff__btn" onClick={() => acknowledge()}>I have it</button></div>
    </div>
  );
}
