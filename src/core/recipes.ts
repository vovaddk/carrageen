import { snap, type Comb, type Op } from './ops';
import { random } from './random';

export type Step = { readonly name: string; readonly note: string; readonly ops: readonly Op[] };
export type Tradition = { readonly id: string; readonly name: string; readonly about: string; readonly steps: readonly Step[] };

const DOWN = Math.PI / 2;
const UP = -Math.PI / 2;
const RIGHT = 0;

/** Scatter drops over the whole tray, keeping them apart so no part of the bath stays bare. */
function scatter(seed: number, count: number, inks: readonly number[], from: number, to: number, tall = 1.7): Op[] {
  const next = random(seed);
  const placed: { x: number; y: number }[] = [];
  return Array.from({ length: count }, (_, i) => {
    let best = { x: 0, y: 0 };
    let room = -1;
    for (let tries = 0; tries < 9; tries++) {
      const spot = { x: (next() - 0.5) * 2.5, y: (next() - 0.5) * tall };
      const near = placed.slice(-24).reduce((d, p) => Math.min(d, Math.hypot(p.x - spot.x, p.y - spot.y)), 9);
      if (near > room) [best, room] = [spot, near];
    }
    placed.push(best);
    return snap({ kind: 'drop', ...best, radius: from + (to - from) * next(), ink: inks[i % inks.length]! });
  });
}

/** Drops poured into the middle of earlier drops: rings, which a rake draws out into nested tongues. */
function rings(seed: number, spots: number, layers: readonly (readonly number[])[], from: number, to: number): Op[] {
  const next = random(seed);
  const places = scatter(seed, spots, [0], 0.1, 0.1) as Extract<Op, { kind: 'drop' }>[];
  return layers.flatMap((inks, layer) => {
    const radius = from + ((to - from) * layer) / Math.max(1, layers.length - 1);
    return places.map((spot, i) => snap({
      kind: 'drop', x: spot.x + (next() - 0.5) * 0.05, y: spot.y + (next() - 0.5) * 0.05,
      radius: radius * (0.8 + next() * 0.4), ink: inks[i % inks.length]!,
    }));
  });
}

const comb = (o: Partial<Comb> & Pick<Comb, 'angle' | 'pull' | 'spacing'>): Op =>
  snap({ kind: 'comb', x: 0, y: 0, width: o.spacing * 0.3, wave: 0, wavelength: 1, ...o });

const thrown = (seed: number): Op[] =>
  rings(seed, 17, [[1, 1, 2], [2, 3, 5], [5, 4, 1, 3], [3, 5, 2, 4], [4, 1, 5, 2, 3]], 0.21, 0.12);
const rakes = (spacing: number, pull: number): [Op, Op] => [
  comb({ angle: DOWN, pull, spacing }),
  comb({ angle: UP, pull, spacing, x: spacing / 2 }),
];

const [gelDown, gelUp] = rakes(0.16, 0.62);
const [nonDown, nonUp] = rakes(0.2, 0.7);
const [bouDown, bouUp] = rakes(0.2, 0.7);

