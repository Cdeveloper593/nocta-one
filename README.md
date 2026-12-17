# NOCTA ONE

An original, scroll-driven 3D product site for **NOCTA ONE**, a fictional pair of premium wireless over-ear headphones. NOCTA is not a real brand and nothing on the page is for sale.

The reference was only the feel of hydroflowdrink.com: giant type, one hero product in real-time WebGL, scroll as the timeline, a cold blue palette, almost no chrome. No brand, copy, layout or asset is taken from it.

## Run it

Needs Node 20.19 or newer.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve dist/ locally
```

`dist/` is plain static files (`base: './'`), so it can be hosted from any folder. Open it through a web server, not by double-clicking `index.html`, because browsers block module scripts on `file://`.

Debug hook: add `?debug` to the URL to expose `window.__nocta` (used by the screenshot rig).

## The model: made in Blender

The hero product is a Blender model, not code-built geometry. `blender/build_nocta.py` models it, gives it PBR materials, saves `blender/nocta.blend` and exports `public/models/nocta.glb`. The site loads that file with three.js `GLTFLoader` and `DRACOLoader`.

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b -P blender/build_nocta.py
node scripts/audit-glb.mjs                 # checks size, names and materials; exits 1 on a failure
```

Built and exported with Blender 5.3.1, headless. Options after `--`: `--no-draco`, `--out <glb>`, `--blend <file>`.

**Named parts** (right side `_R`; the left side `_L` is a linked instance of the same mesh, mirrored):

| Group | Objects |
| --- | --- |
| Band | `headband`, `headband_pad`, `slider_R/L` |
| Yokes | `yoke_R/L` |
| Cups | `cup_R/L` (aluminium shell) |
| Cushions | `cushion_R/L` |
| Drivers | `driver_R/L`, `magnet_R/L`, `board_R/L` |
| Caps | `cap_R/L` (touch plate), `emblem_R/L` (emissive crescent) |
| Ring light | `ring_R/L`, emissive, children of the caps |
| Anchors (empties) | `anchor_cushion`, `anchor_shell`, `anchor_plate`, `anchor_board`, `anchor_magnet`, `anchor_driver`, `anchor_plate_centre`, `anchor_rim` |

**Materials (18):** `alu_shell`, `alu_plate` (turned-metal metallic/roughness texture), `trim_metal`, `band_coat`, `leather` (normal map and sheen), `cloth`, `driver_frame`, `driver_dome`, `magnet_metal`, `pole_dark`, `copper`, `pcb` (colour texture), `chip`, `foil`, `back_dark`, `mic_hole`, `ring_light` (emissive), `emblem_light` (emissive).

**Audit result** (`node scripts/audit-glb.mjs`, latest run): 0.955 MB (1,001,424 bytes), against a budget of about 3 MB. Draco-compressed. 30 nodes, 22 mesh nodes sharing 12 unique meshes, 64,345 vertices, 113,866 triangles, 3 textures (leather normal 692 KB, turned-metal 1 KB, PCB 10 KB). Every required part and material is present, and `ring_light` is emissive.

How the site uses it (`src/scene/headphones.js`): it finds the parts by name, so the exploded view moves `cushion_*`, `cup_*`, `cap_*`, `board_*`, `magnet_*` and `driver_*` along the cup axis, with labels following the anchors. Three things are added in code because glTF cannot carry them: the thin-film iridescence on `driver_dome`, the battery-arc shader on the ring light (it replaces `ring_light`), and the finish tweens (Glacier, Abyss, Tide recolour the shell, trim, leather and band materials). The thin-film node exists in the `.blend` and is simply not exported.

Draco: three 0.187 ships its own decoder, so there is no `public/draco` folder. Vite also emits some unused extra decoder files into `dist/assets`.

## The idea

**Scroll is the track.** The word HEAR stays on screen for the whole page. It starts poster-sized behind the product, then drops into a lockup above a second word that changes with each chapter: NOTHING, EVERYTHING, LONGER, YOUR WAY, FIRST.

One product, six chapters, one fixed stage:

| Chapter | What happens |
| --- | --- |
| Hero | HEAR behind the headphones, one sentence, one action. |
| Hear nothing | The signature. A noise-cancelling switch drives a waveform that is drawn behind the product and goes flat as it passes through the cup. The ring light follows the switch. |
| Hear everything | The cup comes apart into cushion, driver, magnet, cancelling board, shell and touch plate, each with a label that follows its named part. |
| Hear longer | The big figure counts up from 00 to 60 (always two digits, 1.4 seconds, eased) when it scrolls into view. It runs once per entry: it starts when 60% of the figure is on screen and re-arms only after the figure has left the screen completely, so scroll wiggles never restart it. With reduced motion it shows 60 at once. The ring light fills like a battery gauge as you scroll, separately from the count. |
| Hear your way | Three finishes (Glacier, Abyss, Tide). The materials and the ground colour tween. |
| Hear first | Spec table, price, pre-order. The button says honestly that there is nothing to buy. |

Drag the product to turn it. It follows the pointer one to one, resists past about 90 degrees, and on release springs home carrying the speed of your finger.

## How it is built

- **Stack:** Vite, three.js, plain JS and CSS. No framework. Fonts are self-hosted (Archivo variable at 125% width and weight 900 for display, Hanken Grotesk for text). Nothing loads from a CDN.
- **Scroll model:** the page is six tall sections, each with a sticky copy layer. `src/main.js` turns scroll into one chapter number (integer = chapter, fraction = progress), and every other part (pose, explode, ring, ground colour, giant word) is a function of it. Scroll is damped; reduced motion maps it directly.
- **Layout:** `src/poses.js` holds the product pose per chapter, with separate phone values. `src/giant.js` fits the words to the container. `src/callouts.js` projects part anchors from 3D to the screen.
- **Phone fit:** on portrait screens the copy block is anchored to the bottom and its height varies with the screen and the pre-order note, so the designed pose can land on it. `main.js` measures where each chapter's copy starts and passes the room above it to `Stage.fitToZone` (`src/scene/stage.js`), which shrinks and raises the model only when the designed pose would overlap (never below 40% of its size, and a pose that already clears is left exactly as designed). Desktop and landscape do not use it. On screens shorter than 760px the order chapter's table is tightened in `main.css` to leave the model more room.
- **Colour:** OKLCH tokens in `src/styles/tokens.css`. The three finishes are read from CSS custom properties.

```
index.html
blender/
  build_nocta.py      models the headphones, materials, exports the GLB
  poster.py           Cycles poster scene (--final needs a GPU; --rehearsal and --preview do not; --stats checks an image)
  nocta.blend         the saved Blender scene
  tex/                procedural textures the build writes
