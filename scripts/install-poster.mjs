// Installs the FINAL Cycles poster into the site, but only if it is really a non-black GPU final.
//
//   node scripts/install-poster.mjs <folder holding poster.jpg and poster-gpu-proof.json> [--blender <exe>] [--root <project>]
//
// It refuses (exit 1, nothing copied, index.html untouched) unless ALL of these hold:
//   - the proof says kind "final", accepted, rendered by Cycles on a GPU (OPTIX or CUDA, a device marked used)
//   - 3840x2160 or larger, at least 512 samples, and the JPEG header agrees with the proof
//   - the file is not tiny (a black 4K frame compresses to almost nothing)
//   - the pixels, measured again here by `poster.py --stats` in Blender on the file itself, pass the look check
// Only then does it copy poster.jpg to public/poster.jpg, the proof to render/proof/, and point the
// <img class="stage__poster"> in index.html at ./poster.jpg. Until then the site keeps using poster-preview.jpg.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const dir = args.find((a, i) => !a.startsWith('--') && !['--blender', '--root'].includes(args[i - 1]));
const ROOT = resolve(opt('--root') || HERE);
const BLENDER = opt('--blender') || process.env.BLENDER || 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe';

const refuse = (why) => {
  console.error('REFUSED, nothing installed: ' + why);
  process.exit(1);
};
if (!dir) refuse('give the folder that holds poster.jpg and poster-gpu-proof.json');

const jpg = join(resolve(dir), 'poster.jpg');
const proofFile = join(resolve(dir), 'poster-gpu-proof.json');
if (!existsSync(jpg)) refuse(jpg + ' does not exist (a rejected frame is named poster.REJECTED-*.jpg and is never installable)');
if (!existsSync(proofFile)) refuse(proofFile + ' does not exist');

const proof = JSON.parse(readFileSync(proofFile, 'utf8'));
if (proof.kind !== 'final') refuse(`the proof kind is "${proof.kind}", not "final"`);
if (proof.accepted !== true || proof.look_ok !== true) refuse('the proof says the render did not pass its own pixel check');
if (proof.cycles_device !== 'GPU') refuse(`Cycles device was ${proof.cycles_device}, a final must be a GPU render`);
const gpu = (proof.devices || []).find((d) => d.used && ['OPTIX', 'CUDA'].includes(d.type));
if (!gpu) refuse('the proof lists no used OPTIX or CUDA device');
const [pw, ph] = proof.resolution || [0, 0];
if (pw < 3840 || ph < 2160) refuse(`resolution ${pw}x${ph} is below 3840x2160`);
if (!(proof.samples >= 512)) refuse(`only ${proof.samples} samples`);

// JPEG dimensions straight from the file header.
const buf = readFileSync(jpg);
let w = 0;
let h = 0;
for (let i = 2; i + 9 < buf.length; ) {
  if (buf[i] !== 0xff) { i++; continue; }
  const m = buf[i + 1];
  if (m === 0xc0 || m === 0xc1 || m === 0xc2) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; }
  i += 2 + buf.readUInt16BE(i + 2);
}
if (w !== pw || h !== ph) refuse(`the JPEG is ${w}x${h} but the proof says ${pw}x${ph}`);
if (statSync(jpg).size < 400 * 1024) refuse(`the file is only ${Math.round(statSync(jpg).size / 1024)} KB, which is what a black frame looks like`);

// Measure the pixels again, independently of the render run, with the same function the render used.
if (!existsSync(BLENDER)) refuse(`Blender not found at ${BLENDER}; pass --blender <exe> so the pixels can be measured again`);
let out = '';
try {
  out = execFileSync(BLENDER, ['-b', '-P', join(HERE, 'blender', 'poster.py'), '--', '--stats', jpg], { encoding: 'utf8' });
} catch (e) {
  refuse('the pixel re-check failed (black or off-look frame):\n' + String(e.stdout || e.message).split('\n').filter((l) => l.includes('NOCTA_STATS')).join('\n'));
}
const line = out.split('\n').find((l) => l.startsWith('NOCTA_STATS'));
const stats = line ? JSON.parse(line.slice('NOCTA_STATS'.length)) : null;
if (!stats || !stats.look_ok) refuse('the pixel re-check did not report look_ok');

// All checks passed: install.
mkdirSync(join(ROOT, 'public'), { recursive: true });
mkdirSync(join(ROOT, 'render', 'proof'), { recursive: true });
copyFileSync(jpg, join(ROOT, 'public', 'poster.jpg'));
copyFileSync(proofFile, join(ROOT, 'render', 'proof', 'poster-gpu-proof.json'));
const smi = join(resolve(dir), 'nvidia-smi.txt');
if (existsSync(smi)) copyFileSync(smi, join(ROOT, 'render', 'proof', 'nvidia-smi.txt'));

const htmlFile = join(ROOT, 'index.html');
let html = readFileSync(htmlFile, 'utf8');
html = html
  .replace(/<!-- Shown only without scripting or WebGL\.[^>]*-->/, '<!-- Shown only without scripting or WebGL. The final Cycles render, installed by scripts/install-poster.mjs after a GPU proof and a pixel check (render/proof/). -->')
  .replace(/(<img class="stage__poster" src=")[^"]*(")/, '$1./poster.jpg$2');
writeFileSync(htmlFile, html);

console.log(`INSTALLED ${w}x${h} poster.jpg (${Math.round(statSync(jpg).size / 1024)} KB) rendered on ${gpu.name} (${gpu.type}), ${proof.samples} samples`);
console.log('pixels re-measured: ' + JSON.stringify(stats.stats));
console.log('Now: npm run build, then update the README Renders section with the platform that rendered it and these GPU names.');
