import { lazy, Suspense } from "react";
import { loadPlay } from "./play/load";
import { useGame } from "./store";
import { Loading } from "./ui/Loading";
import { TitleScreen } from "./ui/TitleScreen";

const Play = lazy(loadPlay);

export function App() {
  const phase = useGame((s) => s.phase);
  if (phase === "title") return <TitleScreen />;
  return (
    <Suspense fallback={<Loading />}>
      <Play />
    </Suspense>
  );
}
