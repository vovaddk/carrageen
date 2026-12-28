import { rgb, type Rgb } from '../core/colour';
import { inkAt } from '../core/marble';
import type { Op, Recipe } from '../core/ops';
import { SHELVES } from '../core/shelves';
import { JITTER, Marbler, type View } from './marbler';

const TILE = 1024;

export const inksOf = (shelf: number): Rgb[] => (SHELVES[shelf] ?? SHELVES[0]!).jars.map((j) => rgb(j.hex));

/** Fill RGBA pixels, top row first, with the TypeScript version of the shader. */
export function drawInSoftware(out: Uint8ClampedArray, ops: readonly Op[], inks: readonly Rgb[], view: View, width: number, from: number, to: number, samples = 1): void {
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let s = 0; s < samples; s++) {
        const [jx, jy] = JITTER[s]!;
        const ink = inks[inkAt(view.x + (x + 0.5 + jx) * view.pixel, view.y + (y + 0.5 + jy) * view.pixel, ops)]!;
        r += ink[0];
        g += ink[1];
        b += ink[2];
      }
      const at = (y * width + x) * 4;
      out[at] = r / samples;
      out[at + 1] = g / samples;
      out[at + 2] = b / samples;
      out[at + 3] = 255;
    }
  }
}

/**
 * The studio's press: draws any part of any recipe at any size, off screen.
 * Thumbnails, the drying line, the magnifier and the print file all come from here.
 */
export class Press {
  #gl: WebGL2RenderingContext | null = null;
  #marbler: Marbler | null = null;
  #frame: WebGLFramebuffer | null = null;
  #software: boolean;

  constructor(software = false) {
    this.#software = software;
  }

  #ready(): Marbler | null {
    if (this.#software) return null;
    if (this.#marbler && !this.#gl!.isContextLost()) return this.#marbler;
    // A lost context is not worth waiting for here: the next picture starts a new one.
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
    if (!gl) {
      this.#software = true;
      return null;
    }
    try {
      this.#marbler = new Marbler(gl);
    } catch {
      this.#software = true;
      return null;
    }
    this.#gl = gl;
    const target = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, target);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, TILE, TILE);
    this.#frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, target);
    return this.#marbler;
  }

  /** RGBA pixels, top row first, put together from tiles. */
  pixels(recipe: Recipe, view: View, width: number, height: number, samples = 4): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(width * height * 4);
    const marbler = this.#ready();
    if (!marbler) {
      drawInSoftware(out, recipe.ops, inksOf(recipe.shelf), view, width, 0, height, Math.min(2, samples));
      return out;
    }
    const gl = this.#gl!;
    marbler.setOps(recipe.ops);
    marbler.setInks(inksOf(recipe.shelf));
    for (let y = 0; y < height; y += TILE) {
      for (let x = 0; x < width; x += TILE) {
        const w = Math.min(TILE, width - x);
        const h = Math.min(TILE, height - y);
        marbler.drawSmooth({ x: view.x + x * view.pixel, y: view.y + y * view.pixel, pixel: view.pixel }, w, h, samples);
        gl.pixelStorei(gl.PACK_ROW_LENGTH, width);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer), (y * width + x) * 4);
      }
    }
    if (gl.isContextLost()) throw new Error('The graphics card dropped the picture.');
    return out;
  }

  /** Paint a canvas with the part of the pattern centred on (cx, cy) that is `across` wide. */
  paint(canvas: HTMLCanvasElement, recipe: Recipe, across: number, cx = 0, cy = 0, samples = 4): void {
    const { width, height } = canvas;
    if (!width || !height) return;
    const pixel = across / width;
    const data = this.pixels(recipe, { x: cx - across / 2, y: cy - (height * pixel) / 2, pixel }, width, height, samples);
    canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0);
  }
}
