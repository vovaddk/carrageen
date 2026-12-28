import { SHELVES } from '../core/shelves';
import { $, $$ } from './dom';
import { settings } from './bath';
import { store } from './store';

/* Three jars drawn on the same 100 × 130 grid. The pigment takes its colour from --pig. */
const BODY = [
  { glass: 'M20 34h60q10 4 10 16v64q0 12-12 12H22q-12 0-12-12V50q0-12 10-16Z', fill: 'M14 54q9-6 18-1t19-2 18 2 17-1v62q0 8-8 8H22q-8 0-8-8Z', shade: 'M70 53v69h8q8 0 8-8V53Z', lid: '<rect x="16" y="10" width="68" height="22" rx="7"/><path class="gleam" d="M24 16h30"/>' },
  { glass: 'M30 30h40v10q20 6 20 28v46q0 12-12 12H22q-12 0-12-12V68q0-22 20-28Z', fill: 'M14 72q8-7 19-3t18-3 18 3 17-2v47q0 8-8 8H22q-8 0-8-8Z', shade: 'M70 71v51h8q8 0 8-8V70Z', lid: '<circle cx="50" cy="13" r="9"/><rect x="26" y="20" width="48" height="12" rx="5"/><path class="gleam" d="M46 9.500q2-2 5-2"/>' },
  { glass: 'M24 26h52q8 3 8 12v76q0 12-12 12H28q-12 0-12-12V38q0-9 8-12Z', fill: 'M20 46q8-5 15-1t15-2 15 2 15-1v70q0 8-8 8H28q-8 0-8-8Z', shade: 'M65 46v76h7q8 0 8-8V46Z', lid: '<path d="M27 26 24 8q0-4 5-4h42q5 0 5 4l-3 18Z"/><path class="gleam" d="M31 10h22"/>' },
] as const;

export function jarSvg(shape: number): string {
  const { glass, fill, shade, lid } = BODY[shape % BODY.length]!;
  return `<svg class="jar" viewBox="0 0 100 130" aria-hidden="true">
<path class="glass" d="${glass}"/><path class="pigment" d="${fill}"/>
<path class="shade" d="${shade}"/><path class="shine" d="M22 58v44"/><g class="cap">${lid}</g></svg>`;
}

const pig = (shelf: number, jar: number) => `--pig: ${SHELVES[shelf]!.jars[jar]!.hex}`;

/** The six jars on the bench: the colour picker. */
export function setUpJars(): void {
  const bench = $('#jars');
  const fill = () => {
    const { shelf } = store.recipe;
    if (!$$('label', bench).length) {
      bench.insertAdjacentHTML('beforeend', SHELVES[0]!.jars.map((_, i) => `<label class="pick"><input type="radio" name="ink" value="${i}"${i === settings.ink ? ' checked' : ''}>${jarSvg(i)}<span class="tag"></span></label>`).join(''));
    }
    $$('label', bench).forEach((label, i) => {
      label.style.cssText = `--pig: var(--j${i})`;
      $('.tag', label).textContent = SHELVES[shelf]!.jars[i]!.name;
    });
  };
  fill();
  bench.addEventListener('change', (event) => {
    settings.ink = Number((event.target as HTMLInputElement).value);
    // Picking a colour means you want to drop it.
    $<HTMLInputElement>('input[name=tool][value=drop]').click();
  });
  store.on((change) => change === 'shelf' && fill());

  const wall = $('#wall');
  wall.insertAdjacentHTML('beforeend', SHELVES.map((shelf, s) => `<label class="shelf"><input type="radio" name="shelf" value="${s}">
<span class="row-of-jars">${shelf.jars.map((jar, j) => `<span class="standing" style="${pig(s, j)}">${jarSvg(j + s)}<span class="tag" aria-hidden="true">${jar.name}</span></span>`).join('')}</span>
<span class="board"><b>${shelf.name}</b><small>${shelf.jars.map((j) => j.name.toLowerCase()).join(', ')}</small></span></label>`).join(''));
  const check = () => ($<HTMLInputElement>(`input[value="${store.recipe.shelf}"]`, wall).checked = true);
  check();
  wall.addEventListener('change', (event) => store.setShelf(Number((event.target as HTMLInputElement).value)));
  store.on((change) => change === 'shelf' && check());

  for (const link of $$('#shop a[data-jar]')) {
    link.style.cssText = `--pig: var(--j${link.dataset.jar})`;
    link.insertAdjacentHTML('afterbegin', jarSvg(Number(link.dataset.jar)));
  }
}
