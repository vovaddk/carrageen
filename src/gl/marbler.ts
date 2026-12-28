import type { Rgb } from '../core/colour';
import { INKS, MAX_OPS, type Op } from '../core/ops';
import { buildProgram, COVER, type Program } from './program';

/** Three texels per operation: kind x y main | direction or colour | the rest. */
const TEXELS = 3;
const KIND = { drop: 0, line: 1, comb: 2, swirl: 3 } as const;

export function packOps(ops: readonly Op[], out: Float32Array): void {
  ops.forEach((op, i) => {
    const at = i * TEXELS * 4;
    out.fill(0, at, at + TEXELS * 4);
    out[at] = KIND[op.kind];
    out[at + 1] = op.x;
    out[at + 2] = op.y;
    if (op.kind === 'drop') {
      out[at + 3] = op.radius;
      out[at + 4] = op.ink;
    } else if (op.kind === 'swirl') {
      out[at + 3] = op.radius;
      out[at + 4] = op.twist;
    } else {
      out[at + 3] = op.pull;
      out[at + 4] = Math.cos(op.angle);
      out[at + 5] = Math.sin(op.angle);
      out[at + 6] = op.width;
      if (op.kind === 'comb') {
        out[at + 7] = op.spacing;
        out[at + 8] = op.wave;
        out[at + 9] = op.wavelength;
      }
    }
  });
}

/** The same walk as `inkAt` in core/marble.ts. Change one and the parity test will ask for the other. */
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uOps;
uniform int uCount;
uniform vec3 uInks[${INKS}];
uniform vec4 uView;        // pattern position of pixel (0,0), then the size of one pixel
uniform vec2 uJitter;
uniform sampler2D uFrame;  // the pattern without its last operation
uniform vec4 uFrameView;   // the same four numbers for that picture
uniform vec2 uFrameSize;
uniform bool uQuick;
out vec4 colour;

const float TAU = 6.28318530718;

float comb(float d, float s, float w) {
  float t = d - floor(d / s) * s;
  float mid = 2.0 * exp(-s / (2.0 * w));
  return (exp(-t / w) + exp((t - s) / w) - mid) / (1.0 + exp(-s / w) - mid);
}

