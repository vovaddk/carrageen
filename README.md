# Carrageen

The landing page of an invented silk marbling studio. The first screen is a working marbling bath: drop colour, pull a stylus or a comb through it, twist a swirl, then order a scarf with exactly that pattern.

**Live:** https://vovaddk.github.io/carrageen/

![The bath on a wide screen](docs/desktop.jpg)

The studio, its people, prices and delivery times are made up. The order form checks what you type and then goes nowhere. The marbling is real maths.

## What to try

- Click the bath to drop colour. Hold longer for a bigger drop.
- Take the comb and drag. Then press undo: you get the same pixels back, not a similar picture.
- Change the shelf of jars. The inks change, and the whole page changes with them.
- Scroll to the silk and pull the cloth.
- Copy the link and open it in another browser.
- Save the print file: 10 630 × 10 630 pixels for the big scarf.
- Put the mouse away and do all of it from the keyboard.

## How it works

### A pattern is a list, not a picture

Most marbling demos simulate a fluid on a grid. The result is a bitmap: it has one size, and it cannot be undone without keeping old copies.

Here every tool is a formula that moves points of the plane, and every formula can be undone exactly:

| Tool | Where paint at distance `d` or `r` goes | Taken back |
| --- | --- | --- |
| Drop of radius `R` | pushed out from `r` to `√(r² + R²)`, which keeps its area | `r · √(1 − R²/r²)`; nothing is left inside `R`, that is the new drop |
| Stylus | slides along the stroke by `pull · e^(−d/w)` | slides back by the same amount |
| Comb | the same, summed over endless teeth; the sum folds into two exponentials | the same |
| Swirl | turns by `twist · e^(−r²/R²)` | turns back |

To find the colour of one pixel, start with the last move and take the moves back one by one. The first drop that claims the point gives the colour. If none does, the point is bare bath.

From this one decision follow all the features the page talks about:

- **Any size.** There is no grid, so a print is not an enlargement. It is the same question asked at more points.
- **Exact undo.** Undo removes the last line of the list.
- **A pattern fits in a link.** The longest possible one, 128 combs, takes 1 990 characters, with a checksum.
- **New inks without redrawing.** Moves store a jar number, not a colour.

The numbers in a recipe are rounded to the grid of the link when a move is made, not when it is shared. So a drawn, a shared and a reopened pattern are the same pattern.

### Two versions of the same maths

`src/gl/marbler.ts` does the walk in a WebGL2 fragment shader, with the moves packed in a float texture. `src/core/marble.ts` does it in plain TypeScript. The second one is the reference for the tests, and it draws the page when there is no WebGL.

A browser test draws 16 patterns with both and compares every pixel. The graphics card counts in 32 bits and TypeScript in 64, so a pixel on the edge between two colours can fall either way. The test looks inside each pixel that differs: at least 99.9% of the picture must match there too. On my graphics card the worst pattern has 99.89% of the pixels identical and 99.998% with edges allowed. In software WebGL, as on the CI server, it is 98.8% and 99.98%.

### Staying smooth

- While you drag, the shader takes back only the move in your hand and looks up the rest in the last finished frame. When you let go, everything is computed again from the list.
- A still picture is smoothed over eight frames, one sample per frame.
- If frames come late, the bath draws fewer pixels, step by step. It stays at that size until the page is opened again. Prints are not affected.
- Canvases off the screen draw nothing. A test counts the draw calls.
- The cloth goes to sleep when it stops moving.

### Printing 113 megapixels in a browser

No canvas is that big. The pattern is drawn in strips, and each strip goes straight into a small PNG writer built on `CompressionStream`, so the whole picture is never in memory uncompressed.

### The cloth

A Verlet simulation of my own with 484 to 961 points, distance constraints without square roots, and a fixed step of 1/60 s. The silk light is a stretched highlight along the thread.

## Limits

- 128 moves in one pattern. Every pixel walks the whole list, so the list has to end somewhere.
- The bath is ideal. Real size is thick and drifts, real paint cracks and mixes. This is the geometry of marbling, not its chemistry.
- Without WebGL the bath is drawn on a smaller canvas, the cloth is shown flat, and the print file takes much longer.
- The cloth does not collide with itself.
- Screen colours are sRGB. A real print shop would need a colour profile for its silk.
- A link from a future version with other tools will be refused, not guessed at.

## Run it

You need Node 24.

```sh
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript |
| `npm test` | unit tests: the maths there and back, the link format, prices, PNG, the cloth |
| `npm run build` | the site in `dist/` |
| `npm run test:e2e` | Playwright and axe against the built site (run the build first) |

The browser tests need Chromium: `npx playwright install chromium`.

The site expects to live under `/carrageen/`. To move it, change `base` in `vite.config.ts`.

## Where things are

```
src/core    the maths, the link, prices, PNG. No DOM.
src/gl      the shader, the visible bath, off-screen drawing for prints
src/cloth   the simulation and its WebGL view
src/ui      one file per part of the page
tests       unit tests
e2e         browser tests; harness/ is the page that compares the two versions
```

There are no runtime libraries. The two dependencies are fonts.

## Look

![The silk section on a wide screen](docs/silk.jpg)

<img src="docs/phone.jpg" alt="The bath on a phone" width="300">

The page is a pigment shop. The jars on the wall are the menu of inks, and every section takes its colour from the shelf you pick. The edges between sections are drawn with the comb formula. All pictures on the page are drawn by the page itself.

## Credits

The maths of marbling as invertible maps is described in ["Mathematical Marbling"](https://doi.org/10.1109/MCG.2011.51) by Shufang Lu, Aubrey Jaffer, Xiaogang Jin, Hanli Zhao and Xiaoyang Mao (IEEE Computer Graphics and Applications, 2012). The code here is written from the formulas.

Fonts: [Bagel Fat One](https://github.com/JAMO-TYPEFACE/BagelFat) and [Onest](https://github.com/googlefonts/onest), both under the SIL Open Font License 1.1. The licence texts come with the npm packages.

Code: MIT, see [LICENSE](LICENSE).
