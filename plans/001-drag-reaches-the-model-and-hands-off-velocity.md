# 001 — Let drags reach the model and hand off velocity

- **Status**: DONE
- **Commit**: none at audit time (the project was not a git repository; the first commit follows)
- **Severity**: HIGH
- **Category**: Interruptibility
- **Estimated scope**: 2 files, about 50 lines

## Problem

Drag-to-turn is the one thing the visitor can do to the model directly, and it was dead: `elementFromPoint` at the
screen centre returned `SECTION.chapter`, not the canvas.

```css
/* src/styles/main.css:46 — current */
main { position: relative; z-index: var(--z-raised); }
```

When events did arrive, release threw the finger's velocity away and clamped hard:

```js
// src/main.js:184 and :233 — current
drag.yaw = clamp(drag.yaw + (e.clientX - drag.x) * 0.006, -2.2, 2.2);
if (!drag.on) drag.yaw = damp(drag.yaw, 0, 2.2, dt);
```

## Target

- `main { pointer-events: none }`; links, buttons and `.copy` get `pointer-events: auto` so text stays selectable.
- Pointer Events with capture; yaw follows the pointer 1:1 for the first 1.6 rad, then each pixel counts for `1 / (1 + over * 4.5)` as much.
- On release: a critically damped spring, response 0.7s (0.45s with reduced motion), started from the live yaw and the pointer velocity (smoothed, zero if the finger stopped more than 90ms before release): `a = -w*w*yaw - 2*w*vel`, `w = 2*PI / response`.

## Repo conventions to follow

One rAF loop in `src/main.js` owns all motion; no library. `reduced` is the `prefers-reduced-motion` flag.

## Steps

1. `src/styles/main.css`: add `pointer-events: none` to `main`; change `.pin__in :is(a, button) { pointer-events: auto; }` to include `.copy`.
2. `src/main.js`: replace the drag block with the pointer-capture version above and the spring step in the frame loop (before `pose.rotY += drag.yaw`).
3. Keep `touch-action: pan-y` on `.stage__gl` so vertical scrolling still belongs to the browser.

## Boundaries

- Do not touch the scroll pose maths or the intro ramp.
- No new dependencies.

## Verification

- **Mechanical**: `npm run build` succeeds; in a browser `document.elementFromPoint(innerWidth/2, innerHeight/2)` is `CANVAS.stage__gl`, and `elementFromPoint` over the hero copy is `.copy`.
- **Feel check**: drag sideways and release mid-swing: there should be no seam where drag becomes return. Drag a long way: resistance should build, never a wall. Grab it while it is returning: it should stop under the finger. On a phone, a vertical swipe on the model still scrolls the page.
- **Done when**: all of the above hold and `prefers-reduced-motion` shows the shorter return with no overshoot.

Result (measured in Edge with software WebGL): the centre hit-test returns the canvas, a 300px drag turns the model 1.77 rad from rest, a 1200px drag stops at 2.98 rad (rubber band), and the spring settles in about 1.5s at 60fps in a numeric simulation. Real-device feel was not checked.
