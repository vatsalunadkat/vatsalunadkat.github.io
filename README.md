# Passenger princess

A 3D drive you watch from the passenger seat of a red 1970s coupe, on an endless straight road through a Swedish pine forest.

Play it: <https://vatsalunadkat.github.io/>

- Move the mouse to look around. Esc gives the pointer back.
- Click the window crank or a sun visor.
- C switches to the camera behind the car. F shows the frame rate.

## Work on it

```sh
npm ci
npm run build        # writes dist/index.html, one file that opens anywhere
uv run --with playwright --with pillow python tests/e2e.py   # needs Google Chrome
```

Every push to `master` builds the page and deploys it to GitHub Pages.
