/** The match-up: who is running and how this campaign ends. */
import { useEffect } from 'react';
import { briefOf } from '../game/briefs';
import { MODIFIER_MAP, modifierText } from '../game/modifiers';
import { electionDay, electionOutlook, rulesFor } from '../game/rules';
import { useGameStore, usePlayerColors } from '../game/store';
import { Portrait } from '../components/Portrait';
import { bustOf } from '../ui/cast';
import { inkVars } from '../ui/ink';

export function Intro() {
  const game = useGameStore();
  const colors = usePlayerColors();
  const { clearVersus } = game;
  const v3 = rulesFor(game).version === 3;
  const look = v3 ? electionOutlook(game) : null;
  const day = electionDay(game);
  useEffect(() => { const t = window.setTimeout(clearVersus, 4200); return () => window.clearTimeout(t); }, [clearVersus]);
  const twist = (game.activeModifierIds ?? []).map((id) => MODIFIER_MAP[id]).filter(Boolean);
  return (
    <div className={`vs vs--${game.players.length}`} onClick={clearVersus}>
      <div className="vs-row">
        {game.players.map((p) => (
          <section key={p.id} style={inkVars(colors[p.id]?.id)}>
            <Portrait src={bustOf(p.candidateId)} initials={p.name.slice(0, 2)} name="" />
            <div><h2>{p.name}</h2><p>{briefOf(p.candidateId).plan}</p></div>
          </section>
        ))}
      </div>
      <footer>
        <strong>{game.modifiers?.winThreshold ?? 270} votes to win</strong>
        <span>{twist.length ? twist.map((t) => `${t.name}: ${modifierText(t, game.rulesVersion)}`).join(' ') : look ? `Claim every state and the election can be called. Round ${look.limit} at the latest.` : day != null ? `The vote follows round ${day}.` : 'First to the line.'}</span>
        <small>Tap to begin</small>
      </footer>
    </div>
  );
}
