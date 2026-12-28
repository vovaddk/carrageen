import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { contrast, rgb } from '../src/core/colour';
import { decode, encode } from '../src/core/codec';
import { History } from '../src/core/history';
import { backward, combProfile, forward, inkAt } from '../src/core/marble';
import { MAX_OPS, partial, snap, type Op, type Recipe } from '../src/core/ops';
import { crc32, writePng } from '../src/core/png';
import { edgeFor, money, quote } from '../src/core/price';
import { random } from '../src/core/random';
import { allOps, chance, OPENING, TRADITIONS } from '../src/core/recipes';
import { SHELVES, textOn } from '../src/core/shelves';

function anyOp(next: () => number): Op {
  const at = { x: (next() - 0.5) * 2.4, y: (next() - 0.5) * 1.6 };
  const angle = next() * 7;
  const pull = next() * 1.2;
  switch (Math.floor(next() * 4)) {
    case 0: return snap({ kind: 'drop', ...at, radius: 0.01 + next() * 0.3, ink: Math.floor(next() * 6) });
    case 1: return snap({ kind: 'line', ...at, angle, pull, width: 0.01 + next() * 0.2 });
    case 2: {
      const spacing = 0.02 + next() * 0.4;
      return snap({ kind: 'comb', ...at, angle, pull, spacing, width: spacing * (0.1 + next() * 0.4), wave: next() < 0.5 ? 0 : next() * 0.1, wavelength: 0.2 + next() });
    }
    default: return snap({ kind: 'swirl', ...at, radius: 0.05 + next() * 0.4, twist: (next() - 0.5) * 12 });
  }
}
const pattern = (seed: number, count: number): Op[] => {
  const next = random(seed);
  return Array.from({ length: count }, () => anyOp(next));
};

describe('marbling', () => {
  it('undoes every operation exactly', () => {
    const next = random(1);
    for (let i = 0; i < 4000; i++) {
      const op = anyOp(next);
      const p = { x: (next() - 0.5) * 3, y: (next() - 0.5) * 3 };
      const back = backward(forward(p, op), op)!;
      expect(Math.hypot(back.x - p.x, back.y - p.y), JSON.stringify({ op, p })).toBeLessThan(1e-7);
    }
  });

  it('carries a point through a whole pattern and back', () => {
    const next = random(2);
    for (let seed = 0; seed < 40; seed++) {
      const ops = pattern(seed, 40);
      const start = { x: next() - 0.5, y: next() - 0.5 };
      let p = start;
      for (const op of ops) p = forward(p, op);
      for (const op of ops.toReversed()) p = backward(p, op)!;
      expect(Math.hypot(p.x - start.x, p.y - start.y)).toBeLessThan(1e-5);
    }
  });

  it('keeps area: a drop makes room for itself and nothing is lost', () => {
    const drop = snap({ kind: 'drop', x: 0.125, y: 0, radius: 0.25, ink: 2 });
    // The area of the ring between two circles around the drop is the same before and after.
    const at = (r: number) => Math.hypot(forward({ x: 0.125 + r, y: 0 }, drop).x - 0.125, 0);
    expect(at(0.5) ** 2 - at(0.3) ** 2).toBeCloseTo(0.5 ** 2 - 0.3 ** 2, 12);
  });

  it('claims the inside of a drop and nothing else', () => {
    const ops = [snap({ kind: 'drop', x: 0, y: 0, radius: 0.25, ink: 3 })];
    expect(inkAt(0, 0, ops)).toBe(3);
    expect(inkAt(0.249, 0, ops)).toBe(3);
    expect(inkAt(0.251, 0, ops)).toBe(0);
  });

  it('has a comb profile equal to the sum over many teeth', () => {
    for (const [s, w] of [[0.1, 0.03], [0.3, 0.02], [0.05, 0.025]] as const) {
      const sum = (d: number) => {
        let total = 0;
        for (let n = -60; n <= 60; n++) total += Math.exp(-Math.abs(d - n * s) / w);
        return total;
      };
      for (let d = -0.2; d < 0.2; d += 0.013) {
        const expected = (sum(d) - sum(s / 2)) / (sum(0) - sum(s / 2));
        expect(combProfile(d, s, w)).toBeCloseTo(expected, 10);
      }
    }
  });

  it('starts every stroke from nothing', () => {
    for (const op of pattern(9, 60)) {
      const p = { x: 0.31, y: -0.17 };
      const q = forward(p, partial(op, 0));
      expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(1e-12);
    }
  });
});

