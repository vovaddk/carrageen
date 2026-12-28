import { mix, type Rgb } from '../core/colour';
import { MAX_OPS, partial, snap, type Op } from '../core/ops';
import { sizeOf } from '../core/price';
import { SHELVES } from '../core/shelves';
import { inksOf } from '../gl/press';
import { openTray, type TrayPainter } from '../gl/tray';
import type { View } from '../gl/marbler';
import { $, announce, reducedMotion, whileVisible } from './dom';
import { store } from './store';

export type Tool = 'drop' | 'line' | 'comb' | 'swirl';
type Spot = { x: number; y: number };

export const settings = {
  tool: 'drop' as Tool,
  ink: 2,
  /** One size per tool, in pattern units. */
  size: { drop: 0.07, line: 0.05, comb: 0.09, swirl: 0.2 } as Record<Tool, number>,
  sway: false,
};

const TAP = 7; // pixels of movement that still count as a tap
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** The operation a stroke from `a` to `b` stands for, or null when it is too short to matter. */
export function strokeOp(a: Spot, b: Spot): Op | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const size = settings.size[settings.tool];
  if (settings.tool === 'drop') return snap({ kind: 'drop', ...a, radius: size, ink: settings.ink });
  if (length < 0.004) return null;
  const angle = Math.atan2(dy, dx);
  if (settings.tool === 'line') return snap({ kind: 'line', ...a, angle, pull: length, width: size });
  if (settings.tool === 'swirl') return snap({ kind: 'swirl', ...a, radius: size, twist: Math.max(-14, Math.min(14, (dx < 0 ? -9 : 9) * length)) });
  const wave = settings.sway ? { wave: size * 0.28, wavelength: size * 2.2 } : { wave: 0, wavelength: 1 };
  return snap({ kind: 'comb', ...a, angle, pull: length, spacing: size, width: size * 0.3, ...wave });
}

export class Bath {
  readonly #tray = $('#tray');
  readonly #cursor = $('#cursor');
  readonly #thread = $<SVGSVGElement>('#thread');
  #painter: TrayPainter;
  #view: View = { x: -0.5, y: -0.5, pixel: 0.001 };
  #unit = 600; // screen pixels in one pattern unit
  #centre: Spot = { x: 0, y: 0 }; // where the middle of the silk sits in the tray, in screen pixels
  #quality = 1;
  #visible = false;
  #frame = 0;
  #stale = true;

  /** Operations on show; during a performance this runs behind the store. */
  #shown: readonly Op[] = [];
  #live: Op | null = null;
  #play: { ops: readonly Op[]; ends: number[]; start: number; done: number } | null = null;
  #fade: { from: Rgb[]; to: Rgb[]; start: number } | null = null;
  #inks = inksOf(store.recipe.shelf);

  #start: Spot | null = null;
  #waiting = false; // the start of a stroke is set by a tap or a key; the end is still to come
  #pressed: { id: number; at: Spot; x: number; y: number; time: number } | null = null;
  #hand: Spot = { x: 0, y: 0 };
  #slow = 0;
  #asked = 0;

  onPerformance: (playing: boolean) => void = () => {};

