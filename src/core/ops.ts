/**
 * A pattern is a list of operations on an infinite sheet of size.
 *
 * Units: the printed square is 1 × 1 and centred on the origin, x to the right, y down.
 * Every number is snapped to the grid the share link uses, so a pattern that has
 * been drawn, shared and opened again is the same pattern, not a close copy.
 */

export type Drop = { readonly kind: 'drop'; readonly x: number; readonly y: number; readonly radius: number; readonly ink: number };
/** One stylus stroke. It runs the full length of the tray; paint on the line moves by `pull`. */
export type Line = { readonly kind: 'line'; readonly x: number; readonly y: number; readonly angle: number; readonly pull: number; readonly width: number };
/** Endless evenly spaced teeth. With `wave` above zero the comb sways from side to side as it is drawn. */
export type Comb = {
  readonly kind: 'comb'; readonly x: number; readonly y: number; readonly angle: number; readonly pull: number;
  readonly spacing: number; readonly width: number; readonly wave: number; readonly wavelength: number;
};
export type Swirl = { readonly kind: 'swirl'; readonly x: number; readonly y: number; readonly radius: number; readonly twist: number };
export type Op = Drop | Line | Comb | Swirl;

export type Recipe = { readonly shelf: number; readonly ops: readonly Op[] };

/** Every pixel walks the whole list, so the list is capped to keep phones responsive. */
export const MAX_OPS = 128;
/** Ink 0 is the clear jar: ox gall, which opens a hole down to the bare bath. */
export const INKS = 6;

/** A field is stored as a whole number of `step`s in `bits` bits. */
export type Field = { readonly bits: number; readonly step: number; readonly signed?: true; readonly min?: number };
const place: Field = { bits: 14, step: 1 / 2048, signed: true };
const angle: Field = { bits: 12, step: (2 * Math.PI) / 4096 };
const pull: Field = { bits: 12, step: 1 / 2048 };

export const FIELDS = {
  drop: { x: place, y: place, radius: { bits: 10, step: 1 / 2048, min: 4 }, ink: { bits: 3, step: 1 } },
  line: { x: place, y: place, angle, pull, width: { bits: 9, step: 1 / 2048, min: 8 } },
  comb: {
    x: place, y: place, angle, pull,
    spacing: { bits: 10, step: 1 / 2048, min: 24 }, width: { bits: 9, step: 1 / 4096, min: 8 },
    wave: { bits: 9, step: 1 / 2048 }, wavelength: { bits: 11, step: 1 / 1024, min: 64 },
  },
  swirl: { x: place, y: place, radius: { bits: 10, step: 1 / 1024, min: 16 }, twist: { bits: 11, step: 1 / 64, signed: true } },
} as const satisfies Record<Op['kind'], Record<string, Field>>;

export function toSteps(value: number, field: Field): number {
  const low = field.signed ? -(2 ** (field.bits - 1)) : (field.min ?? 0);
  const high = field.signed ? 2 ** (field.bits - 1) - 1 : 2 ** field.bits - 1;
  const steps = Math.round(value / field.step);
  return Number.isFinite(steps) ? Math.min(high, Math.max(low, steps)) + 0 : Math.max(0, low);
}

/** Round an operation to the nearest one the link can carry. Idempotent. */
export function snap<T extends Op>(op: T): T {
  const fields: Record<string, Field> = FIELDS[op.kind];
  const out: Record<string, number | string> = { kind: op.kind };
  for (const [name, field] of Object.entries(fields)) {
    let value = (op as unknown as Record<string, number>)[name] ?? 0;
    if (field === angle) value = ((value % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let steps = toSteps(value, field);
    if (field === angle && Math.round(value / field.step) === 4096) steps = 0;
    out[name] = steps * field.step;
  }
  if (op.kind === 'drop') out.ink = Math.min(INKS - 1, out.ink as number);
  // Teeth wider than half their spacing blend into one flat push; keep the comb a comb.
  if (op.kind === 'comb') out.width = Math.min(out.width as number, Math.floor(((out.spacing as number) / 2) * 4096) / 4096);
  return out as unknown as T;
}

/** Part-way through a stroke, used while an operation is being animated or dragged. */
export function partial(op: Op, amount: number): Op {
  switch (op.kind) {
    case 'drop': return { ...op, radius: op.radius * Math.sqrt(amount) };
    case 'swirl': return { ...op, twist: op.twist * amount };
    default: return { ...op, pull: op.pull * amount };
  }
}
