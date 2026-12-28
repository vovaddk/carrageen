import { edgeFor, money, SIZES, type SizeId } from '../core/price';
import { ClothView } from '../cloth/view';
import { Press } from '../gl/press';
import { $, $$, announce, fitCanvas, lazyDraw, reducedMotion, whileVisible } from './dom';
import { store } from './store';

/** The same three sizes are offered next to the cloth and in the order form. */
export function setUpSizes(): void {
  for (const group of $$('[data-sizes]')) {
    const name = group.dataset.sizes!;
    group.insertAdjacentHTML('beforeend', SIZES.map((s) => `<label class="swing"><input type="radio" name="${name}" value="${s.id}"><b>${s.name}</b><span>${s.measure}</span><span>${money(s.price)}</span></label>`).join(''));
    group.addEventListener('change', (event) => {
      const size = (event.target as HTMLInputElement).value as SizeId;
      store.setOrder({ size, edge: edgeFor(size, store.order.edge) });
    });
  }
  const check = () => $$<HTMLInputElement>('[data-sizes] input').forEach((i) => (i.checked = i.value === store.order.size));
  check();
  store.on((change) => change === 'order' && check());
}

export function setUpCloth(press: Press, software: boolean): void {
  const canvas = $<HTMLCanvasElement>('#cloth');
  const rail = canvas.parentElement!;
  const breeze = $<HTMLButtonElement>('#breeze');
  let view: ClothView;
  try {
    if (software) throw new Error('drawing without WebGL');
    view = new ClothView(canvas, store.order.size, () => {
      stale = true;
      wake();
    });
  } catch {
    flatCloth(press);
    return;
  }

  let visible = false;
  let frame = 0;
  let last = 0;
  let stale = true;
  let calm = 0;

  const tick = (now: number) => {
    frame = 0;
    if (!visible || view.lost) return;
    if (stale) {
      stale = false;
      view.setSize(store.order.size);
      view.edge = store.order.edge;
      view.print(store.recipe);
      view.frame();
    }
    view.cloth.advance(last ? (now - last) / 1000 : 1 / 60);
    last = now;
    view.draw();
    // Once it hangs still there is nothing to draw until someone touches it.
    calm = view.cloth.motion < 4e-6 && view.cloth.held < 0 && !view.cloth.breeze ? calm + 1 : 0;
    canvas.dataset.still = String(calm > 10);
    if (calm <= 10) wake();
  };
  const wake = () => {
    if (visible && !frame) frame = requestAnimationFrame(tick);
  };
  const stir = () => {
    calm = 0;
    if (!frame) last = 0;
    wake();
  };

  const resize = () => {
    if (!fitCanvas(canvas)) return;
    view.frame();
    if (visible && !stale) view.draw();
    stir();
  };
  new ResizeObserver(resize).observe(canvas);
  whileVisible(rail, (now) => {
    visible = now;
    last = 0;
    if (now) stir();
  });
  store.on(() => {
    stale = true;
    rail.dataset.size = store.order.size;
    stir();
  });
  rail.dataset.size = store.order.size;

  const setBreeze = (on: boolean) => {
    view.cloth.breeze = on ? 1 : 0;
    breeze.setAttribute('aria-pressed', String(on));
    stir();
  };
  setBreeze(!reducedMotion());
  breeze.addEventListener('click', () => setBreeze(breeze.getAttribute('aria-pressed') !== 'true'));
  store.on(() => queueMicrotask(() => (view.cloth.breeze = breeze.getAttribute('aria-pressed') === 'true' ? 1 : 0)));
  $('#shake').addEventListener('click', () => {
    view.cloth.shake();
    stir();
    announce('The silk swings and settles.');
  });

  const place = (event: PointerEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  let hand = -1; // the pointer that holds the cloth
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || hand >= 0) return;
    const point = view.pick(...place(event));
    if (point < 0) return;
    hand = event.pointerId;
    canvas.setPointerCapture(hand);
    view.cloth.grab(point);
    canvas.classList.add('held');
    stir();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== hand || view.cloth.held < 0) return;
    const [x, y] = view.unproject(...place(event), 0.12);
    view.cloth.moveHand(x, y, 0.12);
    stir();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, (event) => {
      if (event.pointerId !== hand) return;
      hand = -1;
      view.cloth.release();
      canvas.classList.remove('held');
      stir();
    });
  }
  // On a phone a finger on the silk holds it; a finger beside it scrolls the page.
  canvas.addEventListener('touchstart', (event) => {
    const touch = event.touches[0]!;
    const box = canvas.getBoundingClientRect();
    if (view.pick(touch.clientX - box.left, touch.clientY - box.top) >= 0) event.preventDefault();
  }, { passive: false });
}

/** Without WebGL the piece hangs flat. */
function flatCloth(press: Press): void {
  const canvas = $<HTMLCanvasElement>('#cloth');
  canvas.parentElement!.classList.add('flat');
  $('#breeze').hidden = true;
  $('#shake').hidden = true;
  $('#silk-title').textContent = 'Your pattern on silk';
  $('.silk-text p').textContent = 'This browser cannot draw the moving cloth, so here is the piece laid flat. It is the same pattern as in the bath.';
  const redraw = lazyDraw(canvas, () => {
    const size = SIZES.find((s) => s.id === store.order.size)!;
    canvas.style.aspectRatio = `${size.window[0]} / ${size.window[1]}`;
    canvas.width = 300;
    canvas.height = Math.round((300 * size.window[1]) / size.window[0]);
    press.paint(canvas, store.recipe, size.window[0]);
  });
  store.on(redraw);
}