  constructor(software: boolean) {
    this.#painter = openTray($<HTMLCanvasElement>('#water'), () => {
      this.#stale = true;
      this.#wake();
    }, software);
    document.documentElement.dataset.painter = this.#painter.kind;
    this.#painter.setInks(this.#inks);
    const boxes = new ResizeObserver(() => this.layout());
    for (const box of [this.#tray, $('#label'), $('#bench')]) boxes.observe(box);
    // Moved to a screen with other pixels, or zoomed.
    const watchPixels = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
      this.layout();
      watchPixels();
    }, { once: true });
    watchPixels();
    whileVisible(this.#tray, (visible) => {
      this.#visible = visible;
      if (visible) this.#wake();
    });
    this.#listen();
    store.on((change) => {
      if (change === 'recipe' && !this.#play) this.#showStore();
      if (change === 'shelf') this.#repaint();
      if (change === 'order') this.layout();
    });
  }

  get playing(): boolean {
    return this.#play !== null;
  }

  /* ---------- where things are ---------- */

  layout(): void {
    const canvas = $<HTMLCanvasElement>('#water');
    const width = this.#tray.clientWidth;
    const height = this.#tray.clientHeight;
    if (!width || !height) return;
    $('#bath').style.setProperty('--counter', `${$('#bath .counter').offsetHeight}px`);
    // The label and the jars cover part of the tray; the silk goes in what is left.
    const tray = this.#tray.getBoundingClientRect();
    const label = $('#label').getBoundingClientRect();
    const bench = $('#bench').getBoundingClientRect();
    const beside = label.width < width * 0.6;
    const left = beside ? label.right - tray.left + 12 : 0;
    const top = beside ? 0 : label.bottom - tray.top;
    const bottom = Math.max(0, tray.bottom - Math.min(bench.top, $('#jars').getBoundingClientRect().top));
    const free = { w: width - left - 24, h: height - top - bottom - 24 };
    const size = sizeOf(store.order.size);
    this.#unit = Math.max(120, Math.min(free.w / size.window[0], free.h / Math.max(size.window[1], beside ? 0.8 : 1)));
    this.#centre = { x: left + free.w / 2 + (beside ? 0 : 12), y: top + free.h / 2 + 12 };

    const marks = $('#marks');
    marks.style.width = `${size.window[0] * this.#unit}px`;
    marks.style.height = `${size.window[1] * this.#unit}px`;
    marks.style.left = `${this.#centre.x}px`;
    marks.style.top = `${this.#centre.y}px`;

    let density = Math.min(2, devicePixelRatio) * this.#quality;
    if (this.#painter.kind === 'software') density = 420 / Math.max(width, height);
    const w = Math.max(1, Math.round(width * density));
    const h = Math.max(1, Math.round(height * density));
    if (canvas.width !== w || canvas.height !== h || this.#stale) {
      canvas.width = w;
      canvas.height = h;
      this.#painter.resize(w, h);
    }
    const pixel = width / w / this.#unit;
    this.#view = { x: -this.#centre.x / this.#unit, y: -this.#centre.y / this.#unit, pixel };
    this.#painter.setView(this.#view);
    this.#stale = true;
    this.#placeCursor();
    // Drawn now, not next frame: a resized canvas is blank until something is.
    if (this.#visible) this.#paint(performance.now());
    this.#wake();
  }

  #toPattern(event: PointerEvent): Spot {
    const box = this.#tray.getBoundingClientRect();
    return { x: (event.clientX - box.left - this.#centre.x) / this.#unit, y: (event.clientY - box.top - this.#centre.y) / this.#unit };
  }

  #toScreen(spot: Spot): Spot {
    return { x: this.#centre.x + spot.x * this.#unit, y: this.#centre.y + spot.y * this.#unit };
  }

  /* ---------- drawing ---------- */

  #wake(): void {
    if (!this.#visible || this.#frame) return;
    this.#asked = performance.now();
    this.#frame = requestAnimationFrame((now) => this.#tick(now));
    this.#tray.dataset.still = 'false';
  }

  #tick(now: number): void {
    this.#frame = 0;
    if (!this.#visible) return;
    this.#watchSpeed();
    if (this.#paint(now)) this.#wake();
    else this.#tray.dataset.still = 'true';
  }

  /** One frame. Returns true while there is more to do. */
  #paint(now: number): boolean {
    if (this.#painter.lost) return false;
    if (this.#fade) {
      const t = Math.min(1, (now - this.#fade.start) / 550);
      this.#inks = this.#fade.to.map((to, i) => mix(this.#fade!.from[i]!, to, easeOut(t)));
      this.#painter.setInks(this.#inks);
      this.#stale = true;
      if (t === 1) this.#fade = null;
    }
    // A finger that rests on the bath means it; one that moves on was scrolling.
    if (this.#play && this.#pressed && now - this.#pressed.time > 350) this.#takeOver();
    if (this.#play) {
      this.#perform(now);
      return true;
    }
    if (this.#pressed && settings.tool === 'drop') {
      // A drop grows for as long as it is held.
      const held = Math.max(0, now - this.#pressed.time - 180) / 1000;
      const radius = Math.min(0.45, settings.size.drop * (1 + held * 1.6));
      this.#live = snap({ kind: 'drop', ...this.#pressed.at, radius, ink: settings.ink });
      this.#painter.preview(this.#shown, this.#live);
      return true;
    }
    if (this.#live) {
      this.#painter.preview(this.#shown, this.#live);
      this.#stale = false;
      return this.#fade !== null;
    }
    if (this.#stale) {
      this.#painter.show(this.#shown);
      this.#stale = false;
      return true;
    }
    return this.#painter.refine() || this.#fade !== null;
  }

  /**
   * Slow frames in a row mean the card is struggling: draw fewer pixels rather than stutter.
   * The wait is measured from the moment a frame is asked for, so a hand that rests is not a slow card.
   */
  #watchSpeed(): void {
    const wait = performance.now() - this.#asked;
    const busy = this.#play || this.#live;
    if (busy && this.#painter.kind === 'webgl') this.#slow = wait > 40 ? this.#slow + 1 : Math.max(0, this.#slow - 1);
    if (this.#slow > 8 && this.#quality > 0.4) {
      this.#slow = 0;
      this.#quality *= 0.72;
      this.layout();
    }
  }

  #showStore(): void {
    this.#shown = store.recipe.ops;
    this.#live = null;
    this.#stale = true;
    this.#wake();
  }

  #repaint(): void {
    const to = inksOf(store.recipe.shelf);
    if (reducedMotion() || !this.#visible) {
      this.#fade = null;
      this.#inks = to;
      this.#painter.setInks(to);
      this.#stale = true;
    } else {
      this.#fade = { from: this.#inks, to, start: performance.now() };
    }
    this.#wake();
  }

  /* ---------- a pattern that makes itself ---------- */

  /** Play the store's recipe from an empty bath in about `seconds`. */
  perform(seconds: number): void {
    const ops = store.recipe.ops;
    this.cancel();
    if (reducedMotion() || !ops.length) {
      this.#play = null;
      this.#showStore();
      return;
    }
    let total = 0;
    const ends = ops.map((op) => (total += op.kind === 'drop' ? 1 : 11));
    this.#shown = [];
    this.#play = { ops, ends: ends.map((e) => (e / total) * seconds * 1000), start: performance.now(), done: 0 };
    this.onPerformance(true);
    this.#wake();
  }

  #perform(now: number): void {
    const play = this.#play!;
    const time = now - play.start;
    let done = play.done;
    while (done < play.ops.length && time >= play.ends[done]!) done++;
    if (done !== play.done) {
      play.done = done;
      this.#shown = play.ops.slice(0, done);
    }
    const next = play.ops[done];
    if (!next) {
      this.#endPlay();
      this.#showStore();
      return;
    }
    const from = done ? play.ends[done - 1]! : 0;
    this.#live = partial(next, easeOut(Math.max(0, Math.min(1, (time - from) / (play.ends[done]! - from)))));
    this.#painter.preview(this.#shown, this.#live);
  }

  #endPlay(): void {
    this.#play = null;
    this.#live = null;
    this.onPerformance(false);
  }

  /** Show the finished pattern now, whether or not it was being performed. */
  finish(): void {
    if (this.#play) this.#endPlay();
    this.#showStore();
  }

  /** The visitor steps in: keep what is on the bath now and stop there. */
  #takeOver(): void {
    if (!this.#play) return;
    const ops = this.#live ? [...this.#shown, snap(this.#live)] : this.#shown;
    this.#endPlay();
    store.cut(ops);
  }

  /* ---------- the visitor's hand ---------- */

  cancel(): void {
    this.#start = null;
    this.#waiting = false;
    this.#pressed = null;
    this.#live = null;
    this.#stale = true;
    this.#drawThread(null, null);
    this.#wake();
  }

  /** Add the stroke to the recipe; false when nothing was added. */
  #commit(op: Op | null): boolean {
    this.#start = null;
    this.#waiting = false;
    this.#pressed = null;
    this.#live = null;
    this.#drawThread(null, null);
    if (!op) {
      this.#stale = true;
      this.#wake();
      return false;
    }
    if (store.recipe.ops.length >= MAX_OPS) {
      this.#tray.dispatchEvent(new CustomEvent('full', { bubbles: true }));
      this.#stale = true;
      this.#wake();
      return false;
    }
    store.add(op);
    return true;
  }

  #listen(): void {
    const tray = this.#tray;
    tray.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.#pressed) return;
      // With the drop tool a finger may only be scrolling past, so the performance goes on until it lifts or rests.
      if (event.pointerType !== 'touch' || settings.tool !== 'drop') this.#takeOver();
      tray.classList.remove('by-key');
      const at = this.#toPattern(event);
      this.#hand = at;
      this.#pressed = { id: event.pointerId, at, x: event.clientX, y: event.clientY, time: performance.now() };
      tray.setPointerCapture(event.pointerId);
      if (settings.tool !== 'drop' && !this.#waiting) this.#start = at;
      this.#wake();
    });
    tray.addEventListener('pointermove', (event) => {
      const at = this.#toPattern(event);
      if (this.#pressed ? event.pointerId !== this.#pressed.id : !this.#waiting) return;
      this.#hand = at;
      if (settings.tool === 'drop' || !this.#start) return;
      this.#live = strokeOp(this.#start, at);
      this.#drawThread(this.#start, at);
      this.#wake();
    });
    tray.addEventListener('pointerup', (event) => {
      const pressed = this.#pressed;
      if (!pressed || pressed.id !== event.pointerId) return;
      this.#takeOver();
      const at = this.#toPattern(event);
      const tapped = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < TAP;
      if (settings.tool === 'drop') {
        this.#commit(this.#live ?? strokeOp(pressed.at, pressed.at));
      } else if (this.#waiting) {
        this.#commit(strokeOp(this.#start!, at));
      } else if (tapped) {
        // No drag needed: a tap sets the start, the next tap sets the end.
        this.#pressed = null;
        this.#live = null;
        this.#waiting = true;
        this.#drawThread(this.#start, this.#start);
        announce('Start of the stroke is set. Tap where it should end.');
      } else {
        this.#commit(strokeOp(this.#start!, at));
      }
    });
    tray.addEventListener('pointercancel', () => this.cancel());
    tray.addEventListener('contextmenu', (event) => event.preventDefault());
    tray.addEventListener('blur', () => tray.classList.remove('by-key'));
    tray.addEventListener('keydown', (event) => this.#key(event));
  }

  #key(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 0.01 : 0.05;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) {
      const limit = sizeOf(store.order.size).window.map((w) => w / 2 + 0.05) as [number, number];
      const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
      this.#hand = { x: clamp(this.#hand.x + move[0], limit[0]), y: clamp(this.#hand.y + move[1], limit[1]) };
      if (this.#waiting && this.#start) {
        this.#live = strokeOp(this.#start, this.#hand);
        this.#drawThread(this.#start, this.#hand);
        this.#wake();
      }
    } else if (event.key === ' ' || event.key === 'Enter') {
      if (event.repeat) return event.preventDefault();
      this.#takeOver();
      if (settings.tool === 'drop') {
        const made = this.#commit(strokeOp(this.#hand, this.#hand));
        if (made) announce(`${SHELVES[store.recipe.shelf]!.jars[settings.ink]!.name} drop, ${this.#where()}. Step ${store.recipe.ops.length} of ${MAX_OPS}.`);
      } else if (this.#waiting) {
        const op = strokeOp(this.#start!, this.#hand);
        const made = this.#commit(op);
        if (made) announce(`Stroke made. Step ${store.recipe.ops.length} of ${MAX_OPS}.`);
        else if (!op) announce('Too short, nothing moved.');
      } else {
        this.#start = { ...this.#hand };
        this.#waiting = true;
        this.#drawThread(this.#start, this.#start);
        announce(`Stroke starts ${this.#where()}. Move with the arrow keys, then press Space again. Escape cancels.`);
      }
    } else if (event.key === 'Escape' && this.#play) {
      this.finish();
      announce('The pattern is finished.');
    } else if (event.key === 'Escape' && (this.#waiting || this.#live)) {
      this.cancel();
      announce('Stroke cancelled.');
    } else {
      return;
    }
    event.preventDefault();
    this.#tray.classList.add('by-key');
    this.#placeCursor();
  }

  #where(): string {
    const { x, y } = this.#hand;
    const row = y < -0.17 ? 'top' : y > 0.17 ? 'bottom' : 'middle';
    const column = x < -0.17 ? 'left' : x > 0.17 ? 'right' : 'centre';
    return row === 'middle' && column === 'centre' ? 'in the centre' : `at the ${row} ${column}`;
  }

  #placeCursor(): void {
    const at = this.#toScreen(this.#hand);
    this.#cursor.style.translate = `${at.x}px ${at.y}px`;
  }

  /** The guide: a stroke runs the whole length of the tray, so the line does too. */
  #drawThread(a: Spot | null, b: Spot | null): void {
    this.#thread.toggleAttribute('hidden', !a);
    if (!a || !b) return;
    const from = this.#toScreen(a);
    const to = this.#toScreen(b);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const reach = length > 2 && settings.tool !== 'swirl' ? 4000 / length : 0;
    const [guide, pull] = this.#thread.querySelectorAll('line') as unknown as [SVGLineElement, SVGLineElement];
    const set = (line: SVGLineElement, x1: number, y1: number, x2: number, y2: number) => {
      for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(k, String(v));
    };
    set(guide, from.x - (to.x - from.x) * reach, from.y - (to.y - from.y) * reach, to.x + (to.x - from.x) * reach, to.y + (to.y - from.y) * reach);
    set(pull, from.x, from.y, to.x, to.y);
    const ring = this.#thread.querySelector('circle')!;
    ring.setAttribute('cx', String(from.x));
    ring.setAttribute('cy', String(from.y));
    ring.setAttribute('r', String(settings.tool === 'swirl' ? settings.size.swirl * this.#unit : 7));
  }
}
