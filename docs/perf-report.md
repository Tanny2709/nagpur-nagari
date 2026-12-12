# Performance report (M8, updated for Phase 2)

The plan's targets (v2-plan.md, R3 and R6): **30 fps on a mid-range Android phone at Medium**, and
**60 fps on a laptop**. CI can't measure frame time: it renders in software. It checks draw calls
and triangles instead (e2e/budget.spec.ts). Real frame times come from the benchmark below, run on
real devices.

> **Phase 2 note.** The city is now much larger (the Wardha Road corridor to the airport and the
> railway station: ~1,320 tiles, 121k buildings, 24 Metro stations, ~103 MB of tiles). Streaming
> still keeps only ~75 tiles loaded, so the per-frame render load is unchanged: the budget check
> passes at **262 draw calls / 382k triangles** at Medium (night, rain). On the laptop, production
> held 60/54/51 fps at Zero Mile on the extended area. Deeper building LOD for weaker phones on the
> big area is a documented follow-up; the Auto-quality governor steps a struggling device down.
> The three **real-device** rows below are still to be run on the Phase 2 build.

## How to run the benchmark

1. Serve a production build (`pnpm --filter @nagari/game build`, then `vite preview`), or open the
   deployed game. Phase 1 has to be built (`pnpm citygen --area phase1`, see README) for the full
   route. Without it, the benchmark runs on M1 and visits roads round Zero Mile instead.
2. Open `/?bench` on the device. Close other tabs and apps. Plug a phone in and let it cool first.
   - The game starts by itself on the preset that Auto picks for the device.
   - `?bench&quality=medium` forces a preset.
3. It visits five stops: Zero Mile, Futala Lake, Deekshabhoomi, Ambazari Lake and Maharaj Bagh.
   - At each stop it waits for the city to finish streaming in.
   - Then it measures 10 s of frames while the camera turns a full circle.
   - The weather is clear and the time 17:30, unless `weather=` or `time=` say otherwise.
   - A run takes two to three minutes.
4. The report shows per-stop and overall frame rates. **Copy report** puts a table row (with
   `DEVICE NAME` to replace) and the full JSON on the clipboard. Paste the row into the table
   below and the JSON under "Raw reports".

Columns:
- **avg fps:** frames ÷ time.
- **median fps:** from the median frame time.
- **1% low:** fps at the 99th-percentile frame time.
- **p95 ms:** 95th-percentile frame time.
- **>50 ms:** the share of frames that visibly hitch.
- **calls / tris:** the most draw calls and triangles in a frame.
- **load:** seconds from opening the page to the city round Zero Mile being ready.

## Results

| Device | GPU | Preset | avg fps | median fps | 1% low | p95 ms | >50 ms | calls | tris | load |
| ------ | --- | ------ | ------- | ---------- | ------ | ------ | ------ | ----- | ---- | ---- |
| MacBook Pro 13" 2020, i5-1038NG7, 16 GB, macOS 26.2, Chromium (Playwright 1.66) | Intel Iris Plus | medium (Auto's pick) | 54.5–58.4 | 58.5–58.8 | 36.5–45 | 20–25.7 | 0% | 267 | 406k | 2.0–2.6 s |
| same laptop | Intel Iris Plus | high | 50.6 | 56.5 | 31.2 | 28.5 | 0.1% | 303 | 548k | 2.9 s |
| same laptop (dev server) | Intel Iris Plus | low | 60.0 | 59.9 | 53.8 | 18.2 | 0% | 201 | 241k | 4.0 s |
| **TODO: mid-range Android phone** (e.g. a 2022–23 ₹15–20k phone with a Mali-G57/G68 or Adreno 6xx GPU) | | medium | | | | | | | | |
| **TODO: older or low-end Android phone** (Mali-G52 class, 3–4 GB) | | low (Auto's pick expected) | | | | | | | | |
| **TODO: an iPhone, or a third Android** | | medium | | | | | | | | |

### Notes on the laptop runs

- **Repeatability.** Runs were on a busy machine (load average about 5: the dev server, a preview
  server and the test browser all running). The same build at Medium gave 54.5 and 58.4 fps
  average in two runs. The ranges in the table are those two runs.
- **No hitches at Medium.** Neither run had a frame over 50 ms.
- **Frame-rate cap.** The display runs at 60 Hz, so 60 fps is the ceiling.
- **Laptop target.** It's met at Medium, which is what Auto picks for this GPU. High dips into
  the 30s at Zero Mile and Futala, at 303 draw calls. Auto doesn't pick High for an Intel Iris
  Plus, and its governor would step down from High if it were picked by hand and struggled.
- **Earlier dev-server runs** of the same code, on the same machine with less running, gave:
  - Medium: 60.1 avg, 51.5 1% low.
  - High: 57.9 avg, 33.3 1% low.
  - Low: 60.0 avg, 53.8 1% low.
  - M1 at Medium: 60.0 avg, 49.3 1% low.

## What Auto does

`src/autoQuality.ts`, Settings → Graphics → Auto (the default for new players).

**Picking a preset.** On first run, and whenever Auto is chosen again, it picks a preset from:
- the WebGL renderer string;
- `navigator.deviceMemory` and `hardwareConcurrency`;
- whether the main pointer is touch.

| Device | Preset |
| --- | --- |
| Weak GPUs: Mali-4xx/T/G31–G57, Adreno 2xx–5xx, PowerVR, SwiftShader, old Intel HD | Low |
| Phones with under 4 GB or under 6 cores | Low |
| Other phones | Medium |
| Desktop: NVIDIA, Radeon RX/Pro, Apple M-series, Iris Xe, Arc | High |
| Anything else | Medium |

TODO-VERIFY: the GPU lists are guesses until the three devices above have been run.

**Stepping down.** In play it watches the frame rate. After 8 s averaging under 24 fps, it steps
down one preset and says so. It then waits 15 s for the new preset to settle before judging it
again. It never steps up, so it can't flip back and forth. Seconds spent loading, paused on the
map or in a background tab don't count.

## Raw reports

Paste each device's JSON here.

<details><summary>Laptop, Medium, production build (second run)</summary>

```json
{"quality":"medium","area":"phase1","loadS":2.6,"overall":{"frames":2923,"avgFps":58.4,"medianFps":58.8,"low1Fps":45,"p95Ms":20,"p99Ms":22.2,"over33":0,"over50":0,"calls":267,"triangles":405714,"heapMB":353},
 "stops":[["Zero Mile",58.3,51,18.7,0,267,405714],["Futala Lake",60,54.9,17.8,0,171,341430],["Deekshabhoomi",56.8,46.3,20.1,0.2,205,396874],["Ambazari Lake",60,55.2,17.7,0,79,210019],["Maharaj Bagh",56.9,40.2,22,0,227,359103]]}
```

Stops are `[name, avg fps, 1% low, p95 ms, % > 50 ms, calls, triangles]`.

</details>
