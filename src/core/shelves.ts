import { contrast, rgb, type Rgb } from './colour';

export type Jar = { readonly name: string; readonly hex: string };
/**
 * Six jars. Jar 0 is the bath itself, seen through a drop of clear ox gall.
 * Jars 1 to 5 run dark, first, second, third, pale; the page takes its fields from them in that order.
 */
export type Shelf = { readonly name: string; readonly jars: readonly [Jar, Jar, Jar, Jar, Jar, Jar] };

const jar = (name: string, hex: string): Jar => ({ name, hex });

/** The position of a shelf is part of the share link: add new ones at the end only. */
export const SHELVES: readonly Shelf[] = [
  { name: 'Kermes', jars: [jar('Ox gall', '#f9bbd3'), jar('Logwood', '#3d0a2a'), jar('Kermes', '#d3123f'), jar('Ultramarine', '#2a2fbf'), jar('Saffron', '#ff8a1f'), jar('Chalk', '#fff3f8')] },
  { name: 'Verdigris', jars: [jar('Ox gall', '#a4e3cf'), jar('Bottle', '#06302d'), jar('Verdigris', '#00756a'), jar('Coral', '#ff6a4d'), jar('Weld', '#ffc71f'), jar('Shell', '#f0fffa')] },
  { name: 'Smalt', jars: [jar('Ox gall', '#2140c4'), jar('Night', '#0a0f3d'), jar('Minium', '#ff5a36'), jar('Azurite', '#7fc6ff'), jar('Lemon', '#ffe04a'), jar('Frost', '#f1f6ff')] },
  { name: 'Weld', jars: [jar('Ox gall', '#ffd21f'), jar('Alder', '#2a1238'), jar('Cochineal', '#c2185b'), jar('Viridian', '#00736c'), jar('Annatto', '#ff7a2f'), jar('Whey', '#fffbe0')] },
  { name: 'Orchil', jars: [jar('Ox gall', '#4b2383'), jar('Sloe', '#170829'), jar('Orchil', '#ff5c9e'), jar('Lichen', '#c4e24b'), jar('Apricot', '#ff9a4a'), jar('Lilac', '#f5ebff')] },
  { name: 'Lamp', jars: [jar('Ox gall', '#d8e0ec'), jar('Lamp black', '#14161c'), jar('Slate', '#46556f'), jar('Vermilion', '#d92e27'), jar('Mist', '#a5bddd'), jar('Bone', '#fbfcff')] },
];

/** Text colour for a field: the shelf's own dark or pale jar, whichever reads better. */
export function textOn(shelf: Shelf, background: Rgb): Rgb {
  const dark = rgb(shelf.jars[1].hex);
  const pale = rgb(shelf.jars[5].hex);
  return contrast(dark, background) >= contrast(pale, background) ? dark : pale;
}