export const TRADITIONS: readonly Tradition[] = [
  {
    id: 'stone',
    name: 'Stone',
    about: 'Nothing but drops. Each new one pushes the others aside, and the dark ground ends up as veins between the stones.',
    steps: [
      { name: 'Dark ground', note: 'A few big drops of the darkest jar.', ops: scatter(11, 6, [1], 0.5, 0.6, 0.85) },
      { name: 'Colour on top', note: 'Every drop squeezes the ground into veins.', ops: scatter(12, 62, [2, 3, 5, 4], 0.1, 0.16, 1.1) },
      { name: 'Ox gall', note: 'Clear drops open holes down to the bath.', ops: scatter(13, 24, [0, 5, 0, 2], 0.02, 0.05, 1.02) },
    ],
  },
  {
    id: 'gelgit',
    name: 'Gelgit',
    about: 'Turkish for “come and go”: one rake pulled down the tray, then back up between its own tracks.',
    steps: [
      { name: 'Drops', note: 'Five colours, thrown evenly.', ops: thrown(21) },
      { name: 'Rake down', note: 'Wide teeth drag every drop into a long tongue.', ops: [gelDown] },
      { name: 'Rake back', note: 'The same rake returns, half a tooth to the side.', ops: [gelUp] },
    ],
  },
  {
    id: 'nonpareil',
    name: 'Nonpareil',
    about: 'A gelgit crossed by a fine comb. The rows of small arches once lined the covers of ledgers.',
    steps: [
      { name: 'Drops', note: 'Five colours, thrown evenly.', ops: thrown(33) },
      { name: 'Rake down', note: 'Wide teeth, the length of the tray.', ops: [nonDown] },
      { name: 'Rake back', note: 'Between the first tracks.', ops: [nonUp] },
      { name: 'Fine comb', note: 'Straight across, once, without stopping.', ops: [comb({ angle: RIGHT, pull: 0.12, spacing: 0.044 })] },
    ],
  },
  {
    id: 'bouquet',
    name: 'Bouquet',
    about: 'A nonpareil, then a wide comb that sways as it is drawn. The arches gather into fans.',
    steps: [
      { name: 'Drops', note: 'Five colours, thrown evenly.', ops: thrown(47) },
      { name: 'Rake both ways', note: 'Down the tray and back.', ops: [bouDown, bouUp] },
      { name: 'Fine comb', note: 'Straight across.', ops: [comb({ angle: RIGHT, pull: 0.12, spacing: 0.044 })] },
      { name: 'Swaying comb', note: 'Wide teeth, moving from side to side.', ops: [comb({ angle: UP, pull: 0.17, spacing: 0.2, width: 0.06, wave: 0.05, wavelength: 0.4 })] },
    ],
  },
];

export const allOps = (t: Tradition): Op[] => t.steps.flatMap((s) => s.ops);

/** The pattern that makes itself when the page opens. */
export const OPENING: readonly Op[] = [
  ...rings(5, 13, [[1, 2, 3], [4, 5, 2], [2, 3, 5, 1], [3, 4, 5, 2]], 0.27, 0.16),
  ...rakes(0.34, 0.66),
  snap({ kind: 'swirl', x: 0.22, y: -0.06, radius: 0.27, twist: 4.4 }),
  snap({ kind: 'swirl', x: -0.42, y: 0.22, radius: 0.2, twist: -4 }),
  snap({ kind: 'swirl', x: 0.78, y: 0.24, radius: 0.2, twist: -4.2 }),
];

/** A fresh pattern from a seed: rings, a rake or a stroke or two, and perhaps a turn. */
export function chance(seed: number): Op[] {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const inks = [1, 2, 3, 4, 5].sort(() => next() - 0.5);
  const layers = Array.from({ length: 4 }, (_, i) => [inks[i % 5]!, inks[(i + 2) % 5]!, inks[(i + 3) % 5]!]);
  const ops: Op[] = rings(seed + 1, 12 + Math.floor(next() * 5), layers, 0.26, 0.13);
  const turn = pick([0, 1, 2, 3]) * (Math.PI / 4);
  if (next() < 0.75) {
    const spacing = 0.12 + next() * 0.26;
    ops.push(comb({ angle: turn, pull: 0.35 + next() * 0.4, spacing }));
    ops.push(comb({ angle: turn + Math.PI, pull: 0.35 + next() * 0.4, spacing, x: (-spacing / 2) * Math.sin(turn), y: (spacing / 2) * Math.cos(turn) }));
  }
  if (next() < 0.55) {
    const spacing = 0.04 + next() * 0.1;
    const sway = next() < 0.4 ? { wave: spacing * 0.35, wavelength: spacing * 2.5 } : {};
    ops.push(comb({ angle: turn + Math.PI / 2, pull: 0.08 + next() * 0.2, spacing, ...sway }));
  }
  for (let i = Math.floor(next() * 4); i > 0; i--) {
    ops.push(snap({ kind: 'swirl', x: (next() - 0.5) * 0.9, y: (next() - 0.5) * 0.7, radius: 0.12 + next() * 0.2, twist: (next() < 0.5 ? -1 : 1) * (2 + next() * 4) }));
  }
  return ops;
}
