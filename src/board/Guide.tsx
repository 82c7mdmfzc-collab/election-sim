import type { Tip } from './useGuide';

export function GuideCard({ tip, onClose }: { tip: Tip; onClose: () => void }) {
  return <div className="guide" role="status" key={tip.id}><strong>{tip.title}</strong><p>{tip.text}</p><button type="button" onClick={onClose}>Turn off tips</button></div>;
}
