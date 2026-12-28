/**
 * A streaming PNG writer. Rows go in strip by strip and leave compressed, so a
 * 10 630-pixel print file never exists in memory as one picture or one canvas.
 */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export type StripSource = (top: number, rows: number) => Uint8Array;

export type PngJob = {
  width: number; height: number; dpi: number;
  /** RGBA rows, top row first. */
  strip: StripSource; stripRows: number;
  onProgress?: (done: number) => void; signal?: AbortSignal;
};

export async function writePng(job: PngJob): Promise<Blob> {
  const { width, height } = job;
  const parts: Uint8Array<ArrayBuffer>[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const head = new DataView(new ArrayBuffer(13));
  head.setUint32(0, width);
  head.setUint32(4, height);
  head.setUint8(8, 8); // bits per channel
  head.setUint8(9, 2); // RGB, no alpha
  parts.push(chunk('IHDR', new Uint8Array(head.buffer)));
  const phys = new DataView(new ArrayBuffer(9));
  const perMetre = Math.round(job.dpi / 0.0254);
  phys.setUint32(0, perMetre);
  phys.setUint32(4, perMetre);
  phys.setUint8(8, 1);
  parts.push(chunk('pHYs', new Uint8Array(phys.buffer)));

  const zip = new CompressionStream('deflate');
  const writer = zip.writable.getWriter();
  const collected = (async () => {
    const reader = zip.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      parts.push(chunk('IDAT', value));
    }
  })();
  // Reported through the writer below; this only stops an "unhandled rejection" after a cancel.
  collected.catch(() => {});

  try {
    for (let top = 0; top < height; top += job.stripRows) {
      job.signal?.throwIfAborted();
      const rows = Math.min(job.stripRows, height - top);
      const rgba = job.strip(top, rows);
      const line = width * 3 + 1;
      const raw = new Uint8Array(line * rows);
      for (let y = 0; y < rows; y++) {
        // Filter 1 (Sub): flat areas of paint become runs of zeros.
        let to = y * line;
        let from = y * width * 4;
        raw[to++] = 1;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let x = 0; x < width; x++, from += 4) {
          const nr = rgba[from]!;
          const ng = rgba[from + 1]!;
          const nb = rgba[from + 2]!;
          raw[to++] = nr - r;
          raw[to++] = ng - g;
          raw[to++] = nb - b;
          r = nr;
          g = ng;
          b = nb;
        }
      }
      await writer.write(raw);
      job.onProgress?.((top + rows) / height);
      // Let the page breathe between strips.
      await new Promise((resolve) => setTimeout(resolve));
    }
    await writer.close();
    await collected;
    job.signal?.throwIfAborted();
  } catch (error) {
    await writer.abort(error).catch(() => {});
    throw error;
  }
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}
