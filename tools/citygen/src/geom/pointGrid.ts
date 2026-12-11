// Points in a grid of square cells, for "is anything within r of p?" without looking at every
// point: placing props over a whole city otherwise checks each against all placed before it.

import type { XY } from "../geo.ts";

export class PointGrid {
  private cells = new Map<string, number[]>();
  readonly pts: XY[] = [];
  constructor(private cell = 16) {}

  static of(points: XY[], cell = 16) {
    const g = new PointGrid(cell);
    for (const p of points) g.push(p);
    return g;
  }

  get length() {
    return this.pts.length;
  }

  get(i: number) {
    return this.pts[i];
  }

  /** Adds a point and returns its index. */
  push(p: XY) {
    const key = `${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)}`;
    const list = this.cells.get(key);
    if (list) list.push(this.pts.length);
    else this.cells.set(key, [this.pts.length]);
    this.pts.push(p);
    return this.pts.length - 1;
  }

  /** Indices of the points closer than r to p. */
  around(p: XY, r: number) {
    const out: number[] = [];
    const [i0, i1] = [Math.floor((p[0] - r) / this.cell), Math.floor((p[0] + r) / this.cell)];
    const [j0, j1] = [Math.floor((p[1] - r) / this.cell), Math.floor((p[1] + r) / this.cell)];
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const k of this.cells.get(`${i},${j}`) ?? []) {
          const q = this.pts[k];
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) < r) out.push(k);
        }
    return out;
  }

  /** Whether any point is closer than r to p. */
  near(p: XY, r: number) {
    const [i0, i1] = [Math.floor((p[0] - r) / this.cell), Math.floor((p[0] + r) / this.cell)];
    const [j0, j1] = [Math.floor((p[1] - r) / this.cell), Math.floor((p[1] + r) / this.cell)];
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const k of this.cells.get(`${i},${j}`) ?? []) {
          const q = this.pts[k];
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) < r) return true;
        }
    return false;
  }
}
