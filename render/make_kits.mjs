// Builds the two self-contained cloud kits that render the FINAL poster on a GPU:
//   render/colab/nocta_poster_colab.ipynb     Google Colab, T4 (first choice)
//   render/kaggle/nocta_poster_kaggle.py      Kaggle, GPU T4 x2 (backup)  + kernel-metadata.json
// Each kit embeds blender/build_nocta.py and blender/poster.py, so nothing has to be uploaded.
// Re-run after editing either Blender script:  node render/make_kits.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const b64 = (f) => readFileSync(join(root, f)).toString('base64');
const BLENDER = 'https://download.blender.org/release/Blender5.3/blender-5.3.1-linux-x64.tar.xz';

const runner = `# NOCTA ONE final poster: builds the model in Blender 5.3.1 and renders it with Cycles on the GPU.
# Self-contained. Refuses to continue without a GPU, and poster.py itself refuses --final without CUDA or OptiX.
# A frame only counts if poster.py's pixel check passes (it must look like the reviewed preview, not be black).
import base64, json, os, pathlib, shutil, subprocess, sys, tarfile, time

ON_KAGGLE = os.path.isdir('/kaggle/working')
WORK = pathlib.Path('/kaggle/working/nocta' if ON_KAGGLE else '/content/nocta')
OUT = WORK / 'out'
BLENDER_URL = '${BLENDER}'
SCRIPTS = {
    'build_nocta.py': '${b64('blender/build_nocta.py')}',
    'poster.py': '${b64('blender/poster.py')}',
}

def sh(cmd, **kw):
    print('$', cmd if isinstance(cmd, str) else ' '.join(cmd), flush=True)
    return subprocess.run(cmd, shell=isinstance(cmd, str), check=True, **kw)

# 1. GPU proof first. No GPU, no render.
WORK.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
smi = subprocess.run(['nvidia-smi'], capture_output=True, text=True)
if smi.returncode != 0:
    sys.exit('No GPU is attached. Colab: Runtime > Change runtime type > T4 GPU. Kaggle: Accelerator > GPU T4 x2. Then run again.')
(OUT / 'nvidia-smi.txt').write_text(smi.stdout + '\\n' + subprocess.run(['nvidia-smi', '-L'], capture_output=True, text=True).stdout)
print(smi.stdout)

# 2. Write the two Blender scripts.
for name, blob in SCRIPTS.items():
    (WORK / name).write_bytes(base64.b64decode(blob))

# 3. Blender 5.3.1 (Linux x64) and the few system libraries it needs headless.
blender_dir = WORK / 'blender-5.3.1-linux-x64'
if not (blender_dir / 'blender').exists():
    sh('apt-get -qq update && apt-get -qq install -y libxi6 libxxf86vm1 libxfixes3 libxrender1 libgl1 libxkbcommon0 libsm6 libegl1 xz-utils > /dev/null')
    tar = WORK / 'blender.tar.xz'
    sh(['curl', '-L', '--fail', '-o', str(tar), BLENDER_URL])
    with tarfile.open(tar) as t:
        t.extractall(WORK)
    tar.unlink()
blender = str(blender_dir / 'blender')
sh([blender, '--version'])

# 4. Build the model.
blend = str(WORK / 'nocta.blend')
poster = str(WORK / 'poster.py')
sh([blender, '-b', '-P', str(WORK / 'build_nocta.py'), '--', '--out', str(OUT / 'nocta.glb'), '--blend', blend])

def collect():
    if ON_KAGGLE:
        for f in OUT.iterdir():
            shutil.copy(f, '/kaggle/working/' + f.name)

# 5. Render with Cycles on the GPU: OptiX first, then CUDA. poster.py measures the pixels it wrote and exits 4
#    on a black or off-look frame (the image is kept as poster.REJECTED.jpg for diagnosis, never as poster.jpg).
accepted = None
for dev in ('OPTIX', 'CUDA'):
    proof_path = OUT / ('poster-gpu-proof-' + dev.lower() + '.json')
    t0 = time.time()
    print('=== rendering on', dev, flush=True)
    rc = subprocess.run([blender, '-b', blend, '-P', poster, '--', '--final', '--device', dev,
                         '--out', str(OUT / 'poster.jpg'), '--proof', str(proof_path)]).returncode
    print('=== exit code', rc, 'after', round(time.time() - t0, 1), 's on', dev, flush=True)
    rejected = OUT / 'poster.REJECTED.jpg'
    if rejected.exists():
        rejected.rename(OUT / ('poster.REJECTED-' + dev.lower() + '.jpg'))
    if rc == 0:
        accepted = dev
        shutil.copy(proof_path, OUT / 'poster-gpu-proof.json')
        break

if not accepted:
    collect()
    sys.exit('No frame passed the pixel check on OptiX or CUDA. Nothing was written as poster.jpg. '
             'Download poster.REJECTED-*.jpg and poster-gpu-proof-*.json from out/ (their "attempts" list says which stage went black) and send them back.')

# 6. Prove it: the proof says GPU, and a separate Blender run re-measures the file on disk.
proof = json.loads((OUT / 'poster-gpu-proof.json').read_text())
print(json.dumps(proof, indent=2))
assert proof['cycles_device'] == 'GPU' and any(d['used'] and d['type'] in ('OPTIX', 'CUDA') for d in proof['devices']), 'the render did not run on a GPU'
assert proof['accepted'] and proof['look_ok'], 'the pixel check did not pass'
sh([blender, '-b', '-P', poster, '--', '--stats', str(OUT / 'poster.jpg')])
print('POSTER PIXELS', json.dumps(proof['pixel_stats']), '(the reviewed preview is mean 36.6, p99 240, lit 0.556 out of 255)')
print('OK: poster.jpg rendered on', [d['name'] for d in proof['devices'] if d['used']], 'with', accepted)
collect()
if ON_KAGGLE:
    print('Files are in the kernel output: poster.jpg, poster-gpu-proof.json, nvidia-smi.txt')
`;

