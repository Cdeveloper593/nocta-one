/** The battery figure counts up from 00 to its target, always two digits, once per entry into its chapter. */

export const COUNT_MS = 1400;

/** Quadratic ease in and out: a short calm start so "00" registers, a middle quick enough to feel like counting but slow enough to read, a soft landing on the target. */
export const easeInOutQuad = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export const twoDigits = (n) => String(n).padStart(2, '0');

/** The text to show `elapsed` ms after the count began. Exactly `target` once the time is up, never above it. */
export function countText(elapsed, target = 60, duration = COUNT_MS) {
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return twoDigits(t >= 1 ? target : Math.min(target, Math.round(easeInOutQuad(t) * target)));
}