describe('share link', () => {
  const recipe = (seed: number, count: number): Recipe => ({ shelf: seed % SHELVES.length, ops: pattern(seed, count) });

  it('returns exactly the recipe that went in', () => {
    for (let seed = 0; seed < 200; seed++) {
      const r = recipe(seed, seed % (MAX_OPS + 1));
      expect(decode(encode(r))).toEqual({ ok: true, recipe: r });
    }
  });

  it('snaps once and for all', () => {
    for (const op of pattern(3, 400)) expect(snap(op)).toEqual(op);
  });

  it('stays short enough for any browser and chat', () => {
    for (let seed = 0; seed < 40; seed++) expect(encode(recipe(seed, MAX_OPS)).length).toBeLessThan(2000);
    expect(encode({ shelf: 0, ops: [...OPENING] }).length).toBeLessThan(500);
    // A comb has the most numbers of all the tools, so nothing is longer than a bath full of combs.
    const comb = snap({ kind: 'comb', x: 0.3, y: -0.2, angle: 1, pull: 0.4, spacing: 0.1, width: 0.03, wave: 0.05, wavelength: 0.5 });
    expect(encode({ shelf: 0, ops: Array(MAX_OPS).fill(comb) }).length).toBe(1990);
  });

  it('refuses damaged text without throwing', () => {
    const good = encode(recipe(4, 30));
    for (const bad of ['', 'x', '%%%', good.slice(0, -1), good.slice(3), `${good}A`, 'A'.repeat(5000), '../../etc', good.toLowerCase()]) {
      expect(decode(bad).ok, bad.slice(0, 20)).toBe(false);
    }
    const next = random(6);
    for (let i = 0; i < 500; i++) {
      const at = Math.floor(next() * good.length);
      const swapped = good[at] === 'k' ? 'j' : 'k';
      expect(decode(good.slice(0, at) + swapped + good.slice(at + 1)).ok).toBe(false);
    }
  });

  it('pins the format, so old links keep working', () => {
    const r: Recipe = { shelf: 2, ops: [snap({ kind: 'drop', x: 0.25, y: -0.5, radius: 0.125, ink: 4 }), snap({ kind: 'swirl', x: 0, y: 0, radius: 0.25, twist: 3 })] };
    expect(encode(r)).toMatchInlineSnapshot(`"EgIiAHABAJwAEAAgEwBLiA"`);
  });
});

describe('history', () => {
  it('undoes and redoes, and forgets the future after a new stroke', () => {
    const [a, b, c] = pattern(5, 3) as [Op, Op, Op];
    const h = new History({ shelf: 0, ops: [] });
    h.push({ shelf: 0, ops: [a] });
    h.push({ shelf: 0, ops: [a, b] });
    expect(h.undo() && h.now.ops).toEqual([a]);
    expect(h.redo() && h.now.ops).toEqual([a, b]);
    h.undo();
    h.push({ shelf: 0, ops: [a, c] });
    expect(h.canRedo).toBe(false);
    h.undo();
    h.undo();
    expect(h.undo()).toBe(false);
  });

  it('keeps the earlier pattern when a loaded recipe is cut short', () => {
    const mine: Recipe = { shelf: 1, ops: OPENING.slice(0, 2) };
    const history = new History({ shelf: 1, ops: [] });
    history.push(mine);
    history.push({ shelf: 1, ops: OPENING });
    history.open({ shelf: 1, ops: OPENING.slice(0, 5) }, true);
    for (let left = 4; left >= 0; left--) {
      expect(history.undo()).toBe(true);
      expect(history.now.ops.length).toBe(left);
    }
    history.undo();
    expect(history.now).toBe(mine);
  });

  it('can take an opened recipe apart one operation at a time', () => {
    const h = new History({ shelf: 0, ops: [] });
    h.open({ shelf: 1, ops: pattern(5, 3) });
    h.undo();
    expect(h.now.ops).toHaveLength(2);
    expect(h.now.shelf).toBe(1);
  });
});

