// node scripts/test-count.mjs  (checks the count-up maths in src/count.js on its own, no browser)
import assert from 'node:assert/strict';
import { COUNT_MS, countText } from '../src/count.js';

assert.ok(COUNT_MS >= 1200 && COUNT_MS <= 1600, 'duration is 1.2 to 1.6 seconds');
assert.equal(countText(0), '00', 'starts on 00');
assert.equal(countText(-50), '00', 'a clock that reads early still shows 00');
assert.equal(countText(COUNT_MS), '60', 'ends exactly on 60');
assert.equal(countText(COUNT_MS * 5), '60', 'stays on 60');
assert.equal(countText(COUNT_MS / 2), '30', 'the midpoint of the ease is the midpoint of the range');

let prev = -1;
const seen = new Set();
for (let ms = 0; ms <= COUNT_MS + 200; ms++) {
  const t = countText(ms);
  assert.match(t, /^\d\d$/, `always two digits (${t} at ${ms} ms)`);
  const n = Number(t);
  assert.ok(n >= prev, `never counts backwards (${prev} then ${n} at ${ms} ms)`);
  assert.ok(n <= 60, 'never above 60');
  prev = n;
  seen.add(t);
}
assert.ok(seen.has('00') && seen.has('60') && seen.has('09') && seen.has('10') && seen.has('59'), 'passes through the digit boundaries');

// What a 60 fps screen would draw.
const frames = [];
for (let f = 0; f * (1000 / 60) <= COUNT_MS + 16; f++) frames.push(countText(f * (1000 / 60)));
console.log(`ok: ${seen.size} distinct values at 1 ms steps, ${frames.length} frames at 60 fps`);
console.log('frames:', frames.join(' '));
