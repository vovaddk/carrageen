import { onSilk, rgb } from '../core/colour';
import { inkAt } from '../core/marble';
import { SHELVES } from '../core/shelves';
import { sizeOf } from '../core/price';
import type { Press } from '../gl/press';
import { $, fitCanvas, lazyDraw } from './dom';
import { store } from './store';

/** Smallest dot the print can hold, in centimetres. */
const DOT = 0.03;
/** Distance between two ribs of the twill. */
const RIB = 0.022;

/** A spot with several colours close together, so there is something to see at every zoom. */
function busySpot(): { x: number; y: number } {
  const { ops } = store.recipe;
  let best = { x: 0, y: 0 };
  let most = 0;
  for (let i = 0; i < 90; i++) {
    const x = ((i * 0.618034) % 1) * 0.6 - 0.3;
    const y = ((i * 0.414214) % 1) * 0.3 - 0.15;
    let score = 0;
    for (const r of [0.06, 0.015, 0.004]) {
      const seen = new Set<number>();
      for (let a = 0; a < 6; a++) seen.add(inkAt(x + r * Math.cos(a), y + r * Math.sin(a), ops));
      score += seen.size;
    }
    if (score > most) [best, most] = [{ x, y }, score];
  }
  return best;
}

export function setUpLens(press: Press): void {
  const canvas = $<HTMLCanvasElement>('#lens');
  const zoom = $<HTMLInputElement>('#zoom');
  const out = $<HTMLOutputElement>('#zoom-out');
  const weave = document.createElement('canvas');
  let spot = { x: 0, y: 0 };
  let known: unknown = null;

  const draw = () => {
    fitCanvas(canvas, Math.min(1.5, devicePixelRatio));
    const size = canvas.width;
    const cm = sizeOf(store.order.size).cm[0] / sizeOf(store.order.size).window[0]; // one pattern unit
    // From the whole width down to 6 mm, evenly to the eye.
    const across = Math.min(cm, 90) * (0.6 / Math.min(cm, 90)) ** (Number(zoom.value) / 100);
    const text = across >= 10 ? `${Math.round(across)} cm across` : `${(across * 10).toFixed(across < 1 ? 1 : 0)} mm across`;
    out.value = text;
    zoom.setAttribute('aria-valuetext', text);
    if (known !== store.recipe.ops) {
      known = store.recipe.ops;
      spot = busySpot();
    }
    // Slide to the busy spot as the view narrows, so the whole piece is centred.
    const t = Math.min(1, 1.15 * (1 - across / cm));
    const x = spot.x * t;
    const y = spot.y * t;
    press.paint(canvas, store.recipe, across / cm, x, y, 4);

    const ctx = canvas.getContext('2d')!;
    const half = Math.floor(size / 2);
    const dots = Math.max(8, Math.min(size, Math.round(across / DOT)));
    weave.width = weave.height = dots;
    press.paint(weave, store.recipe, across / cm, x, y, 4);
    const print = weave.getContext('2d')!;
    const image = print.getImageData(0, 0, dots, dots);
    for (let i = 0; i < image.data.length; i += 4) {
      const [r, g, b] = onSilk([image.data[i]!, image.data[i + 1]!, image.data[i + 2]!]);
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
    }
    print.putImageData(image, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(half, 0, size - half, size);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(weave, 0, 0, size, size);
    const rib = (RIB / across) * size * Math.SQRT2;
    if (rib > 3) {
      const strength = Math.min(1, (rib - 3) / 5);
      ctx.lineCap = 'butt';
      for (const [offset, colour] of [[0, `rgb(0 0 0 / ${0.2 * strength})`], [0.45, `rgb(255 255 255 / ${0.16 * strength})`]] as const) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = rib * 0.34;
        ctx.beginPath();
        for (let d = half - size; d < size * 2; d += rib) {
          ctx.moveTo(d + offset * rib, size);
          ctx.lineTo(d + offset * rib + size, 0);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.fillStyle = `rgb(${rgb(SHELVES[store.recipe.shelf]!.jars[5].hex).join(' ')})`;
    ctx.fillRect(half - 1, 0, 3, size);
  };
  const redraw = lazyDraw(canvas, draw);
  zoom.addEventListener('input', redraw);
  new ResizeObserver(redraw).observe(canvas);
  store.on(redraw);
}
