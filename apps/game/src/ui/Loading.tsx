import { OSM_CREDIT } from "../config";

const TIPS = [
  // Facts about Nagpur go here only once checked (docs/v2-plan.md, TODO-VERIFY).
  "Walk up to your scooter and press E to ride it.",
  "Nagpur is called the Orange City for its santra orchards.",
  "India drives on the left. So does everyone here.",
];

export function Loading() {
  const tip = TIPS[Math.floor(Date.now() / 1000) % TIPS.length];
  return (
    <div className="loading" role="status">
      <div className="spinner" aria-hidden />
      <p>Loading Nagpur…</p>
      <p className="tip">{tip}</p>
      <p className="credit">{OSM_CREDIT}</p>
    </div>
  );
}
