/**
 * A square net of points moved by Verlet steps and pulled back into shape by
 * distance constraints. Units: 1 is the side of the 90 cm scarf; y points down.
 */
export type ClothShape = { width: number; height: number; columns: number; rows: number; pegs: number; gather: number };

const GRAVITY = 3.4;
const DAMPING = 0.97;
export const STEP = 1 / 60;
const PASSES = 7;

type Link = [a: number, b: number, rest: number, give: number];
/** `a` and `b` are offsets into the position list, `rest2` is the square of the resting length. */
type Links = { a: Uint16Array; b: Uint16Array; rest2: Float32Array; give: Float32Array };

const pack = (links: Link[]): Links => ({
  a: Uint16Array.from(links, (l) => l[0] * 3),
  b: Uint16Array.from(links, (l) => l[1] * 3),
  rest2: Float32Array.from(links, (l) => l[2] * l[2]),
  give: Float32Array.from(links, (l) => l[3]),
});

/** One pass over the links. The square root is replaced by its first-order guess, as in Jakobsen's method. */
function relax(at: Float32Array, { a, b, rest2, give }: Links): void {
  for (let n = 0; n < a.length; n++) {
    const p = a[n]!;
    const q = b[n]!;
    const dx = at[q]! - at[p]!;
    const dy = at[q + 1]! - at[p + 1]!;
    const dz = at[q + 2]! - at[p + 2]!;
    const r2 = rest2[n]!;
    const s = (0.5 - r2 / (dx * dx + dy * dy + dz * dz + r2)) * give[n]!;
    at[p]! += dx * s;
    at[p + 1]! += dy * s;
    at[p + 2]! += dz * s;
    at[q]! -= dx * s;
    at[q + 1]! -= dy * s;
    at[q + 2]! -= dz * s;
  }
}

export class Cloth {
  readonly shape: ClothShape;
  readonly count: number;
  readonly at: Float32Array;
  readonly #before: Float32Array;
  /** Points on a peg, and where the pegs are. */
  readonly #pegs: Uint16Array;
  readonly #rail: Float32Array;
  /** Threads that hardly stretch, and the weaker links that resist shear and bending. */
  readonly #threads: Links;
  readonly #soft: Links;
  #held = -1;
  readonly #hand: [number, number, number] = [0, 0, 0];
  readonly #grip: [number, number, number] = [0, 0, 0];
  #clock = 0;
  #left = 0;
  /** Mean squared speed after the last step; close to zero when the cloth hangs still. */
  motion = 1;
  breeze = 0;

  constructor(shape: ClothShape) {
    this.shape = shape;
    const { width, height, columns, rows, pegs, gather } = shape;
    this.count = columns * rows;
    this.at = new Float32Array(this.count * 3);
    const dx = width / (columns - 1);
    const dy = height / (rows - 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const i = (r * columns + c) * 3;
        // Start gathered, with a ripple, so it falls into folds instead of buckling at random.
        this.at[i] = (c * dx - width / 2) * gather;
        this.at[i + 1] = r * dy;
        this.at[i + 2] = Math.sin((c / (columns - 1)) * Math.PI * (pegs - 1)) * 0.09 * Math.min(1, 0.4 + r / rows);
      }
    }
    const gap = (columns - 1) / (pegs - 1);
    this.#pegs = Uint16Array.from({ length: pegs }, (_, p) => Math.round(p * gap));
    this.#rail = Float32Array.from([...this.#pegs].flatMap((i) => [...this.at.subarray(i * 3, i * 3 + 3)]));
    this.#before = this.at.slice();