public/
  models/nocta.glb    the exported model, 0.955 MB
  poster.jpg          the final Cycles render, Colab T4, 3840 x 2160 (installed by scripts/install-poster.mjs)
  poster-preview.jpg  low-sample local CPU preview, kept for iteration (not referenced by the page)
render/
  colab/              one-click Colab notebook for the final poster
  kaggle/             Kaggle script and kernel-metadata.json
  proof/              poster-gpu-proof.json (the accepted Colab T4 final), colab-run-1-BLACK-gpu-proof.json (rejected), the CPU rehearsal and the preview proof
  make_kits.mjs       regenerates both kits from the two Blender scripts
scripts/audit-glb.mjs
scripts/test-count.mjs       checks the count-up maths (node scripts/test-count.mjs)
scripts/install-poster.mjs   installs a final poster only after a GPU proof and a pixel check
plans/                motion audit and plans (improve-animations)
src/
  main.js             scroll model, controls, drag, frame loop
  poses.js            product pose per chapter
  giant.js            the HEAR lockup and changing word
  waves.js            the noise-cancelling waveform
  callouts.js         labels that follow parts of the exploded cup
  count.js            the 00 to 60 count-up maths (ease, two digits)
  scene/              stage, headphones (GLB loader), environment
  styles/             tokens, base, main
