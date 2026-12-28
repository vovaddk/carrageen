import { rgb, type Rgb } from '../core/colour';
import type { Recipe } from '../core/ops';
import { sizeOf, type EdgeId, type SizeId } from '../core/price';
import { SHELVES } from '../core/shelves';
import { Marbler } from '../gl/marbler';
import { inksOf } from '../gl/press';
import { buildProgram, type Program } from '../gl/program';
import { Cloth, CLOTHS } from './sim';

const VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
uniform vec4 uCamera;   // scale x, scale y, distance, height of the middle
uniform bool uShadow;
out vec3 vAt;
out vec3 vNormal;
out vec2 vUv;
void main() {
  vec3 p = aAt;
  if (uShadow) p = vec3(p.x + 0.05 + p.z * 0.35, p.y + 0.06 + p.z * 0.3, -0.13);
  vAt = p;
  vNormal = aNormal;
  vUv = aUv;
  float w = uCamera.z - p.z;
  gl_Position = vec4(p.x * uCamera.x, -(p.y - uCamera.w) * uCamera.y, (0.5 - p.z) * 0.2 * w, w);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uPrint;
uniform vec4 uCamera;
uniform vec3 uHem;
uniform vec4 uShadowInk;
uniform vec2 uSize;     // centimetres
uniform int uEdge;      // 0 machine, 1 rolled, 2 fringe
uniform bool uShadow;
in vec3 vAt;
in vec3 vNormal;
in vec2 vUv;
out vec4 colour;

void main() {
  vec2 cm = vUv * uSize;
  vec2 border = min(cm, uSize - cm);
  bool strand = uEdge == 2 && border.x < 5.0;
  if (strand && abs(fract(cm.y / 0.62) - 0.5) > 0.30 + 0.06 * sin(cm.x * 3.0)) discard;
  if (uShadow) { colour = uShadowInk; return; }

  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 eye = normalize(vec3(0.0, uCamera.w, uCamera.z) - vAt);
  vec3 light = normalize(vec3(-0.55, -0.62, 0.72));
  vec3 fill = normalize(vec3(0.8, 0.1, 0.5));

  vec3 dye = texture(uPrint, vUv).rgb;
  if (!gl_FrontFacing) dye = mix(dye, vec3(1.0), 0.22); // the reverse of a print is paler

  // Diagonal twill, fading out before it can shimmer.
  float rib = (cm.x + cm.y) * 5.5;
  float seen = 1.0 - smoothstep(0.12, 0.45, fwidth(rib));
  float twill = sin(rib * 6.2832) * seen;
  n = normalize(n + vec3(0.05, 0.05, 0.0) * twill);

  // Threads shine along a line, not a spot: a stretched highlight across the weft and a dimmer one along the warp.
  vec3 along = normalize(dFdx(vAt) * dFdy(vUv.y) - dFdy(vAt) * dFdx(vUv.y));
  vec3 weft = normalize(along - n * dot(along, n));
  vec3 warp = cross(n, weft);
  vec3 h = normalize(light + eye);
  float sWeft = pow(max(0.0, 1.0 - pow(dot(weft, h), 2.0)), 42.0);
  float sWarp = pow(max(0.0, 1.0 - pow(dot(warp, h), 2.0)), 14.0);
  float facing = max(0.0, dot(n, light));
  float shine = (0.42 * sWeft * sWarp + 0.10 * sWarp) * smoothstep(0.0, 0.5, facing);

  float shade = 0.40 + 0.62 * pow(facing * 0.5 + 0.5, 1.6) + 0.10 * max(0.0, dot(n, fill));
  float rim = pow(1.0 - max(0.0, dot(n, eye)), 3.0);

  float hem = uEdge == 1 ? 0.75 : 0.5;
  float inHem = strand ? 0.0 : step(min(uEdge == 2 ? 99.0 : border.x, border.y), hem);
  if (inHem > 0.0) {
    float d = min(border.x, border.y) / hem;
    dye = uHem;
    if (uEdge == 1) shade *= 0.72 + 0.5 * sin(d * 3.14159) + 0.06 * sin((cm.x + cm.y) * 7.0); // plump, with stitches
  }
  vec3 lit = dye * shade + (dye * 0.5 + 0.5) * shine + dye * rim * 0.18;
  colour = vec4(lit, 1.0);
}`;

/** Longest side of the printed texture, in pixels. */
const TEXTURE = 2048;

export class ClothView {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  #program!: Program;
  #marbler!: Marbler;
  #print: WebGLTexture | null = null;
  #target: WebGLFramebuffer | null = null;
  #vao: WebGLVertexArrayObject | null = null;
  #points: WebGLBuffer | null = null;
  #bends: WebGLBuffer | null = null;
  #indices = 0;
  #normals = new Float32Array(0);
  #camera: [number, number, number, number] = [1, 1, 3, 0.5];
  cloth: Cloth;
  size: SizeId;
  edge: EdgeId = 'rolled';
  #recipe: Recipe | null = null;

  constructor(canvas: HTMLCanvasElement, size: SizeId, onRestore: () => void) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no WebGL2');
    this.canvas = canvas;
    this.#gl = gl;
    this.size = size;
    this.cloth = new Cloth(CLOTHS[size]);
    this.#build();
    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.#build();
      if (this.#recipe) this.print(this.#recipe);
      onRestore();
    });
  }

  get lost(): boolean {
    return this.#gl.isContextLost();
  }

  #build(): void {
    this.#program = buildProgram(this.#gl, VERTEX, FRAGMENT);
    this.#marbler = new Marbler(this.#gl);
    this.#mesh();
  }

  setSize(size: SizeId): void {
    if (size === this.size) return;
    this.size = size;
    this.cloth = new Cloth(CLOTHS[size]);
    this.#mesh();
  }

  #buffers: WebGLBuffer[] = [];
  #mesh(): void {
    const gl = this.#gl;
    const { columns, rows } = this.cloth.shape;
    this.#normals = new Float32Array(this.cloth.count * 3);
    const uv = new Float32Array(this.cloth.count * 2);
    const index: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        uv[i * 2] = c / (columns - 1);
        uv[i * 2 + 1] = r / (rows - 1);
        if (c + 1 < columns && r + 1 < rows) index.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
      }
    }
    this.#indices = index.length;
    if (this.#vao) gl.deleteVertexArray(this.#vao);
    this.#buffers.forEach((b) => gl.deleteBuffer(b));
    this.#buffers = [];
    this.#vao = gl.createVertexArray();
    gl.bindVertexArray(this.#vao);
    const buffer = (place: number, size: number, data: Float32Array, usage: number) => {
      const b = gl.createBuffer();
      this.#buffers.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    this.#points = buffer(0, 3, this.cloth.at, gl.DYNAMIC_DRAW);
    this.#bends = buffer(1, 3, this.#normals, gl.DYNAMIC_DRAW);
    buffer(2, 2, uv, gl.STATIC_DRAW);
    const order = gl.createBuffer();
    this.#buffers.push(order);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(index), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  /** Print a recipe on the cloth: the exact pattern, drawn once into a texture. */
  print(recipe: Recipe): void {
    const gl = this.#gl;
    this.#recipe = recipe;
    if (gl.isContextLost()) return;
    const [w, h] = sizeOf(this.size).window;
    const width = TEXTURE;
    const height = Math.round((TEXTURE * h) / w);
    gl.deleteTexture(this.#print);
    gl.deleteFramebuffer(this.#target);
    gl.activeTexture(gl.TEXTURE2);
    this.#print = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#print);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(width)) + 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    this.#target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#print, 0);
    this.#marbler.setOps(recipe.ops);
    this.#marbler.setInks(inksOf(recipe.shelf));
    gl.disable(gl.DEPTH_TEST);
    this.#marbler.drawSmooth({ x: -w / 2, y: -h / 2, pixel: w / width }, width, height, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE2);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Frame the cloth with room to swing. */
  frame(): void {
    const { width, height } = this.canvas;
    const cloth = this.cloth.shape;
    const distance = 3.2;
    const across = cloth.width * cloth.gather * 1.2;
    const down = cloth.height * 1.3;
    const scale = Math.min(width / across, height / down); // pixels per unit at z = 0
    this.#camera = [(2 * scale * distance) / width, (2 * scale * distance) / height, distance, height / scale / 2 - 0.035];
  }

  draw(): void {
    const gl = this.#gl;
    if (gl.isContextLost() || !this.#recipe) return;
    const shelf = SHELVES[this.#recipe.shelf]!;
    this.cloth.normals(this.#normals);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#points);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.cloth.at);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#bends);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#normals);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.#program.handle);
    gl.bindVertexArray(this.#vao);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.#print);
    const at = (name: string) => this.#program.at(name);
    gl.uniform1i(at('uPrint'), 2);
    gl.uniform4f(at('uCamera'), ...this.#camera);
    gl.uniform3f(at('uHem'), ...scaled(rgb(shelf.jars[1].hex)));
    const dark = scaled(rgb(shelf.jars[1].hex));
    gl.uniform4f(at('uShadowInk'), dark[0] * 0.3, dark[1] * 0.3, dark[2] * 0.3, 0.3);
    gl.uniform2f(at('uSize'), ...sizeOf(this.size).cm);
    gl.uniform1i(at('uEdge'), { machine: 0, rolled: 1, fringe: 2 }[this.edge]);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.uniform1i(at('uShadow'), 1);
    gl.depthFunc(gl.LESS); // each wall pixel is darkened once, however the cloth folds over itself
    gl.drawElements(gl.TRIANGLES, this.#indices, gl.UNSIGNED_SHORT, 0);
    gl.uniform1i(at('uShadow'), 0);
    gl.drawElements(gl.TRIANGLES, this.#indices, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  /** A point of the canvas (CSS pixels) on the plane at depth `z`. */
  unproject(x: number, y: number, z = 0): [number, number] {
    const [sx, sy, distance, middle] = this.#camera;
    const w = distance - z;
    return [(((x / this.canvas.clientWidth) * 2 - 1) * w) / sx, middle + (((y / this.canvas.clientHeight) * 2 - 1) * w) / sy];
  }

  /** The point of the cloth under the pointer, or -1. */
  pick(x: number, y: number): number {
    let best = -1;
    let near = 0.05;
    for (let i = 0; i < this.cloth.count; i++) {
      const z = this.cloth.at[i * 3 + 2]!;
      const [px, py] = this.unproject(x, y, z);
      const d = Math.hypot(px - this.cloth.at[i * 3]!, py - this.cloth.at[i * 3 + 1]!) - z * 0.05;
      if (d < near) [best, near] = [i, d];
    }
    return best;
  }
}

const scaled = (c: Rgb): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
