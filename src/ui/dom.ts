export function $<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] => [...root.querySelectorAll<T>(selector)];

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = (): boolean => calm.matches;

let pending = 0;
/** Say it through the page's one live region, after the current keypress has been read out. */
export function announce(text: string): void {
  const region = $('#announcer');
  clearTimeout(pending);
  region.textContent = '';
  pending = window.setTimeout(() => (region.textContent = text), 120);
}

/** Calls back with true and false as the element comes and goes, tab switches included. */
export function whileVisible(element: Element, callback: (visible: boolean) => void): void {
  let near = false;
  let last = false;
  const tell = () => {
    const now = near && !document.hidden;
    if (now !== last) callback((last = now));
  };
  new IntersectionObserver((entries) => {
    near = entries.at(-1)!.isIntersecting;
    tell();
  }).observe(element);
  document.addEventListener('visibilitychange', tell);
}

/** Runs `draw` when the element is on screen and something changed; waits otherwise. */
export function lazyDraw(element: Element, draw: () => void): () => void {
  let visible = false;
  let dirty = true;
  let queued = false;
  const run = () => {
    if (!visible || !dirty || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!visible || !dirty) return;
      dirty = false;
      draw();
    });
  };
  whileVisible(element, (v) => {
    visible = v;
    run();
  });
  return () => {
    dirty = true;
    run();
  };
}

/** Match a canvas to its box on screen; true when the size changed. */
export function fitCanvas(canvas: HTMLCanvasElement, density = Math.min(2, devicePixelRatio)): boolean {
  const w = Math.max(1, Math.round(canvas.clientWidth * density));
  const h = Math.max(1, Math.round(canvas.clientHeight * density));
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}
