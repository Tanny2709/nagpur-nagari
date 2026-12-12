// Radio on and off: it comes on (the last station) when you get into a vehicle and goes off when
// you get out, unless you're listening on the phone. R (or the D-pad right) changes station, the
// last press switching it off. The station and song show for a few seconds when they change.

import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { onUiAction } from "../input";
import { useGame } from "../store";
import { Radio, STATIONS } from "../world/radio";

export const useRadio = create<{
  /** The station tuned, or null for off. */
  station: number | null;
  /** The last station tuned: what comes on in a vehicle. */
  last: number;
  /** Switched off in a vehicle: stay off till switched on again. */
  userOff: boolean;
  /** Listening on foot, on the phone. */
  phone: boolean;
  song?: string;
}>(() => ({ station: null, last: 0, userOff: false, phone: false }));

export function tune(station: number | null, phone?: boolean) {
  const s = useRadio.getState();
  useRadio.setState({ station, last: station ?? s.last, userOff: station === null, phone: station === null ? false : (phone ?? s.phone) });
}

/** R: the next station, and after the last, off. */
export function nextStation() {
  const { station } = useRadio.getState();
  const driving = useGame.getState().mode === "drive";
  tune(station === null ? 0 : station + 1 < STATIONS.length ? station + 1 : null, !driving || undefined);
}

export function RadioControl() {
  const radio = useMemo(() => new Radio(), []);
  const { station, song, phone } = useRadio();
  const driving = useGame((s) => s.mode === "drive");
  const [shown, setShown] = useState<string>();
  const [retry, setRetry] = useState(0);

  useEffect(() => onUiAction((a) => a === "radio" && nextStation()), []);
  // Into a vehicle: the radio comes on, unless it was switched off.
  useEffect(() => {
    const s = useRadio.getState();
    if (driving && s.station === null && !s.userOff) useRadio.setState({ station: s.last });
  }, [driving]);

  const on = station !== null && (driving || phone);
  useEffect(() => {
    radio.onSong = (title) => useRadio.setState({ song: title });
    if (on) {
      // Audio may not be running yet (before the first click): try again shortly.
      if (!radio.play(STATIONS[station!])) {
        const id = setTimeout(() => setRetry((n) => n + 1), 500);
        return () => clearTimeout(id);
      }
    } else radio.stop();
  }, [on, station, radio, retry]);
  useEffect(() => () => radio.stop(0.05), [radio]);

  // "Nagari FM 99.7 · Monsoon Sunset" for a few seconds after a change.
  useEffect(() => {
    if (!on) return setShown(station === null && useRadio.getState().userOff ? "Radio off" : undefined);
    const st = STATIONS[station!];
    setShown(`${st.name} ${st.freq}${song ? ` · ${song}` : ""}`);
  }, [on, station, song]);
  useEffect(() => {
    if (!shown) return;
    const id = setTimeout(() => setShown(undefined), 3500);
    return () => clearTimeout(id);
  }, [shown]);

  return shown ? (
    <div className="radio-toast" data-testid="radio">
      📻 {shown}
    </div>
  ) : null;
}
