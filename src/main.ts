import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/onest/wght.css';
import { decode, encode } from './core/codec';
import { MAX_OPS } from './core/ops';
import { allOps, chance, OPENING, type Tradition } from './core/recipes';
import { Press } from './gl/press';
import { Bath, settings, type Tool } from './ui/bath';
import { $, $$, announce } from './ui/dom';
import { fillIcons } from './ui/icons';
import { setUpJars } from './ui/jars';
import { setUpLens } from './ui/lens';
import { setUpOrder } from './ui/order';
import { setUpPatterns } from './ui/patterns';
import { setUpCloth, setUpSizes } from './ui/silk';
import { store } from './ui/store';
import { combEdges, paintPage } from './ui/theme';

const params = new URLSearchParams(location.search);
/** `?plain` draws everything without WebGL: useful for checking the fallback by hand. */
const software = params.has('plain') || !document.createElement('canvas').getContext('webgl2');
const LAST = 'carrageen.last';

/* ---------- what is in the bath to begin with ---------- */

const shared = params.get('p');
const opened = shared === null ? null : decode(shared);
store.open(opened?.ok ? opened.recipe : { shelf: 0, ops: OPENING });

fillIcons();
paintPage();
combEdges();
setUpJars();
setUpSizes();

const press = new Press(software);
const bath = new Bath(software);

/* ---------- notices ---------- */

const notice = $('#notice');
function tell(text: string, action?: { name: string; run: () => void }): void {
  $('p', notice).textContent = text;
  const act = $<HTMLButtonElement>('#notice-act');
  act.hidden = !action;
  if (action) {
    act.textContent = action.name;
    act.onclick = () => {
      notice.hidden = true;
      action.run();
    };
  }
  notice.hidden = false;
  announce(text);
}
$('#notice-close').addEventListener('click', () => {
  notice.hidden = true;
  $('#tray').focus({ preventScroll: true });
});

/* ---------- the pattern is never lost: it lives in the address and in this browser ---------- */

const link = (code = encode(store.recipe)) => {
  const url = new URL(location.href);
  url.search = params.has('plain') ? '?plain' : '';
  url.searchParams.set('p', code);
  url.hash = '';
  return url;
};
let saving = 0;
function remember(): void {
  if (!store.touched) return;
  clearTimeout(saving);
  // Browsers limit how often the address may change, so wait for a pause.
  saving = window.setTimeout(() => {
    const url = link();
    url.hash = location.hash;
    history.replaceState(null, '', url);
    try {
      localStorage.setItem(LAST, encode(store.recipe));
    } catch {
      // Private windows may refuse; the address still holds the pattern.
    }
  }, 350);
}

let last: string | null = null;
try {
  last = localStorage.getItem(LAST);
} catch {
  last = null;
}

if (opened && !opened.ok) {
  tell(opened.reason === 'version'
    ? 'This link was made by a newer version of the bath, so its pattern cannot be opened here. A fresh bath is ready instead.'
    : 'This link was cut short or changed on the way, so its pattern cannot be rebuilt. A fresh bath is ready instead.');
} else if (opened?.ok) {
  tell('This pattern came with the link. Undo takes it apart move by move.');
} else if (last) {
  const kept = decode(last);
  if (kept.ok && kept.recipe.ops.length) tell('Your last pattern is still here.', { name: 'Bring it back', run: () => {
    bath.cancel();
    store.open(kept.recipe);
    store.touched = true;
    bath.finish();
    $('#tray').focus({ preventScroll: true });
  } });
}

/* ---------- tools ---------- */

const TOOLS: Record<Tool, { name: string; hint: string; range: [number, number] }> = {
  drop: { name: 'Drop size', hint: 'Tap the bath. Hold for a bigger drop.', range: [0.02, 0.2] },
  line: { name: 'Pull width', hint: 'Drag, or tap the start and then the end.', range: [0.012, 0.2] },
  comb: { name: 'Tooth gap', hint: 'Drag the way the comb should go.', range: [0.024, 0.3] },
  swirl: { name: 'Swirl size', hint: 'Press the centre, drag left or right to turn.', range: [0.06, 0.6] },
};
const slider = $<HTMLInputElement>('#size');
const sway = $<HTMLInputElement>('#sway');