```

## Renders

**The final Cycles poster is rendered and installed: `public/poster.jpg`, 3840 x 2160.** Platform that rendered it: **Google Colab, Tesla T4 (OptiX), Blender 5.3.1.** The Kaggle backup was not needed.

### The accepted final (Colab run 2)

GPU proof: `render/proof/poster-gpu-proof.json`, written by `poster.py` on the Colab machine and kept unedited.

| Field | Value |
| --- | --- |
| Cycles device | `GPU`, compute type `OPTIX` |
| Devices | Tesla T4 (OPTIX) **used: true**; Tesla T4 (CUDA) used: false; Intel Xeon CPU @ 2.00GHz **used: false** |
| Host | `Linux-6.6.159+-x86_64-with-glibc2.39`, Blender 5.3.1, Python 3.13.13 |
| Settings | 768 samples, 3840 x 2160, denoiser Open Image Denoise (host CPU), compositing off, AgX, exposure 0 |
| Render time | 250 s, accepted on attempt 1 (no fallback was needed) |
| Rendered at | 2026-12-17T15:43:59Z |
| Pixels (measured by `poster.py`) | mean 36.201, max 255, p50 9.68, p99 240.24, 55.3% lit, 0 non-finite; inside the look envelope |

`scripts/install-poster.mjs` accepted it and measured the JPEG again in a separate Blender run: the same numbers (mean 36.201, p99 240.24, lit 0.5533). The file is 586,652 bytes. The reviewed CPU preview measures mean 36.6 and p99 240.45, so the final and the preview have the same look.

The `nvidia-smi` table the notebook writes first is on file too, `render/proof/nvidia-smi.txt` (taken at 15:38:49 UTC, before the render): driver 580.82.07, CUDA 13.0, one Tesla T4 with 15,360 MiB, idle. It shows the card that was attached; the device list in the proof JSON is what shows Cycles used it.

**Run 1, Google Colab T4 (the earlier `poster.py`): rejected, the frame was black.** The proof is genuine (Tesla T4, Cycles GPU, OptiX, 768 samples, 3840 x 2160, 79.5 s, `render/proof/colab-run-1-BLACK-gpu-proof.json`), but the JPEG measured mean 0.002 and max 1 out of 255, while the CPU preview of the same scene is silver headphones on deep blue (mean 36.6, max 255). That frame was never installed. It is the reason this section has a pixel check.

### Why the final path differed from the preview

Only three things differed between the two runs, and what I can and cannot say about each:

| Difference | What I measured here |
| --- | --- |
| Resolution and samples (3840 x 2160 at 768 vs 1280 x 720 at 24) | **Ruled out.** Rehearsals at 3840 x 2160 (2 samples) and at 320 x 180 (768 samples) both render the correct frame (mean 36.2 and 38.1). |
| Denoiser: the final asked for `OPTIX`, the preview used Open Image Denoise | **Never ran on this VM.** On a machine without an OptiX device, `OPTIX` is not even a selectable value (`enum "OPTIX" not found in ('OPENIMAGEDENOISE')`). |
| Compositor: Blender 5.3 turns the compositor on in every scene and defaults `compositor_device` to `GPU` (checked on a fresh scene), and the script never set it | **Never exercised on a headless GPU server.** It needs a GPU context in background mode; the preview ran it on this VM's software GL. |

So the cause was **a stage that only exists on the GPU machine**: the OptiX denoiser, the GPU compositor, or the OptiX kernels themselves. **I could not tell which from this VM, because it has no GPU and the black frame would not reproduce here.** (Colab run 2, below, later ruled out the kernels.) An all-zero frame (even the background, which is a visible navy in the preview) fits a stage that returns nothing, not a lighting or exposure problem: the look settings are the same on both paths, and a render with the exposure forced to -30 on the CPU reproduces the exact symptom (mean 0.003, max 1), which is how the guard below was tested.

### What changed in `blender/poster.py`

- **One recipe on every machine.** The denoiser is Open Image Denoise on the host CPU (never OptiX), the compositor and sequencer are switched off, `compositor_device` is `CPU`. The only device-dependent part left is the Cycles path tracer.
- **The pixels are measured and the frame is judged.** After every render `poster.py` reads back the JPEG it wrote and checks it against the look envelope measured on the reviewed preview (mean 15 to 90 out of 255, 99th percentile at least 150, 25 to 95% of pixels lit). Attempt 1 is the denoised recipe; if it fails, attempt 2 renders again with no denoiser. If both fail the image is renamed `poster.REJECTED.jpg`, the proof lists every attempt with its stats, and the process exits 4. A black frame can no longer be saved as `poster.jpg`.
- **The kits retry on CUDA.** The Colab and Kaggle runner tries OptiX, and on exit code 4 tries CUDA, then stops with instructions. It re-measures the file in a separate Blender run and only then says OK.
- **`--rehearsal`** runs the exact `--final` code path on the CPU at low samples, labelled "not a final render". `--stats <image>` prints the pixel check for any image and exits 0 or 4.

### What was proved locally, and what was not

Proved on this VM (CPU only), with the exact final code path (`poster.py --rehearsal`):

| Render | Result |
| --- | --- |
| Reviewed preview (`public/poster-preview.jpg`) | mean 36.604, p99 240.45, 55.6% lit |
| `--rehearsal` 1280 x 720, 24 samples (`render/proof/poster-rehearsal.jpg`) | **mean 36.604, p99 240.46, 55.6% lit**; per-pixel difference from the preview: mean 0.001/255, max 5 |
| `--rehearsal` 3840 x 2160, 2 samples | mean 36.2, passes |
| `--rehearsal` 320 x 180, 768 samples | mean 38.1, passes |
| Guard self-test: first attempt forced black | attempt 1 mean 0.003 / max 1 (rejected), attempt 2 passes, exit 0 |
| Guard self-test: every attempt forced black | both rejected, image renamed `*.REJECTED.jpg`, no `poster.jpg`, exit 4 |
| Runner control flow against a stub Blender | OptiX rejected then CUDA accepted; OptiX accepted; both rejected leaves no `poster.jpg` |

**What Colab run 2 settled.** The T4 now renders the correct frame, on attempt 1, so the OptiX **path tracer was never the problem**. The fix changed two things at once (the OptiX denoiser became Open Image Denoise, and the compositor was switched off), so the black frame came from one of those two, and this run cannot say which. If it matters, a run with only one of them reverted would tell. The guard stays in: any future black frame stops the run and is never installable.

### Running it again

1. *Colab:* open `render/colab/nocta_poster_colab.ipynb`, Runtime > Change runtime type > T4 GPU, Run all. The log must show `POSTER PIXELS` with a mean near 36.
2. *Kaggle backup:* a script kernel from `render/kaggle/nocta_poster_kaggle.py`, accelerator GPU T4 x2, Internet on (or `kernel-metadata.json` after replacing `YOUR-KAGGLE-USERNAME`).
3. Put `poster.jpg`, `poster-gpu-proof.json` and `nvidia-smi.txt` in a folder and run `node scripts/install-poster.mjs <folder>`. It refuses unless the proof is a final on an OptiX or CUDA device, the resolution is at least 3840 x 2160 with 512 or more samples, the file is not tiny, and Blender measures the pixels again and finds them in the look envelope. Only then does it copy the poster to `public/poster.jpg`, the proof to `render/proof/`, and point `index.html` at `./poster.jpg`. Then `npm run build` and update this section with the platform and GPU names.

`public/poster.jpg` is the installed final and `index.html` points at it (`./poster.jpg`); the installer made both changes. When checking a deployed copy, look at the content type and size: `vite preview` answers an unknown URL like `/poster.jpg` with the HTML page (status 200, `text/html`) if the file is ever missing.

Re-run `node render/make_kits.mjs` after editing either Blender script so the kits embed the new version.

**What is in the site now:** `public/poster.jpg`, the Colab T4 final, shown only when scripting or WebGL is unavailable (the live page renders the Blender model in WebGL instead). It loads lazily, so the 573 KB is never fetched on a normal visit. `public/poster-preview.jpg` (1280 x 720, 24 samples, this VM's CPU, proof at `render/proof/poster-preview-proof.json`) is kept as the local iteration look and is no longer referenced by the page.

## Design skills applied

Hallmark built the page; the others were run over it afterwards.

- **Hallmark:** `sloplint --render` on the built site: 0 FAIL, 0 WARN. One waiver (77, the chapters are deliberately one short column beside a fixed product) and two dismissals (23, a 120 by 2 pixel loader bar; 28a, the lazy fallback poster is never the first paint). The earlier waiver for the radial glow was dropped when the glow was removed.
- **unslop** (polish pass, the page was already designed): UI weights 600 not 700; controls at a 12px radius instead of pills (the switch track stays round); trailing periods dropped from single-sentence captions; the accent bloom, the drifting dust and the idle float removed.
- **apple-design:** press feedback on pointer-down (`scale(0.97)`, 120ms); drag follows the pointer 1:1, rubber-bands at the limit and hands its release velocity to a critically damped spring; `prefers-contrast: more` tokens. Nothing on the page is translucent, so `prefers-reduced-transparency` has nothing to change.
- **improve-animations:** a read-only audit with three plans in `plans/`, all carried out by hand (not through its `execute` command). It found that drag-to-turn had never reached the model because a section covered the canvas; that is fixed.
- **mobile-native:** tap highlight off, `touch-action: manipulation`, hover gated to `(hover: hover) and (pointer: fine)`, no selection or callout on controls or the canvas, `overscroll-behavior: none`, `100svh` for the pinned layers, `viewport-fit=cover` with safe-area insets on the edges and the hero copy, a `theme-color`, and `interactive-widget=resizes-content`. The page has no text inputs.
- **review-animations:** **not run.** It is reserved for the user to invoke and this session could not call it. Run `/review-animations` if you want that review.

## Accessibility and fallbacks

- Every control has a `:focus-visible` ring. The switch is `role="switch"`, the finishes are a `radiogroup` with arrow keys, and the status notes are live regions.
- `prefers-reduced-motion`: no intro, no scroll damping, a shorter and non-bouncing return after a drag; the page still works.
- No scripting: the stage and giant type are hidden, the final poster shows at the top and the copy reads as a plain page.
- No WebGL (or the model fails to load): the giant type, the changing word and all copy still work, and the final poster stands in for the product during the hero.

## Placeholders to replace

The specs (40 mm beryllium dome, 48 dB, 60 hours, 262 g, Bluetooth 6) and the $449 price are invented for this study. Replace them with real numbers if the product becomes real, and point the pre-order button at a real endpoint.

## Verification, and what is not verified

Checked in Microsoft Edge on this machine with **software** WebGL (SwiftShader), because the machine has no GPU:

- Screenshots on the production build at 1440 x 900 and 390 x 844 across the chapters, and earlier at 1280 x 800 and 1920 x 1080.
- Served with `vite preview`: `/poster.jpg` returns 200 `image/jpeg` at 586,652 bytes, `/models/nocta.glb` returns 200 at 1,001,424 bytes, and the model loads with no console errors.
- Switch, finishes (mouse and arrow keys), pre-order note, drag-to-turn and focus exercised with and without reduced motion; no console errors.
- No-scripting and no-WebGL pages loaded: both request `poster.jpg` (200) and show the final, checked by eye.

Not checked: frame rate on a real GPU, real phones (touch feel, safe areas, the URL bar, sticky hover), Safari and Firefox. The final poster was rendered on a Colab T4 by someone else's run and checked here by its proof and by re-measuring the pixels; I did not watch it render. The drag spring was checked by a numeric simulation and a browser run at software-WebGL frame rates, not by feel.
