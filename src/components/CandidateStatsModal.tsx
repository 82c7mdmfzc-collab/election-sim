/** A candidate's file: ability, strengths, weak spots, mastery, and one action supplied by the caller. */
import { Emblem } from '../ui/Emblem';
import { ABILITIES, ARCHETYPES } from '../game/abilities';
import type { CandidateDef } from '../game/candidates';
import { candidateForRules } from '../game/candidateRules';
import { MASTERY_SCALE_V2, candidateAtLevel, masteryProgress, type CandidateLevel } from '../game/candidateMastery';
import { traits } from '../game/traits';
import { useProfile } from '../hooks/useProfile';
import { inkOf } from '../ui/ink';
import { AudioManager } from '../utils/audioManager';
import { Modal } from './ui/Modal';
import { useModalClose } from './ui/modalCloseContext';
import { Portrait } from './Portrait';
import { CloseIcon } from './icons';

interface Props {
  candidate: CandidateDef;
  /** Label for the single primary action button. */
  actionLabel: string;
  actionDisabled?: boolean;
  onAction: () => void;
  onClose: () => void;
  /** Optional line under the CTA, e.g. Shop affordability ("Need 1,200 more"). */
  subtext?: string;
  secondaryActionLabel?: string;
  secondaryActionDisabled?: boolean;
  onSecondaryAction?: () => void;
  secondarySubtext?: string;
}

/** What the next mastery level adds, in the same words as the trait list. */
function nextLevelGains(c: CandidateDef, level: CandidateLevel): string[] {
  if (level >= 5) return [];
  const at = (l: CandidateLevel) => candidateForRules(candidateAtLevel(c, l, MASTERY_SCALE_V2), 2);
  const now = at(level), next = at((level + 1) as CandidateLevel);
  const before = [...traits(now).good, ...traits(now).bad];
  const gains = [...traits(next).good, ...traits(next).bad].filter((t) => !before.includes(t));
  if (next.startingCash > now.startingCash) gains.unshift(`$${next.startingCash - now.startingCash}k more to start`);
  return gains;
}

export function CandidateStatsModal(props: Props) {
  return (
    <Modal label={`${props.candidate.name}: candidate file`} onClose={props.onClose} panelClassName="cs-pane">
      <File {...props} />
    </Modal>
  );
}

function File({ candidate: c, actionLabel, actionDisabled, onAction, onClose, subtext, secondaryActionLabel, secondaryActionDisabled, onSecondaryAction, secondarySubtext }: Props) {
  const requestClose = useModalClose();
  const mastery = useProfile((s) => s.profile.candidateMastery);
  const rank = masteryProgress(c, mastery);
  const t = traits(candidateForRules(candidateAtLevel(c, rank.level, MASTERY_SCALE_V2), 2));
  const gains = nextLevelGains(c, rank.level);
  const a = ABILITIES[c.id];
  return (
    <div className="cs" style={{ ['--ink' as string]: inkOf(c.color) }}>
      <Portrait className="cs-face" src={c.portraitUrl} initials={c.portrait} name={c.name} />
      <div className="cs-body">
        <div className="cs-top"><h2>{c.name}</h2><button type="button" className="howto__close" onClick={() => { AudioManager.play('quit'); requestClose(onClose); }} aria-label="Close"><CloseIcon size={18} /></button></div>
        <div className="cs-info">
        <p className="su-tag">{c.tagline.split(' — ')[0].replace(/\.$/, '')}</p>
        <div className="su-move"><Emblem id={c.id} /><span><strong>{a.name}</strong><small>{ARCHETYPES[a.archetype].effect}</small></span></div>
        <ul className="su-traits">{t.good.map((x) => <li key={x}>{x}</li>)}{t.bad.map((x) => <li key={x} className="is-bad">{x}</li>)}{t.bad.length === 0 && <li>No weak spots</li>}</ul>
        <p className="cs-next">Mastery level {rank.level}. {gains.length > 0 ? <>Next level: <b>{gains.slice(0, 2).join(', ')}</b>{gains.length > 2 && ` and ${gains.length - 2} more`}</> : 'Highest level reached.'}</p>
        </div>
        <div className="cs-acts">
          <button type="button" className="btn btn--main" disabled={actionDisabled} onClick={onAction}>{actionLabel}</button>
          {subtext && <small>{subtext}</small>}
          {secondaryActionLabel && onSecondaryAction && <button type="button" className="btn" disabled={secondaryActionDisabled} onClick={onSecondaryAction}>{secondaryActionLabel}</button>}
          {secondarySubtext && <small>{secondarySubtext}</small>}
        </div>
      </div>
    </div>
  );
}
