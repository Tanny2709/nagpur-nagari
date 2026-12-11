import { useEffect, useState } from "react";
import { input } from "../input";
import { playerPose } from "../player/LocalPlayer";
import { BUDGETS, PEOPLE_COUNT, TRAFFIC_COUNT } from "../debug";
import { QUALITY } from "../quality";
import { useGame } from "../store";

/** Where the player is, what their body is doing, and whether a gamepad is in (4 times a second). */
function PlayerRow() {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  return (
    <tr>
      <td>player</td>
      <td colSpan={2}>
        <span data-testid="dbg-pos">{`${playerPose.x.toFixed(1)}, ${playerPose.z.toFixed(1)}`}</span> · <span data-testid="dbg-anim">{playerPose.anim}</span>
        {input.pad.connected ? " · pad" : ""}
      </td>
    </tr>
  );
}

/** F3 / ?debug: renderer numbers against the Medium budgets. */
export function DebugPanel() {
  const debug = useGame((s) => s.debug);
  const stats = useGame((s) => s.stats);
  const fps = useGame((s) => s.fps);
  const quality = useGame((s) => s.settings.quality);
  const city = useGame((s) => s.city);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "F3") {
        e.preventDefault();
        useGame.setState((s) => ({ debug: !s.debug }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!debug) return null;
  const row = (label: string, id: string, value: number | undefined, budget?: number) => (
    <tr className={budget !== undefined && (value ?? 0) > budget ? "over" : undefined}>
      <td>{label}</td>
      <td data-testid={id}>{value?.toLocaleString() ?? "–"}</td>
      <td>{budget?.toLocaleString() ?? ""}</td>
    </tr>
  );
  return (
    <div className="debug-panel" data-testid="debug-panel">
      <table>
        <tbody>
          {row("fps", "dbg-fps", fps)}
          {row("draw calls", "dbg-calls", stats?.calls, BUDGETS.drawCalls)}
          {row("triangles", "dbg-triangles", stats?.triangles, BUDGETS.triangles)}
          {row("geometries", "dbg-geometries", stats?.geometries, BUDGETS.geometries)}
          {row("textures", "dbg-textures", stats?.textures, BUDGETS.textures)}
          {row("tiles", "dbg-tiles", city?.loaded)}
          {row("vehicles", "dbg-vehicles", TRAFFIC_COUNT ?? QUALITY[quality].traffic)}
          {row("people", "dbg-people", PEOPLE_COUNT ?? QUALITY[quality].people)}
          <PlayerRow />
        </tbody>
      </table>
    </div>
  );
}
