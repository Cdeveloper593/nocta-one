import { lerp, smooth } from './lib/util.js';

/**
 * Where the product is when each chapter has settled. A chapter holds its pose while its copy is pinned,
 * then hands over to the next chapter in the last screen of scroll, as the next copy slides in.
 * x is world units, rotations are radians. drift is extra yaw across the chapter.
 */
export const POSES = [
  /* 0 hero      */ { x: 0.35, y: -0.05, rx: 0.1, ry: -0.5, rz: 0, s: 1.08, drift: 0.3, py: -0.1, ps: 1.0, px: 0 },
  /* 1 silence   */ { x: 1.5, y: 0.8, rx: 0.03, ry: -1.0, rz: 0, s: 1.22, drift: 0.2, py: 1.5, ps: 1.0, px: 0 },
  /* 2 inside    */ { x: 0.9, y: 0.5, rx: 0.08, ry: -0.42, rz: 0, s: 0.84, drift: 0.2, py: 1.35, ps: 0.68, px: -0.32 },
  /* 3 hours     */ { x: 1.5, y: 0.8, rx: 0.03, ry: -1.18, rz: 0, s: 1.22, drift: 0.15, py: 1.5, ps: 1.0, px: 0 },
  /* 4 finishes  */ { x: 0.4, y: 0.15, rx: 0.12, ry: -0.3, rz: 0, s: 1.12, drift: 0.9, py: 1.4, ps: 1.0, px: 0 },
  /* 5 order     */ { x: 2.3, y: 0.75, rx: 0.1, ry: -0.55, rz: 0, s: 1.0, drift: 0.3, py: 1.95, ps: 0.62, px: 0 }
];

/**
 * c is the chapter position: integer part is the chapter, fraction is how far through it.
 * holds[i] is the fraction of chapter i that stays pinned. After that the hand-over begins.
 */
export function blend(c, holds) {
  const n = POSES.length;
  const i = Math.min(Math.floor(c), n - 1);
  const p = Math.min(1, Math.max(0, c - i));
  const f = i < n - 1 ? smooth(holds[i], 1, p) : 0;
  return { i, p, f, ci: i + f };
}

/** The pose at chapter position c. lx is 1 on wide screens and 0 on tall narrow ones. */
export function poseAt(c, lx, holds) {
  const { i, p, f } = blend(c, holds);
  const a = POSES[i];
  const b = POSES[Math.min(i + 1, POSES.length - 1)];
  const L = (k) => lerp(a[k], b[k], f);
  // Zero at both ends of the chapter, so poses join without a jump.
  const drift = a.drift * p * (1 - f);
  return {
    x: lerp(L('px'), L('x'), lx),
    y: lerp(L('py'), L('y'), lx),
    z: 0,
    rotX: L('rx'),
    rotY: L('ry') + drift,
    rotZ: L('rz'),
    scale: lerp(L('ps'), L('s'), lx)
  };
}
