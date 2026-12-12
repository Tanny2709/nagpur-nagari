import { Game } from "../game/Game";
import { DebugPanel } from "../ui/DebugPanel";
import { Hud } from "../ui/Hud";
import { TouchControls } from "../ui/TouchControls";
import { PauseMap } from "../ui/PauseMap";
import { Phone } from "../ui/Phone";

export default function Play() {
  return (
    <>
      <Game />
      <Hud />
      <DebugPanel />
      <TouchControls />
      <PauseMap />
      <Phone />
    </>
  );
}
