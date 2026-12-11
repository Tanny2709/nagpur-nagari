import { Game } from "../game/Game";
import { DebugPanel } from "../ui/DebugPanel";
import { Hud } from "../ui/Hud";
import { TouchControls } from "../ui/TouchControls";

export default function Play() {
  return (
    <>
      <Game />
      <Hud />
      <DebugPanel />
      <TouchControls />
    </>
  );
}