describe('recipes and shelves', () => {
  it('fit in the bath and survive a link', () => {
    for (const ops of [[...OPENING], ...TRADITIONS.map(allOps)]) {
      expect(ops.length).toBeLessThan(MAX_OPS * 0.75);
      expect(decode(encode({ shelf: 0, ops }))).toEqual({ ok: true, recipe: { shelf: 0, ops } });
    }
  });

  it('include a surprise that always fits, survives a link and can be repeated', () => {
    for (let seed = 0; seed < 300; seed++) {
      const recipe: Recipe = { shelf: 0, ops: chance(seed) };
      expect(recipe.ops.length).toBeLessThanOrEqual(MAX_OPS);
      expect(decode(encode(recipe))).toEqual({ ok: true, recipe });
      expect(chance(seed)).toEqual(recipe.ops);
    }
  });

  it('cover the silk with every jar', () => {
    for (const ops of [[...OPENING], ...TRADITIONS.map(allOps)]) {
      const seen = new Map<number, number>();
      for (let y = -0.495; y < 0.5; y += 0.01) for (let x = -0.495; x < 0.5; x += 0.01) {
        const ink = inkAt(x, y, ops);
        seen.set(ink, (seen.get(ink) ?? 0) + 1);
      }
      for (const ink of [1, 2, 3, 4, 5]) expect((seen.get(ink) ?? 0) / 10000, `ink ${ink}`).toBeGreaterThan(0.03);
    }
  });

  it('give every field of the page readable text', () => {
    for (const shelf of SHELVES) for (const jar of shelf.jars) {
      const field = rgb(jar.hex);
      expect(contrast(field, textOn(shelf, field)), `${shelf.name}: ${jar.name}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('prices', () => {
  const base = { size: 'scarf', edge: 'machine', quantity: 1, zone: 'uk' } as const;
  it('adds the hem and the delivery', () => {
    expect(quote(base).total).toBe(16500 + 600);
    expect(quote({ ...base, edge: 'rolled', zone: 'world' }).total).toBe(16500 + 2800 + 2200);
  });
  it('takes 15% off further prints of the same pattern', () => {
    const q = quote({ ...base, size: 'pocket', edge: 'rolled', quantity: 3 });
    expect(q).toMatchObject({ first: 6000, more: 10200, goods: 16200 });
  });
  it('delivers free from £250', () => {
    expect(quote({ ...base, quantity: 2 }).delivery).toBe(0);
    expect(quote({ ...base, size: 'long', edge: 'rolled' }).delivery).toBe(600);
  });
  it('never sells an edge the size does not have, or a silly quantity', () => {
    expect(edgeFor('scarf', 'fringe')).toBe('machine');
    expect(quote({ ...base, edge: 'fringe' }).each).toBe(16500);
    for (const quantity of [0, -3, NaN]) expect(quote({ ...base, quantity }).goods).toBe(16500);
    expect(quote({ ...base, quantity: 99 })).toEqual(quote({ ...base, quantity: 6 }));
  });
  it('prints pounds, and pence only when there are any', () => {
    expect([money(16500), money(14025), money(123456)]).toEqual(['£165', '£140.25', '£1,234.56']);
  });
});

describe('png writer', () => {
  it('has the standard checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a file that decodes to the same pixels, at the right print size', async () => {
    const width = 37;
    const height = 23;
    const next = random(8);
    const pixels = Uint8Array.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(next() * 256)));
    const blob = await writePng({ width, height, dpi: 300, stripRows: 5, strip: (top, rows) => pixels.slice(top * width * 4, (top + rows) * width * 4) });
    const file = Buffer.from(await blob.arrayBuffer());
    expect(file.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const data: Buffer[] = [];
    const names: string[] = [];
    for (let at = 8; at < file.length; ) {
      const length = file.readUInt32BE(at);
      const name = file.toString('latin1', at + 4, at + 8);
      const body = file.subarray(at + 8, at + 8 + length);
      expect(file.readUInt32BE(at + 8 + length)).toBe(crc32(file.subarray(at + 4, at + 8 + length)));
      if (name === 'IDAT') data.push(body);
      if (name === 'pHYs') expect(body.readUInt32BE(0)).toBe(11811);
      names.push(name);
      at += length + 12;
    }
    expect([names[0], names[1], names.at(-1)]).toEqual(['IHDR', 'pHYs', 'IEND']);
    const raw = inflateSync(Buffer.concat(data));
    for (let y = 0; y < height; y++) {
      const row = raw.subarray(y * (width * 3 + 1), (y + 1) * (width * 3 + 1));
      expect(row[0]).toBe(1);
      for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
        const i = 1 + x * 3 + c;
        if (x > 0) row[i] = (row[i]! + row[i - 3]!) & 255;
        expect(row[i]).toBe(pixels[(y * width + x) * 4 + c]);
      }
    }
  });

  it('stops when cancelled', async () => {
    const stop = new AbortController();
    const job = writePng({ width: 4, height: 400, dpi: 300, stripRows: 1, strip: () => new Uint8Array(16), onProgress: (p) => p > 0.1 && stop.abort(), signal: stop.signal });
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
  });
});
