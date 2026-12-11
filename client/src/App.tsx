import { Game } from "./game/Game";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";
import { TouchControls } from "./ui/TouchControls";
import { useGame } from "./store";

export function App() {
  const phase = useGame((s) => s.phase);
  if (phase !== "playing") return <Lobby />;
  return (
    <>
      <Game />
      <Hud />
      <TouchControls />
    </>
  );
}
