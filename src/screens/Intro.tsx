/** The match-up: who is running, how they play and the one move to watch for. */
import { Emblem } from '../ui/Emblem';
import { useEffect } from 'react';
import { ABILITIES, ARCHETYPES } from '../game/abilities';
import { CANDIDATE_MAP } from '../game/candidates';
import { MODIFIER_MAP } from '../game/modifiers';
import { electionDay, rulesFor } from '../game/rules';
import { useGameStore, usePlayerColors } from '../game/store';
import { Portrait } from '../components/Portrait';
import { inkOf } from '../ui/ink';

export function Intro() {
  const game = useGameStore();
  const colors = usePlayerColors();
  const { clearVersus } = game;
  const v2 = rulesFor(game).version === 2;
  useEffect(() => { const t = window.setTimeout(clearVersus, 3800); return () => window.clearTimeout(t); }, [clearVersus]);
  const twist = (game.activeModifierIds ?? []).map((id) => MODIFIER_MAP[id]).filter(Boolean);
  return (
    <div className={`vs vs--${game.players.length}`} onClick={clearVersus}>
      <div className="vs-row">
        {game.players.map((p) => {
          const a = ABILITIES[p.candidateId];
          return (
            <section key={p.id} style={{ ['--ink' as string]: inkOf(colors[p.id]?.id ?? 'blue') }}>
              <Portrait src={CANDIDATE_MAP[p.candidateId]?.portraitUrl ?? ''} initials={p.name.slice(0, 2)} name="" />
              <div><h2>{p.name}</h2>{v2 && a && <p><Emblem id={p.candidateId} /><span><b>{a.name}</b><small>{ARCHETYPES[a.archetype].label}</small></span></p>}</div>
            </section>
          );
        })}
      </div>
      <footer><strong>{v2 ? `Election Day is round ${electionDay(game)}` : 'Race to 270'}</strong><span>{twist.length ? twist.map((t) => `${t.name}: ${t.description}`).join(' ') : `${game.modifiers?.winThreshold ?? 270} votes wins it`}</span><small>Tap to begin</small></footer>
    </div>
  );
}
