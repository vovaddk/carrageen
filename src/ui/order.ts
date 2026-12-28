import { encode } from '../core/codec';
import { rgb } from '../core/colour';
import { EDGES, edgeFor, MAX_QUANTITY, money, quote, sizeOf, ZONES, type EdgeId, type ZoneId } from '../core/price';
import { writePng } from '../core/png';
import { SHELVES } from '../core/shelves';
import type { Press } from '../gl/press';
import { $, $$, announce, fitCanvas, lazyDraw } from './dom';
import { store } from './store';

/** A short code that names the pattern. The same recipe always gets the same one. */
export function patternCode(link: string): string {
  let h = 2166136261;
  for (let i = 0; i < link.length; i++) h = Math.imul(h ^ link.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-6);
}

export function setUpOrder(press: Press): void {
  const form = $<HTMLFormElement>('#form');
  const edges = $('#edges');
  const zone = $<HTMLSelectElement>('#zone');
  const quantity = $<HTMLSelectElement>('#quantity');
  zone.innerHTML = Object.entries(ZONES).map(([id, z]) => `<option value="${id}">${z.name}</option>`).join('');
  edges.insertAdjacentHTML('beforeend', Object.entries(EDGES).map(([id, e]) => `<label data-edge="${id}"><input type="radio" name="edge" value="${id}"><span><b>${e.name}</b> <small>${e.about}</small></span><span class="extra"></span></label>`).join(''));

  const show = () => {
    const { order } = store;
    const size = sizeOf(order.size);
    const q = quote(order);
    for (const el of $$('[data-total]')) el.textContent = money(q.goods);
    $('[data-order-size]').textContent = `Order this ${size.name.toLowerCase()}`;
    for (const label of $$('[data-edge]', edges)) {
      const id = label.dataset.edge as EdgeId;
      const extra = size.edges[id];
      label.hidden = extra === undefined;
      $<HTMLInputElement>('input', label).checked = id === order.edge;
      $('.extra', label).textContent = extra ? `+ ${money(extra)}` : 'included';
    }
    zone.value = order.zone;
    quantity.value = String(order.quantity);
    const rows: [string, string][] = [[`${size.name}, ${EDGES[order.edge].name.toLowerCase()}`, money(q.first)]];
    if (q.more) rows.push([`${order.quantity - 1} more of the same, 15% off`, money(q.more)]);
    rows.push([`Delivery, ${ZONES[order.zone].name}`, q.delivery ? money(q.delivery) : 'free']);
    rows.push(['Total', money(q.total)]);
    $('#bill').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  };
  show();
  store.on((change) => change === 'order' && show());
  form.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name === 'edge') store.setOrder({ edge: edgeFor(store.order.size, input.value as EdgeId) });
    if (input.name === 'zone') store.setOrder({ zone: input.value as ZoneId });
    if (input.name === 'quantity') store.setOrder({ quantity: Math.min(MAX_QUANTITY, Number(input.value)) });
    if (/^(edge|zone|quantity|size)$/.test(input.name)) announce(`Total ${money(quote(store.order).total)}`);
  });

  /* The piece, laid flat with its edge. */
  const piece = $<HTMLCanvasElement>('#piece');
  const redraw = lazyDraw(piece, () => {
    const { size: id, edge } = store.order;
    const size = sizeOf(id);
    piece.style.aspectRatio = `${size.window[0]} / ${size.window[1]}`;
    piece.style.setProperty('--ratio', String(size.window[0] / size.window[1]));
    fitCanvas(piece, Math.min(1.5, devicePixelRatio));
    press.paint(piece, store.recipe, size.window[0]);
    const ctx = piece.getContext('2d')!;
    const { width, height } = piece;
    const perCm = width / size.cm[0];
    const hem = Math.max(2, perCm * (edge === 'rolled' ? 0.8 : 0.5));
    const ink = `rgb(${rgb(SHELVES[store.recipe.shelf]!.jars[1].hex).join(' ')})`;
    ctx.strokeStyle = ink;
    ctx.lineWidth = hem * 2;
    if (edge === 'fringe') {
      const deep = perCm * 5;
      ctx.globalCompositeOperation = 'destination-out';
      for (let y = 0; y < height; y += perCm * 1.4) {
        ctx.fillRect(0, y, deep, perCm * 0.8);
        ctx.fillRect(width - deep, y, deep, perCm * 0.8);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = ink;
      ctx.fillRect(deep, 0, width - deep * 2, hem);
      ctx.fillRect(deep, height - hem, width - deep * 2, hem);
    } else {
      ctx.strokeRect(0, 0, width, height);
      if (edge === 'rolled') {
        ctx.strokeStyle = 'rgb(255 255 255 / 0.32)';
        ctx.lineWidth = Math.max(1, hem * 0.35);
        ctx.setLineDash([perCm * 1.1, perCm * 0.5]);
        ctx.strokeRect(hem / 2, hem / 2, width - hem, height - hem);
        ctx.setLineDash([]);
      }
    }
  });
  new ResizeObserver(redraw).observe(piece);
  store.on(redraw);

  /* Checking the form: after the visitor leaves a field, or on submit. */
  const fields = $$<HTMLInputElement>('[data-error]', form);
  const mark = (input: HTMLInputElement, bad: boolean) => {
    input.setAttribute('aria-invalid', String(bad));
    if (bad) input.setAttribute('aria-describedby', input.dataset.error!);
    else input.removeAttribute('aria-describedby');
    input.closest('.field-row')!.classList.toggle('bad', bad);
  };
  const good = (input: HTMLInputElement) => {
    // A name made of spaces is not a name.
    input.setCustomValidity(input.required && !input.value.trim() ? 'empty' : '');
    return input.validity.valid;
  };
  for (const input of fields) {
    input.addEventListener('blur', () => {
      if (!input.value) return;
      const ok = good(input);
      mark(input, !ok);
      if (!ok) announce($(`#${input.dataset.error} span`).textContent!);
    });
    input.addEventListener('input', () => input.getAttribute('aria-invalid') === 'true' && good(input) && mark(input, false));
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const bad = fields.filter((input) => {
      const ok = good(input);
      mark(input, !ok);
      return !ok;
    });
    if (bad.length) return bad[0]!.focus();
    const size = sizeOf(store.order.size);
    const count = store.order.quantity;
    const code = encode(store.recipe);
    // The confirmation is a receipt: it keeps what was ordered, whatever happens on the page later.
    $('#done-bill').innerHTML = $('#bill').innerHTML;
    $('#done [data-copy]').dataset.copy = code;
    $('#done-text').textContent = `Pattern ${patternCode(code)}: ${count} × ${size.name.toLowerCase()} (${size.measure}) for ${fields[0]!.value.trim()}.`;
    form.hidden = true;
    $('#done').hidden = false;
    $('#done').focus();
  });
  $('#again').addEventListener('click', () => {
    form.hidden = false;
    $('#done').hidden = true;
    $('#name').focus();
  });

  setUpFiles(press);
}