void main() {
  vec2 p = uView.xy + (gl_FragCoord.xy + uJitter) * uView.zw;
  for (int i = uCount - 1; i >= 0; --i) {
    if (uQuick && i == uCount - 2) {
      // The newest stroke is undone; the rest is already in the saved frame, if it reaches that far.
      vec2 uv = (p - uFrameView.xy) / uFrameView.zw / uFrameSize;
      if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
        colour = vec4(textureLod(uFrame, uv, 0.0).rgb, 1.0);
        return;
      }
    }
    vec4 a = texelFetch(uOps, ivec2(0, i), 0);
    vec4 b = texelFetch(uOps, ivec2(1, i), 0);
    vec2 d = p - a.yz;
    if (a.x < 0.5) {
      float k = 1.0 - a.w * a.w / dot(d, d);
      if (!(k > 0.0)) { colour = vec4(uInks[int(b.x + 0.5)], 1.0); return; }
      p = a.yz + d * sqrt(k);
    } else if (a.x > 2.5) {
      float t = -b.x * exp(-dot(d, d) / (a.w * a.w));
      float c = cos(t), s = sin(t);
      p = a.yz + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
    } else {
      vec2 u = b.xy;
      float along = dot(d, u);
      float across = d.y * u.x - d.x * u.y;
      if (a.x < 1.5) {
        along -= a.w * exp(-abs(across) / b.z);
      } else {
        vec4 e = texelFetch(uOps, ivec2(2, i), 0);
        float k = e.x > 0.0 ? TAU / e.y : 0.0;
        across -= e.x * sin(k * along);
        along -= a.w * comb(across, b.w, b.z);
        across += e.x * sin(k * along);
      }
      p = a.yz + along * u + across * vec2(-u.y, u.x);
    }
  }
  colour = vec4(uInks[0], 1.0);
}`;

/** Offsets inside a pixel, far apart in any order they are cut short. */
export const JITTER: readonly (readonly [number, number])[] = [
  [0, 0], [0.25, -0.375], [-0.375, 0.125], [0.125, 0.375], [-0.25, -0.25], [0.375, 0.1875], [-0.125, -0.4375], [-0.4375, -0.0625],
];

/** x and y of the top left corner in pattern units, and the size of one pixel. */
export type View = { x: number; y: number; pixel: number };

/** A full recipe, and the stroke in the visitor's hand on top of it. */
const ROWS = MAX_OPS + 1;

/** Draws recipes into whatever framebuffer is bound. Owns no canvas and no loop. */
export class Marbler {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: Program;
  readonly #ops: WebGLTexture;
  readonly #data = new Float32Array(ROWS * TEXELS * 4);
  readonly #vao: WebGLVertexArrayObject;
  #count = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#program = buildProgram(gl, COVER, FRAGMENT);
    this.#vao = gl.createVertexArray();
    this.#ops = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#ops);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, TEXELS, ROWS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  setOps(ops: readonly Op[]): void {
    const gl = this.#gl;
    this.#count = Math.min(ROWS, ops.length);
    if (this.#count === 0) return;
    packOps(ops.slice(0, ROWS), this.#data);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#ops);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEXELS, this.#count, gl.RGBA, gl.FLOAT, this.#data);
  }

  setInks(inks: readonly Rgb[]): void {
    this.#gl.useProgram(this.#program.handle);
    this.#gl.uniform3fv(this.#program.at('uInks'), inks.flatMap((c) => c.map((v) => v / 255)));
  }

  /**
   * One pass over a `width` × `height` target.
   * `flip` puts the top row at the bottom of the framebuffer, where a canvas shows it upright.
   */
  draw(view: View, width: number, height: number, options: { sample?: number; flip?: boolean; frame?: { texture: WebGLTexture; view: View; width: number; height: number } } = {}): void {
    const gl = this.#gl;
    const { sample = 0, flip = false, frame } = options;
    const numbers = (v: View, h: number, f: boolean) => [v.x, f ? v.y + h * v.pixel : v.y, v.pixel, f ? -v.pixel : v.pixel] as const;
    gl.useProgram(this.#program.handle);
    gl.bindVertexArray(this.#vao);
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#ops);
    gl.uniform1i(this.#program.at('uOps'), 0);
    // Point the unused sampler elsewhere: the frame may be the very texture being drawn into.
    gl.uniform1i(this.#program.at('uFrame'), frame ? 1 : 0);
    gl.uniform1i(this.#program.at('uCount'), this.#count);
    gl.uniform4f(this.#program.at('uView'), ...numbers(view, height, flip));
    gl.uniform2f(this.#program.at('uJitter'), ...JITTER[sample % JITTER.length]!);
    gl.uniform1i(this.#program.at('uQuick'), frame ? 1 : 0);
    if (frame) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, frame.texture);
      gl.uniform4f(this.#program.at('uFrameView'), ...numbers(frame.view, frame.height, flip));
      gl.uniform2f(this.#program.at('uFrameSize'), frame.width, frame.height);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Average several passes. An 8-bit target loses at most a level or two, which flat paint hides. */
  drawSmooth(view: View, width: number, height: number, samples: number, flip = false): void {
    const gl = this.#gl;
    for (let i = 0; i < samples; i++) {
      this.#blend(i);
      this.draw(view, width, height, { sample: i, flip });
    }
    gl.disable(gl.BLEND);
  }

  /** Add pass number `sample` to the average already in the target. */
  refine(view: View, width: number, height: number, sample: number, flip = false): void {
    this.#blend(sample);
    this.draw(view, width, height, { sample, flip });
    this.#gl.disable(this.#gl.BLEND);
  }

  #blend(sample: number): void {
    const gl = this.#gl;
    if (sample === 0) return gl.disable(gl.BLEND);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 / (sample + 1));
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
  }
}
