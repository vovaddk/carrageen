/** Draws the same recipes with the shader and with `inkAt`, and reports how many pixels differ. */
import { rgb } from '../../src/core/colour';
import { snap, type Op } from '../../src/core/ops';
import { random } from '../../src/core/random';
import { allOps, chance, OPENING, TRADITIONS } from '../../src/core/recipes';
import { Marbler } from '../../src/gl/marbler';
import { drawInSoftware, Press } from '../../src/gl/press';

// Flat, far-apart colours, so a wrong ink can never pass for a rounding error.
const INKS = ['#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff'].map(rgb);
const SIDE = 256;
const VIEW = { x: -0.5, y: -0.5, pixel: 1 / SIDE };

function strokes(seed: number): Op[] {
  const next = random(seed);
  const at = () => ({ x: next() - 0.5, y: next() - 0.5 });
  const ops: Op[] = Array.from({ length: 24 }, (_, i) => ({ kind: 'drop', ...at(), radius: 0.06 + next() * 0.16, ink: i % 6 }));
  ops.push({ kind: 'line', ...at(), angle: next() * 6, pull: 0.4, width: 0.05 });
  ops.push({ kind: 'comb', ...at(), angle: next() * 6, pull: 0.3, spacing: 0.11, width: 0.03, wave: 0.03, wavelength: 0.3 });
  ops.push({ kind: 'swirl', ...at(), radius: 0.2, twist: 4 - next() * 8 });
  ops.push({ kind: 'comb', ...at(), angle: next() * 6, pull: 0.2, spacing: 0.14, width: 0.05, wave: 0, wavelength: 1 });
  return ops.map((op) => snap(op));
}

function share(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let same = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) < 6) same++;
  return same / (a.length / 4);
}

function run() {
  const gl = document.createElement('canvas').getContext('webgl2')!;
  const target = gl.createTexture();
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  const marbler = new Marbler(gl);
  marbler.setInks(INKS);
  const shader = (ops: readonly Op[], samples: number) => {
    const out = new Uint8Array(SIDE * SIDE * 4);
    marbler.setOps(ops);
    marbler.drawSmooth(VIEW, SIDE, SIDE, samples);
    gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  };
  const plain = (ops: readonly Op[]) => {
    const out = new Uint8ClampedArray(SIDE * SIDE * 4);
    drawInSoftware(out, ops, INKS, VIEW, SIDE, 0, SIDE);
    return out;
  };
  const cases: Record<string, readonly Op[]> = { empty: [], opening: OPENING };
  for (const t of TRADITIONS) cases[t.id] = allOps(t);
  for (let i = 0; i < 5; i++) {
    cases[`strokes ${i}`] = strokes(i);
    cases[`chance ${i}`] = chance(i);
  }
  const parity = Object.fromEntries(Object.entries(cases).map(([name, ops]) => [name, share(shader(ops, 1), plain(ops))]));

  // One picture against the same picture put together from tiles cut in awkward places.
  const press = new Press();
  const recipe = { shelf: 0, ops: OPENING };
  const whole = press.pixels(recipe, { x: -0.5, y: -0.5, pixel: 1 / 300 }, 300, 300, 1);
  const top = press.pixels(recipe, { x: -0.5, y: -0.5, pixel: 1 / 300 }, 300, 113, 1);
  const rest = press.pixels(recipe, { x: -0.5, y: -0.5 + 113 / 300, pixel: 1 / 300 }, 300, 187, 1);
  const tiles = share(whole, new Uint8ClampedArray([...top, ...rest]));
  return { parity, tiles, error: gl.getError() };
}

declare global {
  interface Window { parity: ReturnType<typeof run> }
}
window.parity = run();