// ---- Colab notebook
const lines = (s) => s.split('\n').map((l, i, a) => (i < a.length - 1 ? l + '\n' : l));
const nb = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {
    accelerator: 'GPU',
    colab: { gpuType: 'T4', provenance: [] },
    kernelspec: { display_name: 'Python 3', name: 'python3' },
    language_info: { name: 'python' }
  },
  cells: [
    {
      cell_type: 'markdown',
      metadata: {},
      source: lines(`# NOCTA ONE: final poster on a Colab T4

1. **Runtime > Change runtime type > T4 GPU**, then **Runtime > Run all**.
2. It builds the headphones in Blender 5.3.1, renders the poster with Cycles on the GPU (3840x2160, 768 samples), and refuses to continue if no GPU is attached.
3. The render only counts if its pixels pass a check (it must look like the reviewed preview, mean about 36 out of 255, not be black). The log shows \`POSTER PIXELS\`. If every attempt is black the cell stops with an error and no \`poster.jpg\` is written: run the last cell anyway to download the rejected frame and the proof files and send them back.
4. Download \`poster.jpg\`, \`poster-gpu-proof.json\` and \`nvidia-smi.txt\` from the last cell. In the project run \`node scripts/install-poster.mjs <folder with the three files>\`. It checks the proof and the pixels, then installs the poster. It refuses a black or non-GPU file.

The last cell prints the GPU proof (the \`nvidia-smi\` table and the Cycles device list). Keep it: the README quotes it.`)
    },
    { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines('!nvidia-smi') },
    { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: lines(runner) },
    {
      cell_type: 'code',
      metadata: {},
      execution_count: null,
      outputs: [],
      source: lines(`import glob, os
from IPython.display import Image, display
from google.colab import files
out = '/content/nocta/out/'
names = sorted(os.path.basename(p) for p in glob.glob(out + 'poster*.jpg') + glob.glob(out + 'poster*proof*.json') + glob.glob(out + 'nvidia-smi.txt'))
for n in names:
    if n.endswith('.jpg'):
        print(n)
        display(Image(out + n, width=900))
print(open(out + 'poster-gpu-proof.json').read() if os.path.exists(out + 'poster-gpu-proof.json') else 'No accepted frame. See the poster-gpu-proof-*.json files.')
for n in names:
    files.download(out + n)`)
    }
  ]
};
mkdirSync(join(root, 'render/colab'), { recursive: true });
writeFileSync(join(root, 'render/colab/nocta_poster_colab.ipynb'), JSON.stringify(nb, null, 1) + '\n');

// ---- Kaggle script kernel
mkdirSync(join(root, 'render/kaggle'), { recursive: true });
writeFileSync(join(root, 'render/kaggle/nocta_poster_kaggle.py'), runner);
writeFileSync(
  join(root, 'render/kaggle/kernel-metadata.json'),
  JSON.stringify(
    {
      id: 'YOUR-KAGGLE-USERNAME/nocta-one-poster',
      title: 'NOCTA ONE poster',
      code_file: 'nocta_poster_kaggle.py',
      language: 'python',
      kernel_type: 'script',
      is_private: 'true',
      enable_gpu: 'true',
      enable_internet: 'true',
      dataset_sources: [],
      competition_sources: [],
      kernel_sources: []
    },
    null,
    2
  ) + '\n'
);
console.log('wrote render/colab/nocta_poster_colab.ipynb, render/kaggle/nocta_poster_kaggle.py, render/kaggle/kernel-metadata.json');
