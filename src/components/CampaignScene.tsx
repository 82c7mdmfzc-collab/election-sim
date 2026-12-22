import { CANDIDATE_MAP } from '../game/candidates';

/** Decorative cast, using the same local portraits as the playable roster. */
export function CampaignScene() {
  return (
    <div className="campaign-scene" aria-hidden="true">
      <div className="campaign-scene__orbit" />
      {['lincoln', 'tooley', 'trump'].map((id, index) => {
        const candidate = CANDIDATE_MAP[id];
        return candidate ? (
          <div key={id} className={`campaign-scene__card campaign-scene__card--${index}`}>
            <img src={candidate.portraitUrl} alt="" draggable={false} />
            <span>{candidate.name}</span>
          </div>
        ) : null;
      })}
      <div className="campaign-scene__seal"><strong>270</strong><span>TO WIN</span></div>
    </div>
  );
}
