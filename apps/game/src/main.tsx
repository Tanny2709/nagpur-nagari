import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { QUALITY_OVERRIDE } from "./debug";
import { openSaveStore } from "./save";
import { useGame } from "./store";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Load the save in the background; the title screen shows Start until it knows better.
void openSaveStore().then(async (saves) => {
  const [game, settings] = await Promise.all([saves.loadGame(), saves.loadSettings()]);
  useGame.setState({ saves, game, settings: QUALITY_OVERRIDE ? { ...settings, quality: QUALITY_OVERRIDE } : settings });
});
