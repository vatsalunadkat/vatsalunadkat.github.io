# Ride along with Vatsal

A 3D drive you watch from the passenger seat of a red 1970s coupe, on an endless straight road through a Swedish pine forest, by summer day, on a snowy winter night, at sunrise under Japanese cherry blossom, or on a rainy night across the Scottish moors.

Play it: <https://vatsalunadkat.github.io/>

- Move the mouse to look around. Esc gives the pointer back.
- Click the window crank, a sun visor, the glove box or the CAM switch on the console (it changes the camera, like C), or one of the three arcade buttons on the console hung on the roof above the rear-view mirror, its face upright and tipped toward the back (look up at it: LinkedIn in blue, GitHub in white and YouTube in red, each lit from within and with its logo; they open the page in a new tab; the list, with each colour, is `src/links.js` and the logos are drawn in `src/logos.js`).
- A visit starts in one of the four scenes at random. The knob marked SCENE on the dash (or N) changes to the next one while you drive; `?scene=day`, `?scene=winter`, `?scene=sakura` or `?scene=moor` in the address picks one.
- C switches to the camera behind the car. F shows the frame rate.
- On a phone or a tablet: drag to look around and tap the yellow rings. The button in the corner goes behind the car, and the phone's Back shuts what is open.

## Work on it

```sh
npm ci
npm run build        # writes dist/index.html and dist/favicon.png
uv run --with playwright --with pillow python tests/e2e.py   # needs Google Chrome
# The node tests that build geometry (tiles, rear, doormirror) run under the page's default look; PP_STYLE=low (or toon, paint) runs them under another.
node tests/tiles.mjs   # no browser: a shape on a repeating canvas tile comes out the same in every copy
node tests/drive.mjs   # no browser: the driving model (wheel, heading, lane, speed) is consistent and steady at any frame rate
node tests/rear.mjs   # no browser: the rear window's frame follows the glass's edge, every bar ends inside it and stays under the glass along its whole length, and the built car draws them once, on its body, with no other bar
node tests/doormirror.mjs   # no browser: each door mirror's pod, bezel and pane are whole, and each seat sees straight back in its near mirror
node tests/loader.mjs   # no browser: the start button counts the build and only moves forward, turns into Look around when the scene is up, and a failed build says so and offers a reload
node tests/forest.mjs   # no browser: each pine's foliage, measured off its own triangles, is full, starts low and has a ragged outline; no two shapes are copies and each tree has its own green; close by, foliage is narrow needles (every tuft on a twig) and small leaves, within a triangle limit for each kind, drawn for everything near enough to show it, however far the road has scrolled, with nothing left out for want of room; trunks and undergrowth stand off the road; the floor streams past with the ground; the same chunk grows the same; the forest is left out of the ambient occlusion only while that is limited to a box round the car
node tests/scenes.mjs   # no browser: what stands along the sakura road and the moor keeps out of the way of the car and the camera behind it, and out of each other; the rows never run out however far the road has scrolled; the moor's light comes from where its lamps stand
node tests/heath.mjs    # no browser: what grows on the moor is small parts close to the car, its trees have their crowns when seen from the seat, and nothing of it shows under the ground, in every look
node tests/litter.mjs   # no browser: the petals at rest on the car lie on its bonnet, at the windscreen's foot and on its tail, never in the cabin
node tests/shelf.mjs   # no browser: with three books each stands left of, in or right of the middle one; with more (the shelf has four), the rest stay out of sight
node tests/projects.mjs   # no browser: the four books in the owner's order, every picture a real file, the private projects (archives, Frigg) with a note and no link, only the public links, no email address or detail of a kind that stays off the page, and none of the words in tests/private-words.txt (an untracked file, kept only on the owner's machine)
node tests/grip.mjs   # no browser: a point of her hand is over the top cover's picture exactly when it lies within the picture's own rectangle (6 mm in from the cover's edge)
node tests/pack.mjs   # no browser: the car's packed parts unpack to exactly the corners and facings they were made from
node tests/about.mjs   # no browser: about.md is blank until the owner approves it (then it carries the facts the About page shows), and the prompt is short and only points to it
node tests/cv.mjs   # no browser, needs uv: the repository carries the owner's approved CV with no e-mail address, no phone number and only his LinkedIn and GitHub links (read inside the compressed PDF too, and in docs/cv/main.tex), nothing else sits in src/cv or ships from it, the link boxes and the zoom and page-count rules hold
node tests/cvtool.mjs   # no browser, needs uv: runs tools/cv.py in a temp folder: a run that stops writes nothing, only web and mail links become boxes, the two-page stand-in is what it should be
```

The CV reader's pages (`src/cv/`, `src/cv.data.js`) are made from a PDF by `tools/cv.py` (its header says how).
The CV is the owner's real one, approved for the site on 2026-12-19 without his e-mail address and phone number; its source and how to change it are in `docs/cv/`.

`src/car-model.js` holds the car's body, packed (`src/pack.js` opens it), generated by `tools/model-car.py` from a model file that is not in this repo.
That file lives in `ref/`, which git ignores.
Treat `src/car-model.js` as the source of the car's body: the tool records how it was made, and needs that file to run.

What a phone draws is in `src/quality.js`, one profile for each kind of machine; the touch controls are in `src/touch.js`.
T26 of `tests/e2e.py` runs the phone layouts with real touch events.

A machine that stays under 45 frames a second for about 8 s, and takes over 17 ms to draw one, steps down on its own: no ambient occlusion, then one mirror redrawn a frame, fewer pixels, the middle forest, and last one pixel to a point.
It never steps back up in the same visit, and with `?style=` only the pixels step down (`src/fallback.js`; T27 of `tests/e2e.py`).

Each scene is one file in `src/scenes/`, listed in `src/scenes/index.js`; its id and page colours are in `src/themes.js`.
`src/world.js` builds the sky, road and ground from it, `src/scenes/dress.js` puts its snow, petals, rain and lamps on the standing car and forest, `src/scenes/roadside.js` stands rows of things along the road, and `src/falling.js` drops what falls.
The moor's street lamps are one lamp in the shaders (`src/lamps.js`), the one nearest to each point, so their number costs nothing.
Day and winter share the pines; a scene may name its own trees (`src/cherry.js`) or what grows in their place (`src/heath.js`), planted by the same code in `src/pines.js`. T28 to T30 of `tests/e2e.py` cover the scenes; every other group asks for `?scene=day`.

## Hosting

GitHub Actions builds the page and deploys it (`.github/workflows/deploy.yml`).
Every push to `master` deploys; pull requests only build.
The one-time setting is Settings > Pages > Build and deployment > Source = GitHub Actions.
The `github-pages` environment accepts deployments from `master` only.
The previous site, the portfolio, is kept at the tag `portfolio-before-game`.
