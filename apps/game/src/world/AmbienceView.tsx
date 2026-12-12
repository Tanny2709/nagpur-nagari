// Feeds the ambient sound (ambience.ts) with what's round the camera, four times a second: how
// busy the street is, how near water and parks are (from the map), the time of day and the rain.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { type CityMap, loadCityMap } from "../map/cityMap";
import { AmbienceSound, ambienceLevels } from "./ambience";
import { nightUniform } from "./sky";
import { street } from "./streetState";
import { weather } from "./weather";

export function AmbienceView({ area }: { area: string }) {
  const sound = useMemo(() => new AmbienceSound(), []);
  const [map, setMap] = useState<CityMap>();
  const st = useRef({ next: 0, flash: 0 });
  useEffect(() => {
    let cancelled = false;
    loadCityMap(area).then((m) => !cancelled && setMap(m));
    return () => {
      cancelled = true;
    };
  }, [area]);

  useFrame(({ camera }, dt) => {
    // A flash: thunder follows, a second or few later.
    if (weather.flash > 0.9 && st.current.flash <= 0.9) sound.thunder(0.6 + Math.random() * 2.5);
    st.current.flash = weather.flash;
    if ((st.current.next -= dt) > 0) return;
    st.current.next = 0.25;
    const { x, z } = camera.position;
    sound.update(
      ambienceLevels({
        vehicles: street.busy.vehicles,
        people: street.busy.people,
        waterM: map ? map.distTo("water", x, z, 200) : 200,
        parkM: map ? map.distTo("park", x, z, 200) : 200,
        night: nightUniform.value,
        rain: weather.rain,
      }),
    );
  });
  return null;
}
