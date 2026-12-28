import type { Rgb } from '../core/colour';
import type { Op } from '../core/ops';
import { JITTER, Marbler, type View } from './marbler';
import { drawInSoftware } from './press';

/** Draws the bath into its canvas. Two versions: the graphics card, or plain TypeScript. */
export interface TrayPainter {
  readonly kind: 'webgl' | 'software';
  resize(width: number, height: number): void;
  setView(view: View): void;
  setInks(inks: readonly Rgb[]): void;
  /** Exact picture of a list of operations. */
  show(ops: readonly Op[]): void;
  /** Quick picture: `live` on top of the saved picture of `ops`. */
  preview(ops: readonly Op[], live: Op): void;
  /** Spend a little time on a better picture; false when there is nothing left to improve. */
  refine(): boolean;
  readonly lost: boolean;
}

const SAMPLES = JITTER.length;

export class GlTray implements TrayPainter {
  readonly kind = 'webgl';
  readonly #gl: WebGL2RenderingContext;
  #marbler!: Marbler;
  #frame: { texture: WebGLTexture; target: WebGLFramebuffer } | null = null;
  #width = 0;
  #height = 0;
  #view: View = { x: -0.5, y: -0.5, pixel: 0.001 };
  #inks: readonly Rgb[] = [];
  #ops: readonly Op[] = [];
  /** How many passes the saved frame already averages; 0 means it is out of date. */
  #passes = 0;
  #loaded: readonly Op[] | null = null;

  constructor(gl: WebGL2RenderingContext, onRestore: () => void) {
    this.#gl = gl;
    this.#marbler = new Marbler(gl);
    const canvas = gl.canvas as HTMLCanvasElement;
    // Without preventDefault the browser never gives the context back.
    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.#marbler = new Marbler(gl);
      this.#frame = null;
      this.#loaded = null;
      this.#marbler.setInks(this.#inks);
      this.resize(this.#width, this.#height);
      onRestore();
    });
  }

  get lost(): boolean {
    return this.#gl.isContextLost();
  }

  resize(width: number, height: number): void {
    const gl = this.#gl;
    this.#width = width;
    this.#height = height;
    this.#passes = 0;
    if (this.#frame) {
      gl.deleteTexture(this.#frame.texture);
      gl.deleteFramebuffer(this.#frame.target);
    }
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    this.#frame = { texture, target };
  }

  setView(view: View): void {
    this.#view = view;
    this.#passes = 0;
  }

  setInks(inks: readonly Rgb[]): void {
    this.#inks = inks;
    this.#passes = 0;
    this.#marbler.setInks(inks);
  }

  show(ops: readonly Op[]): void {
    if (this.#ops !== ops) this.#passes = 0;
    this.#ops = ops;
    if (this.#passes === 0) this.#pass();
    this.#present();
  }

  preview(ops: readonly Op[], live: Op): void {
    if (this.#ops !== ops || this.#passes === 0) {
      this.#ops = ops;
      this.#passes = 0;
      this.#pass();
    }
    const gl = this.#gl;
    this.#load([...ops, live]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const frame = { texture: this.#frame!.texture, view: this.#view, width: this.#width, height: this.#height };
    this.#marbler.draw(this.#view, this.#width, this.#height, { flip: true, frame });
  }

  refine(): boolean {
    if (this.#passes >= SAMPLES || this.lost) return false;
    this.#pass();
    this.#present();
    return this.#passes < SAMPLES;
  }

  #load(ops: readonly Op[]): void {
    if (this.#loaded === ops) return;
    this.#marbler.setOps(ops);
    this.#loaded = ops;
  }

  #pass(): void {
    this.#load(this.#ops);
    this.#gl.bindFramebuffer(this.#gl.FRAMEBUFFER, this.#frame!.target);
    this.#marbler.refine(this.#view, this.#width, this.#height, this.#passes, true);
    this.#passes++;
  }

  #present(): void {
    const gl = this.#gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.#frame!.target);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, this.#width, this.#height, 0, 0, this.#width, this.#height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
}

/** For browsers without WebGL2: the same pattern on a smaller canvas, a few rows at a time. */
export class SoftwareTray implements TrayPainter {
  readonly kind = 'software';
  readonly lost = false;
  readonly #ctx: CanvasRenderingContext2D;
  #view: View = { x: -0.5, y: -0.5, pixel: 0.001 };
  #inks: readonly Rgb[] = [];
  #ops: readonly Op[] = [];
  #image!: ImageData;
  #row = 0;
  readonly #small = document.createElement('canvas');

  constructor(ctx: CanvasRenderingContext2D) {
    this.#ctx = ctx;
  }
  resize(width: number, height: number): void {
    this.#image = this.#ctx.createImageData(width, height);
    this.#row = 0;
  }
  setView(view: View): void {
    this.#view = view;
    this.#row = 0;
  }
  setInks(inks: readonly Rgb[]): void {
    this.#inks = inks;
    this.#row = 0;
  }
  show(ops: readonly Op[]): void {
    this.#ops = ops;
    this.#row = 0;
    this.#rough(ops);
  }
  preview(ops: readonly Op[], live: Op): void {
    this.show([...ops, live]);
  }
  refine(): boolean {
    const { width, height, data } = this.#image;
    if (this.#row >= height) return false;
    const until = performance.now() + 10;
    const first = this.#row;
    while (this.#row < height && performance.now() < until) {
      drawInSoftware(data, this.#ops, this.#inks, this.#view, width, this.#row, this.#row + 1);
      this.#row++;
    }
    this.#ctx.putImageData(this.#image, 0, 0, 0, first, width, this.#row - first);
    return this.#row < height;
  }
  /** A quarter of the width and height: quick enough to follow a finger. */
  #rough(ops: readonly Op[]): void {
    const { width, height } = this.#image;
    const w = Math.ceil(width / 4);
    const h = Math.ceil(height / 4);
    this.#small.width = w;
    this.#small.height = h;
    const small = this.#small.getContext('2d')!;
    const image = small.createImageData(w, h);
    drawInSoftware(image.data, ops, this.#inks, { ...this.#view, pixel: this.#view.pixel * 4 }, w, 0, h);
    small.putImageData(image, 0, 0);
    this.#ctx.drawImage(this.#small, 0, 0, w * 4, h * 4);
  }
}

export function openTray(canvas: HTMLCanvasElement, onRestore: () => void, software: boolean): TrayPainter {
  if (!software) {
    try {
      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
      if (gl) return new GlTray(gl, onRestore);
    } catch (error) {
      console.warn('WebGL2 is there but does not work; drawing without it.', error);
      // A canvas that has given out one kind of context never gives out another.
      const fresh = canvas.cloneNode() as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
  }
  return new SoftwareTray(canvas.getContext('2d')!);
}