function setUpFiles(press: Press): void {
  const note = $('#save-note');
  const bar = $<HTMLProgressElement>('#printing progress');
  const save = $<HTMLButtonElement>('#save');
  const savePrint = $<HTMLButtonElement>('#save-print');
  const stop = $<HTMLButtonElement>('#stop-print');
  let job: AbortController | null = null;
  const pixels = () => {
    const { cm } = sizeOf(store.order.size);
    return cm.map((side) => Math.round((side / 2.54) * 300)) as [number, number];
  };
  const describe = () => {
    const [w, h] = pixels();
    const f = (n: number) => n.toLocaleString('en-GB').replaceAll(',', '\u00a0');
    note.textContent = `Picture: 2\u00a0048 pixels wide. Print file: ${f(w)}\u00a0× ${f(h)} pixels, 300 dpi, worked out in strips on your own device.`;
  };
  describe();
  store.on((change) => change === 'order' && !job && describe());

  const lock = (on: boolean) => [save, savePrint].forEach((b) => b.setAttribute('aria-disabled', String(on)));
  const write = async (button: HTMLButtonElement, width: number, height: number, dpi: number, name: string) => {
    if (job) return;
    job = new AbortController();
    const { signal } = job;
    lock(true);
    $('#printing').hidden = false;
    bar.value = 0;
    const { recipe } = store;
    const [w, h] = sizeOf(store.order.size).window;
    try {
      const blob = await writePng({
        width, height, dpi, signal, stripRows: Math.max(16, Math.min(256, Math.floor(4_000_000 / width))),
        strip: (top, rows) => new Uint8Array(press.pixels(recipe, { x: -w / 2, y: -h / 2 + (top * w) / width, pixel: w / width }, width, rows, 4).buffer),
        onProgress: (done) => (bar.value = done),
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `carrageen-${patternCode(encode(recipe)).toLowerCase()}-${name}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      note.textContent = `Saved ${link.download}, ${(blob.size / 1e6).toFixed(1)} MB.`;
    } catch (error) {
      note.textContent = signal.aborted ? 'Cancelled, nothing was saved.' : 'The file could not be made. This device may be short of memory: try the smaller picture.';
      if (!signal.aborted) console.error(error);
    }
    announce(note.textContent!);
    job = null;
    lock(false);
    // The Cancel button is about to go; whoever stands on it returns to where they started.
    if (document.activeElement === stop) button.focus();
    $('#printing').hidden = true;
  };
  save.addEventListener('click', () => {
    const [w, h] = sizeOf(store.order.size).window;
    void write(save, 2048, Math.round((2048 * h) / w), 72, 'picture');
  });
  savePrint.addEventListener('click', () => void write(savePrint, ...pixels(), 300, 'print'));
  stop.addEventListener('click', () => job?.abort());
}