    const threads: Link[] = [];
    const soft: Link[] = [];
    const link = (list: Link[], c: number, r: number, c2: number, r2: number, give: number) => {
      if (c2 < 0 || c2 >= columns || r2 >= rows) return;
      list.push([r * columns + c, r2 * columns + c2, Math.hypot((c2 - c) * dx, (r2 - r) * dy), give]);
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        link(threads, c, r, c + 1, r, 1);
        link(threads, c, r, c, r + 1, 1);
        // Silk twill gives on the bias and barely resists a bend.
        link(soft, c, r, c + 1, r + 1, 0.4);
        link(soft, c, r, c - 1, r + 1, 0.4);
        link(soft, c, r, c + 2, r, 0.18);
        link(soft, c, r, c, r + 2, 0.18);
      }
    }
    this.#threads = pack(threads);
    this.#soft = pack(soft);
  }

  get held(): number {
    return this.#held;
  }

  grab(point: number): void {
    if (this.#pegs.includes(point)) return;
    this.#held = point;
    for (let n = 0; n < 3; n++) this.#hand[n] = this.#grip[n] = this.at[point * 3 + n]!;
  }

  moveHand(x: number, y: number, z: number): void {
    // The pegs hold: the hand can pull the cloth tight but not through the wall or off the rail.
    const reach = Math.hypot(this.shape.width, this.shape.height) * 0.95;
    const k = Math.min(1, reach / Math.max(1e-6, Math.hypot(x, y, z)));
    this.#hand[0] = x * k;
    this.#hand[1] = y * k;
    this.#hand[2] = z * k;
  }

  release(): void {
    this.#held = -1;
  }

  /** A push of air across the lower part, for people who do not drag. */
  shake(strength = 1): void {
    const { columns, rows } = this.shape;
    for (let i = columns; i < this.count; i++) {
      const row = Math.floor(i / columns) / rows;
      const column = (i % columns) / columns;
      this.#before[i * 3]! -= 0.006 * strength * row * Math.sin(column * 5 + 1);
      this.#before[i * 3 + 2]! -= 0.016 * strength * row * Math.sin(column * 7 + row * 4);
    }
    this.motion = 1;
  }

  /** Advance by real time; a long pause is skipped, not caught up with. */
  advance(seconds: number): void {
    this.#left = Math.min(this.#left + seconds, STEP * 3);
    while (this.#left >= STEP) {
      this.#left -= STEP;
      this.step();
    }
  }

  step(): void {
    const { at } = this;
    const before = this.#before;
    const held = this.#held;
    this.#clock += STEP;
    const t = this.#clock;
    const g = GRAVITY * STEP * STEP;
    let motion = 0;
    // The held point follows the hand instead of jumping to it.
    for (let n = 0; n < 3; n++) this.#grip[n]! += (this.#hand[n]! - this.#grip[n]!) * 0.35;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      const x = at[k]!;
      const y = at[k + 1]!;
      const z = at[k + 2]!;
      const vx = (x - before[k]!) * DAMPING;
      const vy = (y - before[k + 1]!) * DAMPING;
      const vz = (z - before[k + 2]!) * DAMPING;
      const gust = this.breeze * (Math.sin(t * 1.3 + x * 3.1) + Math.sin(t * 2.1 + y * 4.3 + x * 1.7) ) * g * 0.3;
      before[k] = x;
      before[k + 1] = y;
      before[k + 2] = z;
      at[k] = x + vx + gust * 0.1;
      at[k + 1] = y + vy + g;
      at[k + 2] = z + vz + gust;
      motion += vx * vx + vy * vy + vz * vz;
    }
    this.motion = motion / this.count / (STEP * STEP);
    for (let pass = 0; pass < PASSES; pass++) {
      relax(at, this.#threads);
      if (pass % 4 === 0) relax(at, this.#soft);
      this.#hold(held);
    }
    // The wall behind the cloth.
    for (let k = 2; k < at.length; k += 3) if (at[k]! < -0.12) at[k] = -0.12;
  }

  /** Put the pegged and the held points back where they belong. */
  #hold(held: number): void {
    const { at } = this;
    for (let p = 0; p < this.#pegs.length; p++) {
      const k = this.#pegs[p]! * 3;
      at[k] = this.#rail[p * 3]!;
      at[k + 1] = this.#rail[p * 3 + 1]!;
      at[k + 2] = this.#rail[p * 3 + 2]!;
    }
    if (held < 0) return;
    const k = held * 3;
    at[k] = this.#grip[0];
    at[k + 1] = this.#grip[1];
    at[k + 2] = this.#grip[2];
  }

  /** Average stretch of the threads, 0 when none is longer or shorter than it should be. */
  strain(): number {
    let total = 0;
    let threads = 0;
    for (let n = 0; n < this.#threads.a.length; n++) {
      const p = this.#threads.a[n]!;
      const q = this.#threads.b[n]!;
      const d = Math.hypot(this.at[q]! - this.at[p]!, this.at[q + 1]! - this.at[p + 1]!, this.at[q + 2]! - this.at[p + 2]!);
      total += Math.abs(d / Math.sqrt(this.#threads.rest2[n]!) - 1);
      threads++;
    }
    return total / threads;
  }

  /** Smooth normals from the neighbours of every point. */
  normals(out: Float32Array): void {
    const { columns, rows } = this.shape;
    const { at } = this;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const l = (r * columns + Math.max(0, c - 1)) * 3;
        const R = (r * columns + Math.min(columns - 1, c + 1)) * 3;
        const u = (Math.max(0, r - 1) * columns + c) * 3;
        const d = (Math.min(rows - 1, r + 1) * columns + c) * 3;
        const ax = at[R]! - at[l]!;
        const ay = at[R + 1]! - at[l + 1]!;
        const az = at[R + 2]! - at[l + 2]!;
        const bx = at[d]! - at[u]!;
        const by = at[d + 1]! - at[u + 1]!;
        const bz = at[d + 2]! - at[u + 2]!;
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const n = Math.hypot(nx, ny, nz) || 1;
        const i = (r * columns + c) * 3;
        out[i] = nx / n;
        out[i + 1] = ny / n;
        out[i + 2] = nz / n;
      }
    }
  }
}

export const CLOTHS = {
  scarf: { width: 1, height: 1, columns: 31, rows: 31, pegs: 5, gather: 0.8 },
  pocket: { width: 0.6, height: 0.6, columns: 22, rows: 22, pegs: 4, gather: 0.84 },
  long: { width: 1.9, height: 0.475, columns: 57, rows: 15, pegs: 8, gather: 0.84 },
} as const satisfies Record<string, ClothShape>;