function showTool(): void {
  const { name, hint, range: [low, high] } = TOOLS[settings.tool];
  $('#size-name').textContent = name;
  $('#hint').textContent = hint;
  slider.value = String(Math.round((Math.log(settings.size[settings.tool] / low) / Math.log(high / low)) * 100));
  $('.sway').hidden = settings.tool !== 'comb';
  $('#tray').dataset.tool = settings.tool;
}
$('#tools').addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.name !== 'tool') return;
  settings.tool = input.value as Tool;
  if (!bath.playing) bath.cancel();
  showTool();
});
slider.addEventListener('input', () => {
  const [low, high] = TOOLS[settings.tool].range;
  settings.size[settings.tool] = low * (high / low) ** (Number(slider.value) / 100);
});
sway.addEventListener('change', () => (settings.sway = sway.checked));
showTool();

/* ---------- undo, start over, ready recipes ---------- */

const undo = $<HTMLButtonElement>('#undo');
const redo = $<HTMLButtonElement>('#redo');
const clear = $<HTMLButtonElement>('#clear');

function showSteps(): void {
  const count = store.recipe.ops.length;
  // aria-disabled keeps the button focusable, so the keyboard does not lose its place at the last step.
  undo.setAttribute('aria-disabled', String(!store.history.canUndo));
  redo.setAttribute('aria-disabled', String(!store.history.canRedo));
  clear.setAttribute('aria-disabled', String(count === 0));
  $('#count').textContent = `${count} of ${MAX_OPS} moves`;
}
store.on((change) => {
  if (change === 'shelf') paintPage();
  if (change === 'recipe') {
    showSteps();
    remember();
  }
});
showSteps();

function step(back: boolean): void {
  bath.finish();
  bath.cancel();
  announce(store.step(back) ? `${back ? 'Undone' : 'Redone'}. ${store.recipe.ops.length} moves left.` : `Nothing to ${back ? 'undo' : 'redo'}.`);
}
undo.addEventListener('click', () => step(true));
redo.addEventListener('click', () => step(false));
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || (event.target as Element).matches('input:not([type=radio], [type=range], [type=checkbox]), textarea')) return;
  // On a keyboard without Latin letters the place of the key decides.
  const key = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code.replace('Key', '').toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  event.preventDefault();
  step(key === 'z' && !event.shiftKey);
});
clear.addEventListener('click', () => {
  if (!store.recipe.ops.length) return;
  bath.finish();
  bath.cancel();
  store.replace([]);
  announce('The bath is clean. Undo brings the pattern back.');
});

const skip = $<HTMLButtonElement>('#skip');
bath.onPerformance = (playing) => {
  const focused = document.activeElement === skip;
  skip.hidden = !playing;
  if (focused && !playing) undo.focus();
};
skip.addEventListener('click', () => bath.finish());

function load(name: string, ops: ReturnType<typeof allOps>): void {
  bath.finish();
  store.replace(ops);
  $('#bath').scrollIntoView();
  // Called from further down the page: the keyboard has to come along.
  if (!$('#bath').contains(document.activeElement)) $('#tray').focus({ preventScroll: true });
  bath.perform(3.2);
  announce(`${name} is in the bath. Undo brings your pattern back.`);
}
const loadTradition = (t: Tradition) => load(t.name, allOps(t));

$('#tray').addEventListener('full', () => tell(`The bath holds ${MAX_OPS} moves, and it is full. Undo one or start over.`));

/* ---------- sharing ---------- */

for (const button of $$<HTMLButtonElement>('[data-copy]')) {
  const name = $('span', button);
  button.addEventListener('click', async () => {
    // The button under a finished order carries the pattern that was ordered.
    const url = link(button.dataset.copy || undefined).href;
    try {
      await navigator.clipboard.writeText(url);
      name.textContent = 'Copied';
      announce('Link copied. It holds the whole pattern.');
      setTimeout(() => (name.textContent = 'Copy link'), 1800);
    } catch {
      // No clipboard permission: put the link in the address bar, where it can be copied by hand.
      history.replaceState(null, '', url);
      tell('Your browser did not let us copy. The link is in the address bar: copy it from there.');
    }
  });
}

/* ---------- the rest of the shop ---------- */

setUpPatterns(press, software, loadTradition);
$('[data-ready=chance]').addEventListener('click', () => load('A new pattern', chance(Math.floor(Math.random() * 2 ** 31))));
setUpCloth(press, software);
setUpLens(press);
setUpOrder(press);
$('#shop').addEventListener('click', (event) => (event.target as Element).closest('a') && $('#shop').hidePopover?.());

// The page can change height above the bath while fonts load; place everything once more after that.
void document.fonts.ready.then(() => bath.layout());
bath.layout();
if (opened?.ok) bath.finish();
else bath.perform(6);
