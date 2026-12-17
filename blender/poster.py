"""
NOCTA ONE poster: a Cycles render of the Blender model, in cold blue studio light.

Modes, on purpose:

  --final      The poster. Needs a CUDA or OptiX GPU and REFUSES to run without one. It is meant for
               Google Colab (T4) first and Kaggle (dual T4) as the backup, never this VM's CPU.
               Writes the image and a GPU proof file (device list, Blender version, timings, pixel stats).
  --rehearsal  The EXACT --final code path (same scene, same render settings, same denoiser, same pixel
               check, same proof writer) with one difference: Cycles renders on the CPU. Low samples and
               a small frame by default. It exists to prove the final path produces the intended look
               without a GPU, and it is labelled "not a final render" in its proof. Never a deliverable.
  --preview    The same path again under a different label, for composition iteration.
  --stats F    Print pixel statistics for an image file and exit 0 (looks right) or 4 (black or off-look).

Every mode ends by measuring the pixels it wrote. A black or off-look frame is rejected: the image is
renamed *.REJECTED.jpg, the proof records every attempt, and the process exits 4. A final that is not
checked is not a final.

Usage (after blender/build_nocta.py has written blender/nocta.blend):
    blender -b blender/nocta.blend -P blender/poster.py -- --final     --out poster.jpg --proof poster-gpu-proof.json
    blender -b blender/nocta.blend -P blender/poster.py -- --rehearsal --out poster-rehearsal.jpg
    blender -b blender/nocta.blend -P blender/poster.py -- --preview   --out poster-preview.jpg
    blender -b -P blender/poster.py -- --stats poster.jpg
Options: --samples N  --res WxH  --device OPTIX|CUDA  --yaw RADIANS  --inject-black-first | --inject-black-all (self-tests of the guard)
"""
import json
import math
import os
import platform
import sys
import time

import bpy

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default


FINAL = '--final' in ARGV
REHEARSAL = '--rehearsal' in ARGV and not FINAL
KIND = 'final' if FINAL else ('rehearsal' if REHEARSAL else 'preview')
KIND_LABEL = {
    'final': 'final',
    'rehearsal': 'final-path rehearsal on CPU (not a final render)',
    'preview': 'preview (not a final render)',
}[KIND]
OUT = os.path.abspath(arg('--out', {'final': 'poster.jpg', 'rehearsal': 'poster-rehearsal.jpg', 'preview': 'poster-preview.jpg'}[KIND]))
PROOF = os.path.abspath(arg('--proof', os.path.splitext(OUT)[0] + ('-gpu-proof.json' if FINAL else '-proof.json')))
SAMPLES = int(arg('--samples', 768 if FINAL else 24))
W, H = (int(v) for v in arg('--res', '3840x2160' if FINAL else '1280x720').lower().split('x'))
YAW = float(arg('--yaw', -0.5))
WANT_DEVICE = arg('--device', None)
INJECT_BLACK = 'all' if '--inject-black-all' in ARGV else ('first' if '--inject-black-first' in ARGV else None)  # self-tests of the guard

# The look envelope, measured on the reviewed preview (public/poster-preview.jpg: mean 36.6/255, p99 240,
# 56% of pixels above 8/255): silver headphones on deep blue. A frame outside it is not the poster.
LOOK = {'mean255': (15.0, 90.0), 'p99_255_min': 150.0, 'lit_fraction': (0.25, 0.95)}

scene = bpy.context.scene
PI = math.pi


