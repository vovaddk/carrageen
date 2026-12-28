import type { Op } from './ops';

export type Point = { x: number; y: number };

/**
 * How far a comb moves paint at signed distance `d` from its first tooth, as a share of the pull.
 * It is the sum of exp(-|d - n·s| / w) over every tooth n, which folds into two exponentials,
 * shifted and scaled to give 1 on a tooth and 0 half-way between two teeth.
 */
export function combProfile(d: number, spacing: number, width: number): number {
  const t = d - Math.floor(d / spacing) * spacing;
  const mid = 2 * Math.exp(-spacing / (2 * width));
  return (Math.exp(-t / width) + Math.exp((t - spacing) / width) - mid) / (1 + Math.exp(-spacing / width) - mid);
}

/** Move `p` by the operation (`sign` 1) or take the move back (`sign` -1). Drops are handled by the callers. */
function shear(p: Point, op: Exclude<Op, { kind: 'drop' }>, sign: 1 | -1): void {
  const dx = p.x - op.x;
  const dy = p.y - op.y;
  if (op.kind === 'swirl') {
    const a = sign * op.twist * Math.exp(-(dx * dx + dy * dy) / (op.radius * op.radius));
    const c = Math.cos(a);
    const s = Math.sin(a);
    p.x = op.x + c * dx - s * dy;
    p.y = op.y + s * dx + c * dy;
    return;
  }
  const ux = Math.cos(op.angle);
  const uy = Math.sin(op.angle);
  // Along the stroke, and across it.
  let along = dx * ux + dy * uy;
  let across = dy * ux - dx * uy;
  if (op.kind === 'line') {
    along += sign * op.pull * Math.exp(-Math.abs(across) / op.width);
  } else if (op.wave > 0) {
    // A swaying comb is a straight comb seen through a sideways wave: unbend, comb, bend back.
    const k = (2 * Math.PI) / op.wavelength;
    across -= op.wave * Math.sin(k * along);
    along += sign * op.pull * combProfile(across, op.spacing, op.width);
    across += op.wave * Math.sin(k * along);
  } else {
    along += sign * op.pull * combProfile(across, op.spacing, op.width);
  }
  p.x = op.x + along * ux - across * uy;
  p.y = op.y + along * uy + across * ux;
}

/** Where the paint at `p` goes when `op` is made. */
export function forward(p: Point, op: Op): Point {
  const q = { x: p.x, y: p.y };
  if (op.kind !== 'drop') {
    shear(q, op, 1);
    return q;
  }
  const dx = p.x - op.x;
  const dy = p.y - op.y;
  const r2 = dx * dx + dy * dy;
  if (r2 === 0) return { x: op.x + op.radius, y: op.y };
  const k = Math.sqrt(1 + (op.radius * op.radius) / r2);
  return { x: op.x + dx * k, y: op.y + dy * k };
}

/** Where the paint now at `p` was before `op`; null when the op itself put it there. */
export function backward(p: Point, op: Op): Point | null {
  const q = { x: p.x, y: p.y };
  if (op.kind !== 'drop') {
    shear(q, op, -1);
    return q;
  }
  const dx = p.x - op.x;
  const dy = p.y - op.y;
  const r2 = dx * dx + dy * dy;
  const k2 = 1 - (op.radius * op.radius) / r2;
  if (!(k2 > 0)) return null;
  const k = Math.sqrt(k2);
  return { x: op.x + dx * k, y: op.y + dy * k };
}

/** The ink at a point: undo the operations from the last to the first until a drop claims it. */
export function inkAt(x: number, y: number, ops: readonly Op[]): number {
  const p = { x, y };
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]!;
    if (op.kind !== 'drop') {
      shear(p, op, -1);
      continue;
    }
    const dx = p.x - op.x;
    const dy = p.y - op.y;
    const k2 = 1 - (op.radius * op.radius) / (dx * dx + dy * dy);
    if (!(k2 > 0)) return op.ink;
    const k = Math.sqrt(k2);
    p.x = op.x + dx * k;
    p.y = op.y + dy * k;
  }
  return 0;
}
