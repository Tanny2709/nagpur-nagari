import { Game } from "../game/Game";
import { Hud } from "../ui/Hud";
import { TouchControls } from "../ui/TouchControls";

export default function Play() {
  return (
    <>
      <Game />
      <Hud />
      <TouchControls />
    </>
  );
}
