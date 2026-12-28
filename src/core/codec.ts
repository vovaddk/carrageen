import { SHELVES } from './shelves';
import { FIELDS, INKS, MAX_OPS, snap, toSteps, type Field, type Op, type Recipe } from './ops';

const VERSION = 1;
const KINDS = ['drop', 'line', 'comb', 'swirl'] as const;
/** Longest text a full recipe can need, with room to spare. Anything longer is refused unread. */
const MAX_TEXT = 2400;

export type Decoded = { ok: true; recipe: Recipe } | { ok: false; reason: 'version' | 'damaged' };

class BitWriter {
  readonly bytes: number[] = [];
  #used = 0;
  write(value: number, bits: number): void {
    for (let i = bits - 1; i >= 0; i--) {
      if (this.#used % 8 === 0) this.bytes.push(0);
      this.bytes[this.bytes.length - 1]! |= ((value >> i) & 1) << (7 - (this.#used % 8));
      this.#used++;
    }
  }
}

class BitReader {
  readonly #bytes: Uint8Array;
  #at = 0;
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  read(bits: number): number {
    if (this.#at + bits > this.#bytes.length * 8) throw new RangeError('recipe ends early');
    let value = 0;
    for (let i = 0; i < bits; i++, this.#at++) value = (value << 1) | ((this.#bytes[this.#at >> 3]! >> (7 - (this.#at & 7))) & 1);
    return value;
  }
}

/** Fletcher-16: catches a mistyped, shortened or swapped character. */
function checksum(bytes: ArrayLike<number>): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 255;
    b = (b + a) % 255;
  }
  return (b << 8) | a;
}

export function encode(recipe: Recipe): string {
  const out = new BitWriter();
  out.write(VERSION, 4);
  out.write(recipe.shelf, 4);
  out.write(Math.min(MAX_OPS, recipe.ops.length), 8);
  for (const op of recipe.ops.slice(0, MAX_OPS)) {
    out.write(KINDS.indexOf(op.kind), 2);
    for (const [name, field] of Object.entries(FIELDS[op.kind] as Record<string, Field>)) {
      const steps = toSteps((op as unknown as Record<string, number>)[name]!, field);
      out.write(field.signed ? steps + 2 ** (field.bits - 1) : steps, field.bits);
    }
  }
  const sum = checksum(out.bytes);
  const bytes = [...out.bytes, sum >> 8, sum & 255];
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decode(text: string): Decoded {
  const damaged = { ok: false, reason: 'damaged' } as const;
  if (text.length > MAX_TEXT || !/^[\w-]+$/.test(text)) return damaged;
  try {
    const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    if (bytes.length < 4) return damaged;
    const body = bytes.subarray(0, -2);
    if (checksum(body) !== ((bytes.at(-2)! << 8) | bytes.at(-1)!)) return damaged;
    const input = new BitReader(body);
    if (input.read(4) !== VERSION) return { ok: false, reason: 'version' };
    const shelf = input.read(4);
    if (shelf >= SHELVES.length) return { ok: false, reason: 'version' };
    const count = input.read(8);
    if (count > MAX_OPS) return damaged;
    const ops: Op[] = [];
    for (let i = 0; i < count; i++) {
      const kind = KINDS[input.read(2)]!;
      const op: Record<string, number | string> = { kind };
      for (const [name, field] of Object.entries(FIELDS[kind] as Record<string, Field>)) {
        const stored = input.read(field.bits);
        op[name] = (field.signed ? stored - 2 ** (field.bits - 1) : stored) * field.step;
      }
      if (kind === 'drop' && (op.ink as number) >= INKS) return damaged;
      // Snapping pulls hand-made links back inside the safe range of every field.
      ops.push(snap(op as unknown as Op));
    }
    return { ok: true, recipe: { shelf, ops } };
  } catch {
    return damaged;
  }
}
