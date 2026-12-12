// The phone's M8 apps: Challenges (start one), the Shop (shirts and scooter paint for coins), and
// the Diary (foods tried, best scores, what's been earned).

import { useEffect, useState } from "react";
import { CHALLENGES, formatTime, goal as goalText, useChallenge } from "../game/challenges";
import { startChallenge, stopChallenge } from "../game/ChallengeView";
import { FOODS } from "../game/activities";
import { ITEMS, owns, SHOP_NAME } from "../game/shop";
import { equip, spend, toast, unlock } from "../game/progress";
import { parked } from "../vehicles/parked";
import { useGame } from "../store";

export function ChallengesApp({ done }: { done: () => void }) {
  const run = useChallenge((s) => s.run);
  const completed = useGame((s) => s.game?.completedChallenges ?? []);
  const [why, setWhy] = useState<string>();
  return (
    <div className="phone-list">
      {run && (
        <button className="phone-row clear" onClick={stopChallenge} data-testid="stop-challenge">
          ✕ Stop: {run.title}
        </button>
      )}
      {why && <p className="hint">{why}</p>}
      {CHALLENGES.map((c) => (
        <button
          key={c.id}
          className="phone-row"
          disabled={!!run}
          data-testid={`challenge-${c.id}`}
          onClick={async () => {
            const err = await startChallenge(c.id);
            if (err) setWhy(err);
            else done();
          }}
        >
          <span>
            <strong>
              {c.icon} {c.title} {completed.includes(c.id) ? "✓" : ""}
            </strong>
            <small>{c.blurb}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function ShopApp() {
  const game = useGame((s) => s.game);
  if (!game) return null;
  const worn = { shirt: game.equipped?.shirt ?? "#ff8c1a", paint: game.equipped?.paint ?? "#d9381e" };
  return (
    <div className="phone-list">
      <p className="hint">
        {SHOP_NAME} · 🪙 {game.coins}
      </p>
      {ITEMS.map((it) => {
        const mine = owns(it, game.unlocks);
        const on = worn[it.slot] === it.value;
        return (
          <button
            key={it.id}
            className="phone-row"
            data-testid={`item-${it.id}`}
            disabled={on || (!mine && (!!it.needs || game.coins < it.price))}
            onClick={() => {
              if (!mine) {
                if (!spend(it.price)) return;
                unlock(it.id);
              }
              equip(it.slot, it.value);
              if (it.slot === "paint" && !parked.repaintOwn(it.value)) toast("Your scooter gets its new paint when you park it");
            }}
          >
            <span>
              <strong>
                <span className="swatch" style={{ background: it.value }} /> {it.name}
              </strong>
              <small>{on ? "Wearing it" : mine ? "Yours: tap to use" : it.needs ? `Earn it: ${it.needsLabel}` : "Tap to buy"}</small>
            </span>
            <span className="dist">{on || mine ? "" : it.needs ? "🔒" : `🪙 ${it.price}`}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DiaryApp() {
  const game = useGame((s) => s.game);
  if (!game) return null;
  const st = game.stats ?? {};
  const best = [
    ["🏏 Gully cricket, best innings", st.cricket !== undefined ? `${st.cricket} runs` : "—"],
    ["🪁 Kites cut in a round", st.kite !== undefined ? `${st.kite}` : "—"],
    ...Object.entries(st)
      .filter(([k]) => k.startsWith("trial:"))
      .map(([k, v]) => [`⏱️ To ${k.slice(6)}`, formatTime(v)]),
  ];
  return (
    <div className="phone-list diary" data-testid="diary">
      <h3>Food diary</h3>
      {Object.values(FOODS).map((f) => (
        <div key={f.id} className="diary-row">
          <span>{f.name}</span>
          <span>{st[`ate:${f.id}`] ? `${st[`ate:${f.id}`]}×` : "not yet"}</span>
        </div>
      ))}
      <h3>Best</h3>
      {best.map(([k, v]) => (
        <div key={k} className="diary-row">
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
      <h3>Challenges</h3>
      {CHALLENGES.map((c) => (
        <div key={c.id} className="diary-row">
          <span>
            {c.icon} {c.title}
          </span>
          <span>{game.completedChallenges.includes(c.id) ? "✓" : "—"}</span>
        </div>
      ))}
    </div>
  );
}

/** The challenge in progress: what to do and the clock. */
export function ChallengeHud() {
  const run = useChallenge((s) => s.run);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!run) return;
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [run]);
  if (!run) return null;
  const clocked = run.clockFrom === 0 || run.done[run.clockFrom - 1];
  const left = run.limit !== undefined ? run.limit - run.t : undefined;
  return (
    <div className="challenge" data-testid="challenge">
      <strong>{run.title}</strong>
      <div data-testid="challenge-goal">{goalText(run)}</div>
      {clocked && (left !== undefined || run.par !== undefined) && (
        <div className={left !== undefined && left < 20 ? "late" : ""}>
          {formatTime(run.t)}
          {run.par !== undefined ? ` · par ${formatTime(run.par)}` : ""}
          {left !== undefined ? ` · ${formatTime(Math.max(0, left))} left` : ""}
        </div>
      )}
    </div>
  );
}
