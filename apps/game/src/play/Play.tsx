import { Game } from "../game/Game";
import { DebugPanel } from "../ui/DebugPanel";
import { Hud } from "../ui/Hud";
import { TouchControls } from "../ui/TouchControls";
import { PauseMap } from "../ui/PauseMap";
import { Phone } from "../ui/Phone";
import { BenchReportView } from "../ui/BenchReport";
import { BENCH } from "../debug";
import { useEffect } from "react";
import { endActivity } from "../game/activities";
import { stopChallenge } from "../game/ChallengeView";

export default function Play() {
  // Back to the title: nothing left running.
  useEffect(
    () => () => {
      endActivity();
      stopChallenge();
    },
    [],
  );
  return (
    <>
      <Game />
      <Hud />
      <DebugPanel />
      <TouchControls />
      <PauseMap />
      <Phone />
      {BENCH && <BenchReportView />}
    </>
  );
}
