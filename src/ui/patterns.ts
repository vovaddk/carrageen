import { partial, type Op } from '../core/ops';
import { TRADITIONS, type Tradition } from '../core/recipes';
import type { Press } from '../gl/press';
import { $, $$, lazyDraw, reducedMotion, whileVisible } from './dom';
import { store } from './store';

/** Four sheets on the drying line. Each can be walked through step by step. */
export function setUpPatterns(press: Press, software: boolean, load: (t: Tradition) => void): void {
  const line = $('#line');
  for (const tradition of TRADITIONS) {
    const last = tradition.steps.length - 1;
    line.insertAdjacentHTML('beforeend', `<article class="sheet sheet--${tradition.id}">
<div class="hung"><canvas role="img" aria-label="${tradition.name} pattern"></canvas></div>
<div class="about paper"><h3>${tradition.name}</h3><p>${tradition.about}</p>
<fieldset class="walk"><legend>Steps</legend>${tradition.steps.map((s, i) => `<label><input type="radio" name="walk-${tradition.id}" value="${i}"${i === last ? ' checked' : ''}><span>${s.name}</span></label>`).join('')}</fieldset>
<p class="note">${tradition.steps[last]!.note}</p>
<button type="button" class="lid">Take ${tradition.name} to the bath</button></div></article>`);
    const sheet = line.lastElementChild as HTMLElement;
    const canvas = $<HTMLCanvasElement>('canvas', sheet);
    const until = (step: number): Op[] => tradition.steps.slice(0, step + 1).flatMap((s) => s.ops);
    let step = last;
    let run = 0;
    let visible = false;
    whileVisible(canvas, (now) => (visible = now));

    const paint = (ops: readonly Op[], samples: number) => {
      const density = software ? 0.3 : Math.min(1.5, devicePixelRatio);
      const w = Math.max(1, Math.round(canvas.clientWidth * density));
      const h = Math.max(1, Math.round(canvas.clientHeight * density));
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      press.paint(canvas, { shelf: store.recipe.shelf, ops }, Math.max(1, canvas.clientWidth / 620), 0, 0, samples);
    };
    const redraw = lazyDraw(canvas, () => paint(until(step), 4));
    new ResizeObserver(redraw).observe(canvas);
    store.on((change) => change === 'shelf' && redraw());

    sheet.addEventListener('change', (event) => {
      const from = step;
      step = Number((event.target as HTMLInputElement).value);
      $('.note', sheet).textContent = tradition.steps[step]!.note;
      cancelAnimationFrame(run);
      if (step <= from || reducedMotion() || software) return redraw();
      // Going forward, the moves in between are made one after another.
      const before = until(from);
      const moves = until(step).slice(before.length);
      const time = Math.min(1600, moves.length > 6 ? 1300 : moves.length * 750);
      const start = performance.now();
      const frame = (now: number) => {
        // Scrolled away: skip to the end, to be drawn when the sheet is back.
        if (!visible) return redraw();
        const at = Math.min(1, (now - start) / time) * moves.length;
        const done = Math.floor(at);
        if (done >= moves.length) return paint(until(step), 4);
        const t = 1 - (1 - (at - done)) ** 3;
        paint([...before, ...moves.slice(0, done), partial(moves[done]!, t)], 1);
        run = requestAnimationFrame(frame);
      };
      run = requestAnimationFrame(frame);
    });
    $('.lid', sheet).addEventListener('click', () => load(tradition));
  }

  const ready = $('#ready');
  ready.innerHTML = TRADITIONS.map((t) => `<li><button type="button" data-ready="${t.id}">${t.name}</button></li>`).join('') + '<li><button type="button" data-ready="chance">Surprise me</button></li>';
  for (const button of $$<HTMLButtonElement>('[data-ready]', ready)) {
    const tradition = TRADITIONS.find((t) => t.id === button.dataset.ready);
    if (tradition) button.addEventListener('click', () => load(tradition));
  }
}