def S(p):
    """Site space (Y up) to Blender space (Z up)."""
    return (float(p[0]), -float(p[2]), float(p[1]))


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h, a=1.0):
    h = h.lstrip('#')
    return tuple(lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (a,)


# ------------------------------------------------------------------ pixel check

def pixel_stats(path):
    """Measures the image file itself (what ships), in 0-255 display values."""
    import numpy as np
    img = bpy.data.images.load(path, check_existing=False)
    try:
        nch = int(img.channels)
        size = [int(img.size[0]), int(img.size[1])]
        buf = np.empty(size[0] * size[1] * nch, dtype=np.float32)
        img.pixels.foreach_get(buf)
    finally:
        bpy.data.images.remove(img)
    px = buf.reshape(-1, nch)[:, :3]
    nan = int(np.count_nonzero(~np.isfinite(px)))
    px = np.nan_to_num(px, nan=0.0, posinf=1.0, neginf=0.0)
    lum = px @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return {
        'size': size,
        'mean255': round(float(px.mean()) * 255, 3),
        'max255': round(float(px.max()) * 255, 1),
        'p50_255': round(float(np.percentile(lum, 50)) * 255, 2),
        'p99_255': round(float(np.percentile(lum, 99)) * 255, 2),
        'lit_fraction': round(float((lum > 8 / 255).mean()), 4),
        'non_finite_pixels': nan,
    }


def judge(st):
    """Returns (ok, reasons). Black, blown-out and washed-out frames all fail."""
    why = []
    lo, hi = LOOK['mean255']
    if not lo <= st['mean255'] <= hi:
        why.append('mean %.2f/255 is outside %s-%s' % (st['mean255'], lo, hi))
    if st['p99_255'] < LOOK['p99_255_min']:
        why.append('p99 %.1f/255 is below %s (no highlights)' % (st['p99_255'], LOOK['p99_255_min']))
    lo, hi = LOOK['lit_fraction']
    if not lo <= st['lit_fraction'] <= hi:
        why.append('lit fraction %.3f is outside %s-%s' % (st['lit_fraction'], lo, hi))
    return (not why, why)


def stats_cli():
    path = os.path.abspath(arg('--stats'))
    st = pixel_stats(path)
    ok, why = judge(st)
    print('NOCTA_STATS', json.dumps({'file': os.path.basename(path), 'stats': st, 'look_ok': ok, 'reasons': why}))
    sys.exit(0 if ok else 4)


# ------------------------------------------------------------------ compute device

def setup_device():
    """Returns a dict describing what will render. In --final mode, exits if there is no GPU."""
    cy = scene.cycles
    prefs = bpy.context.preferences.addons['cycles'].preferences
    info = {'requested': 'GPU' if FINAL else 'CPU', 'devices': [], 'compute_device_type': 'NONE'}
    if FINAL or WANT_DEVICE:
        chosen = None
        for dt in ([WANT_DEVICE] if WANT_DEVICE else ['OPTIX', 'CUDA']):
            try:
                prefs.compute_device_type = dt
            except TypeError:
                continue
            (prefs.refresh_devices if hasattr(prefs, 'refresh_devices') else prefs.get_devices)()
            gpus = [d for d in prefs.devices if d.type == dt]
            if gpus:
                chosen = dt
                for d in prefs.devices:
                    d.use = d.type == dt  # every GPU of that kind, and never the CPU
                break
        info['compute_device_type'] = chosen or 'NONE'
        info['devices'] = [{'name': d.name, 'type': d.type, 'used': bool(d.use)} for d in prefs.devices]
        if chosen:
            cy.device = 'GPU'
        elif FINAL:
            print('NOCTA_POSTER refusing to render the final poster: no CUDA or OptiX GPU is visible to Cycles.')
            print('NOCTA_POSTER devices seen:', info['devices'])
            print('NOCTA_POSTER run this on Google Colab (T4), or Kaggle (dual T4), not on a CPU.')
            sys.exit(3)
    else:
        cy.device = 'CPU'
    info['cycles_device'] = cy.device
    return info


# ------------------------------------------------------------------ the set

def build_set():
    rig = bpy.data.objects.new('poster_rig', None)
    scene.collection.objects.link(rig)
    for o in list(scene.objects):
        if o.parent is None and o is not rig and o.type in {'MESH', 'EMPTY'}:
            o.parent = rig
    rig.rotation_euler = (0, 0, YAW)  # a three-quarter turn, as on the page

    # Floor: dark glossy glass-black, so the product stands on its own reflection.
    floor_y = -1.05
    bpy.ops.mesh.primitive_plane_add(size=60, location=S((0, floor_y, 0)), rotation=(0, 0, 0))
    floor = bpy.context.object
    floor.name = 'poster_floor'
    fm = bpy.data.materials.new('poster_floor')
    fm.use_nodes = True
    b = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = hexc('#060c24')
    b.inputs['Roughness'].default_value = 0.07
    b.inputs['Metallic'].default_value = 0.0
    floor.data.materials.append(fm)

    # The ring light and the mark glow harder than the page's tone-mapped version, as Cycles has no bloom.
    for name, strength in (('ring_light', 40.0), ('emblem_light', 18.0)):
        m = bpy.data.materials.get(name)
        if m:
            bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs['Emission Strength'].default_value = strength

    # World: a deep cold-blue gradient, brightest low behind the product (the page's own bloom).
    w = bpy.data.worlds.new('poster_world')
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    bg = nt.nodes.new('ShaderNodeBackground')
    out = nt.nodes.new('ShaderNodeOutputWorld')
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = hexc('#050a1e')
    ramp.color_ramp.elements[1].position = 0.55
    ramp.color_ramp.elements[1].color = hexc('#0d2a78')
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.55
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])

    def area(name, loc, size, power, colour, target=(0, 0.95, 0)):
        d = bpy.data.lights.new(name, 'AREA')
        d.shape = 'RECTANGLE'
        d.size, d.size_y = size
        d.energy = power
        d.color = colour[:3]
        o = bpy.data.objects.new(name, d)
        scene.collection.objects.link(o)
        o.location = S(loc)
        t = bpy.data.objects.new(name + '_aim', None)
        scene.collection.objects.link(t)
        t.location = S(target)
        c = o.constraints.new('TRACK_TO')
        c.target, c.track_axis, c.up_axis = t, 'TRACK_NEGATIVE_Z', 'UP_Y'
        return o

    area('key', (-6.0, 6.5, 6.0), (6.0, 4.0), 2600, (0.80, 0.90, 1.0))      # cool top-left softbox
    area('rim_right', (7.5, 3.0, -4.5), (3.0, 7.0), 3400, (0.30, 0.50, 1.0))  # blue strip behind, right
    area('rim_left', (-7.5, 2.0, -4.0), (3.0, 6.0), 1800, (0.45, 0.65, 1.0))
    area('top', (0.0, 9.0, 1.5), (7.0, 7.0), 1400, (0.85, 0.92, 1.0))
    area('floor_bounce', (0.0, -0.4, 9.0), (10.0, 1.6), 600, (0.5, 0.65, 1.0))

    cam_d = bpy.data.cameras.new('poster_cam')
    cam_d.lens_unit = 'FOV'
    cam_d.angle = math.radians(27)
    cam_d.sensor_fit = 'VERTICAL'
    cam = bpy.data.objects.new('poster_cam', cam_d)
    scene.collection.objects.link(cam)
    cam.location = S((0.6, 1.5, 16.5))
    aim = bpy.data.objects.new('poster_cam_aim', None)
    scene.collection.objects.link(aim)
    aim.location = S((0.0, 0.85, 0.0))
    tc = cam.constraints.new('TRACK_TO')
    tc.target, tc.track_axis, tc.up_axis = aim, 'TRACK_NEGATIVE_Z', 'UP_Y'
    scene.camera = cam


