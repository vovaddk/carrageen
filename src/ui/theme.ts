import { combProfile } from '../core/marble';
import { css, onSilk, rgb } from '../core/colour';
import { SHELVES, textOn } from '../core/shelves';
import { $, $$ } from './dom';
import { store } from './store';

/** The whole page is coloured from the chosen shelf: six jars and the text that reads on each. */
export function paintPage(): void {
  const shelf = SHELVES[store.recipe.shelf]!;
  const root = document.documentElement.style;
  shelf.jars.forEach((jar, i) => {
    root.setProperty(`--j${i}`, jar.hex);
    root.setProperty(`--t${i}`, css(textOn(shelf, rgb(jar.hex))));
  });
  $<HTMLMetaElement>('meta[name=theme-color]').content = shelf.jars[1].hex;
  $('#dry').innerHTML = shelf.jars.map((jar) => `<i style="background: linear-gradient(90deg, ${jar.hex} 50%, ${css(onSilk(rgb(jar.hex)))} 50%)"></i>`).join('');
}

/**
 * Every field ends in a comb stroke, drawn with the same profile the bath uses.
 * Teeth keep their size on any screen; a wider screen simply shows more of them.
 */
export function combEdges(): void {
  const WIDTH = 3200;
  $$('.field').forEach((field, n) => {
    const spacing = [150, 92, 210, 120, 64, 180, 110][n % 7]!;
    const depth = [58, 40, 74, 50, 30, 60, 46][n % 7]!;
    let path = `M0 ${depth + 1}`;
    for (let x = 0; x <= WIDTH; x += 2) path += `L${x} ${(depth * (1 - combProfile(x, spacing, spacing * 0.2))).toFixed(1)}`;
    field.insertAdjacentHTML('afterbegin', `<svg class="edge" width="${WIDTH}" height="${depth + 1}" viewBox="0 0 ${WIDTH} ${depth + 1}" aria-hidden="true"><path d="${path}L${WIDTH} ${depth + 1}Z"/></svg>`);
  });
}
