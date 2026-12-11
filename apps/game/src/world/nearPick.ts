// Picks a random item (a lane, a footpath) from those near a point, weighted so each nearby
// item is about equally likely. Spawning traffic and walkers round the player used to pick from
// the whole city and throw away the ones too far off, which over a 35 km² area almost all are.

export class NearPicker {
  private cells = new Map<string, number[]>();
  private cache = { x: Number.NaN, z: Number.NaN, r: 0, lists: [] as number[][], cum: [] as number[] };

  constructor(
    points: readonly (readonly [number, number])[],
    private cell = 100,
  ) {
    points.forEach(([x, z], i) => {
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
  }

  /** A random item whose point is in a cell reaching within r of (x, z), or undefined if none. */
  pick(x: number, z: number, r: number, rand: () => number): number | undefined {
    const c = this.cache;
    // The cells round a point change little as it moves: work them out again every 20 m.
    if (!(Math.hypot(x - c.x, z - c.z) < 20) || c.r !== r) {
      c.lists = [];
      c.cum = [];
      let total = 0;
      const s = this.cell;
      for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++)
        for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) {
          const list = this.cells.get(`${i},${j}`);
          if (!list) continue;
          const dx = Math.max(i * s - x, 0, x - (i + 1) * s),
            dz = Math.max(j * s - z, 0, z - (j + 1) * s);
          if (Math.hypot(dx, dz) > r) continue;
          total += list.length;
          c.lists.push(list);
          c.cum.push(total);
        }
      [c.x, c.z, c.r] = [x, z, r];
    }
    const total = c.cum.at(-1);
    if (!total) return undefined;
    const t = rand() * total;
    let lo = 0;
    while (c.cum[lo] <= t) lo++;
    const list = c.lists[lo];
    return list[Math.floor(rand() * list.length)];
  }
}