def configure_render(dev, denoise='OIDN', black=False):
    """Everything that is not the path-tracing kernels is the same on every machine.

    The denoiser is Open Image Denoise on the host CPU (never OptiX), and the compositor and sequencer are
    switched off. Blender 5.3 turns the compositor on in every scene with compositor_device = GPU, which on
    a headless GPU server is a second GPU pipeline the poster does not need. The only device-dependent part
    left is the path tracer itself.
    """
    cy = scene.cycles
    scene.render.engine = 'CYCLES'
    cy.samples = SAMPLES
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.01
    cy.use_denoising = denoise != 'NONE'
    if denoise != 'NONE':
        cy.denoiser = 'OPENIMAGEDENOISE'
        cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
        cy.denoising_prefilter = 'ACCURATE'
        cy.denoising_quality = 'HIGH'
        if hasattr(cy, 'denoising_use_gpu'):
            cy.denoising_use_gpu = False
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    if hasattr(scene.render, 'compositor_device'):
        scene.render.compositor_device = 'CPU'
    cy.glossy_bounces = 8
    cy.max_bounces = 10
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.sample_clamp_indirect = 8.0
    scene.render.resolution_x, scene.render.resolution_y = W, H
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = -30.0 if black else 0.0  # -30 only in the --inject-black-* self-tests
    scene.view_settings.gamma = 1.0
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 94
    scene.render.filepath = OUT


