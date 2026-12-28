export class GlError extends Error {}

export type Program = { readonly handle: WebGLProgram; at(name: string): WebGLUniformLocation | null };

export function buildProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const handle = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new GlError('no shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = gl.getAttachedShaders(handle)?.map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new GlError(`${gl.getProgramInfoLog(handle)}\n${logs}`);
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    handle,
    at(name) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(handle, name));
      return places.get(name)!;
    },
  };
}

/** One triangle that covers the whole target; needs no buffers. */
export const COVER = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
