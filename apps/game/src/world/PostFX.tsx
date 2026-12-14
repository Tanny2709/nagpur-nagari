// Post-processing stack (plan R1 §"Post-processing"):
//   • Bloom — makes lit signs, lamps and windows glow at night.
//   • Vignette — subtle edge darkening for depth.
// Low quality: no post-processing at all.
// SMAA is not added here; the Canvas antialias setting handles that on High.

import { EffectComposer, Bloom, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import type { Quality } from "../save";

export function PostFX({ quality }: { quality: Quality }) {
  if (quality === "low") return null;
  return (
    <EffectComposer
      // 4× MSAA on Medium/High while the Canvas antialias is off for those presets too.
      multisampling={quality === "high" ? 4 : 2}
      // Don't re-render every frame when the map is open (parent Canvas already freezes).
      enabled
    >
      <Bloom
        // Threshold keeps everyday lit surfaces from blooming; only very bright emissives
        // (signs at night, lamps, lightning) trigger it.
        luminanceThreshold={0.88}
        luminanceSmoothing={0.025}
        intensity={quality === "high" ? 0.6 : 0.4}
        blendFunction={BlendFunction.ADD}
        mipmapBlur
        radius={0.6}
      />
      <Vignette darkness={0.28} offset={0.52} />
    </EffectComposer>
  );
}