def render_attempt(dev, label, denoise, black=False):
    configure_render(dev, denoise, black)
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    seconds = round(time.time() - t0, 1)
    st = pixel_stats(OUT)
    ok, why = judge(st)
    return {'attempt': label, 'denoiser': 'OPENIMAGEDENOISE (CPU)' if denoise != 'NONE' else 'none', 'render_seconds': seconds,
            'stats': st, 'look_ok': ok, 'reasons': why, 'self_test_black': black}


def main():
    if '--stats' in ARGV:
        stats_cli()
    dev = setup_device()
    build_set()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    # Attempt 1 is the recipe. Attempt 2 drops the denoiser, so a black frame can be pinned on it.
    plan = [('1 denoised (Open Image Denoise, CPU)', 'OIDN'), ('2 no denoiser', 'NONE')]
    attempts = []
    ok = False
    for i, (label, denoise) in enumerate(plan):
        a = render_attempt(dev, label, denoise, black=INJECT_BLACK == 'all' or (INJECT_BLACK == 'first' and i == 0))
        attempts.append(a)
        print('NOCTA_POSTER attempt', label, 'look_ok =', a['look_ok'], json.dumps(a['stats']), a['reasons'])
        if a['look_ok']:
            ok = True
            break
    final = attempts[-1]
    seconds = round(sum(a['render_seconds'] for a in attempts), 1)
    rejected = None
    if not ok:
        rejected = os.path.splitext(OUT)[0] + '.REJECTED' + os.path.splitext(OUT)[1]
        os.replace(OUT, rejected)
    cy_prefs = bpy.context.preferences.addons['cycles'].preferences
    proof = {
        'kind': KIND_LABEL,
        'output': os.path.basename(OUT) if ok else os.path.basename(rejected),
        'accepted': ok,
        'blender': bpy.app.version_string,
        'python': platform.python_version(),
        'host': platform.platform(),
        'engine': 'CYCLES',
        'cycles_device': dev['cycles_device'],
        'compute_device_type': dev['compute_device_type'],
        'devices': dev['devices'],
        'denoiser': 'OPENIMAGEDENOISE' if final['denoiser'].startswith('OPEN') else 'none',
        'compositing': {'use_compositing': scene.render.use_compositing, 'compositor_device': getattr(scene.render, 'compositor_device', None)},
        'color': {'view_transform': scene.view_settings.view_transform, 'look': scene.view_settings.look,
                  'exposure': scene.view_settings.exposure, 'display_device': scene.display_settings.display_device},
        'samples': SAMPLES,
        'resolution': [W, H],
        'render_seconds': seconds,
        'pixel_stats': final['stats'],
        'look_envelope': LOOK,
        'look_ok': ok,
        'attempts': attempts,
        'rendered_at_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
    }
    with open(PROOF, 'w') as f:
        json.dump(proof, f, indent=2)
    print('NOCTA_POSTER', json.dumps(proof))
    if not ok:
        print('NOCTA_POSTER REJECTED: every attempt failed the pixel check. The image was kept as', rejected, 'and is not a poster.')
        sys.exit(4)


main()
