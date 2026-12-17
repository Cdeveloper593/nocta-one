# 002 — Delete the idle float and dust

- **Status**: DONE
- **Commit**: none at audit time (the project was not a git repository; the first commit follows)
- **Severity**: MEDIUM
- **Category**: Purpose and frequency
- **Estimated scope**: 2 files plus one deleted

## Problem

Motion that answers to nothing, on a loop, from the first frame:

```js
// src/scene/stage.js:68 — current
const bob = this.reduced ? 0 : Math.sin(time * 0.9) * 0.06;
const sway = this.reduced ? 0 : Math.sin(time * 0.55) * 0.025;
this.bob.position.set(pose.x, pose.y + bob, pose.z);
```

and 380 drifting dust points (`src/scene/particles.js`, added at `src/scene/stage.js:35`). The scroll already moves the
product; a second always-on motion competes with it, and the dust is decoration with no purpose.

## Target

The product moves only when the visitor scrolls or drags. No floating, no particles.

## Steps

1. `src/scene/stage.js`: remove the `bob` group, the `createDust` import, the dust field, its resize and render uniforms; set `pivot.position` from the pose directly; change `render(pose, time, dt)` to `render(pose, dt)`.
2. Delete `src/scene/particles.js`.
3. `src/main.js`: call `stage.render(pose, dt)`; drop `pose.dust`.
4. Also remove the static radial accent bloom behind the product (`.stage__ground::after`) and its Hallmark waiver line.

## Boundaries

- Do not touch the intro ramp (one-off, 1.6s) or the loader.

## Verification

- **Mechanical**: `npm run build`; grep finds no `dust` or `bob` in `src/`.
- **Feel check**: leave the hero alone for 10 seconds: nothing should move. Scroll: the product should still travel with the scroll.
- **Done when**: the page is still at rest when the visitor is.
