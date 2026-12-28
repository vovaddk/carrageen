/** The picture that messengers show for a link to the page: public/og.jpg. */
import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/onest/wght.css';
import '../../src/styles.css';
import { OPENING } from '../../src/core/recipes';
import { Press } from '../../src/gl/press';
import { jarSvg } from '../../src/ui/jars';

new Press().paint(document.querySelector('canvas')!, { shelf: 0, ops: OPENING }, 1.45, -0.22, 0, 8);
document.querySelector('.jars div')!.innerHTML = [2, 4, 0, 3, 5].map((ink, i) => jarSvg(i).replace('<svg', `<svg style="--pig: var(--j${ink})"`)).join('');
await document.fonts.ready;
document.body.dataset.ready = 'true';
