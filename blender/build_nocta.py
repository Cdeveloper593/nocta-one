"""
NOCTA ONE: builds the headphones in Blender and exports public/models/nocta.glb.

Run headless:
    blender -b -P blender/build_nocta.py -- [--no-draco] [--out path/to/nocta.glb] [--blend path/to/nocta.blend]

Everything is made from code, with no imported assets. Units are the site's units.
Modelling space is the site's (three.js) space: Y up, the cup axis along X, +Z toward the viewer.
The glTF exporter's Y-up conversion maps Blender's Z-up straight back to it, so the helper S()
turns a site-space point into Blender space.

Objects (every one is its own named mesh, right side "_R", left side "_L" as a mirrored instance):
    headband, headband_pad, slider_R/L, yoke_R/L,
    cup_R/L (aluminium shell), cushion_R/L, driver_R/L (frame, dome, cloth), magnet_R/L (ring magnet, pole, coil),
    board_R/L (cancelling board, chips, cell, microphone ports), cap_R/L (touch plate),
    ring_R/L (emissive ring light, child of the cap), emblem_R/L (emissive crescent, child of the cap),
    anchor_* (empties the page uses to pin labels to parts).
"""
import math
import os
import sys

import bpy
import numpy as np

PI = math.pi
HERE = os.path.dirname(os.path.abspath(__file__))
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default


OUT_GLB = os.path.abspath(arg('--out', os.path.join(HERE, '..', 'public', 'models', 'nocta.glb')))
OUT_BLEND = os.path.abspath(arg('--blend', os.path.join(HERE, 'nocta.blend')))
TEX_DIR = os.path.join(HERE, 'tex')
DRACO = '--no-draco' not in ARGV

SY, SZ = 0.95, 0.78  # cup oval: height, depth
CUP_X = 1.59         # rim plane of the cup, from the centre line


def S(p):
    """Site space (Y up) to Blender space (Z up)."""
    return (float(p[0]), -float(p[2]), float(p[1]))


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'NONE'

# ------------------------------------------------------------------ colour and materials


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h):
    h = h.lstrip('#')
    return tuple(lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def put(node, names, value):
    """Set the first input that exists; Blender renames Principled sockets between releases."""
    for n in ([names] if isinstance(names, str) else names):
        s = node.inputs.get(n)
        if s is not None:
            s.default_value = value
            return s
    return None


def image_from_array(name, arr, colorspace):
    os.makedirs(TEX_DIR, exist_ok=True)
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = colorspace
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = arr
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(TEX_DIR, name + '.png')
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


def leather_normal(size=512, cells=40, strength=2.4, seed=11):
    """Pebbled grain as a tangent-space normal map. Tiles seamlessly."""
    rng = np.random.default_rng(seed)
    jit = rng.random((cells, cells, 2))
    yy, xx = np.mgrid[0:size, 0:size] / size * cells
    ix, iy = np.floor(xx).astype(int), np.floor(yy).astype(int)
    fx, fy = xx - ix, yy - iy
    d1 = np.full((size, size), 9.0)
    d2 = np.full((size, size), 9.0)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            cx, cy = (ix + ox) % cells, (iy + oy) % cells
            d = np.hypot(fx - (ox + jit[cy, cx, 0]), fy - (oy + jit[cy, cx, 1]))
            d2 = np.where(d < d1, d1, np.minimum(d2, d))
            d1 = np.minimum(d1, d)
    e = np.clip((d2 - d1) * 3.2, 0, 1)
    h = e * e * (3 - 2 * e)
    h += (rng.random((size, size)) - 0.5) * 0.04
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([-dx * strength * 8, -dy * strength * 8, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def turned_metal_rough(h=512, w=8):
    """glTF packing: R unused, G roughness, B metalness. Stripes run along V: spun metal on a lathe disc."""
    rng = np.random.default_rng(5)
    y = np.arange(h)
    ring = 0.5 + 0.5 * np.sin(y * (2 * PI / 16))
    rough = 0.27 + ring * 0.12 + (rng.random(h) - 0.5) * 0.06
    img = np.ones((h, w, 3), np.float32)
    img[..., 1] = rough[:, None]
    img[..., 2] = 1.0
    return img


def pcb_color(size=512, seed=3):
    """Deep blue mask, gold traces and pads."""
    rng = np.random.default_rng(seed)
    img = np.zeros((size, size, 3), np.float32)
    img[:] = hexc('#0b2160')[:3]
    gold, blue = np.array(hexc('#c8a84a')[:3]), np.array(hexc('#6f86c8')[:3])
    pad = np.array(hexc('#e0c262')[:3])

    def stamp(x, y, r, col):
        x0, x1 = max(0, int(x - r)), min(size, int(x + r) + 1)
        y0, y1 = max(0, int(y - r)), min(size, int(y + r) + 1)
        img[y0:y1, x0:x1] = col

    for _ in range(90):
        x, y = rng.random() * size, rng.random() * size
        col = gold if rng.random() > 0.3 else blue
        r = 1 + rng.random() * 1.5
        for _ in range(3 + int(rng.random() * 4)):
            ln = 15 + rng.random() * 80
            horiz = rng.random() > 0.5
            sgn = 1 if rng.random() > 0.5 else -1
            nx, ny = (x + sgn * ln, y) if horiz else (x, y + sgn * ln)
            for t in np.linspace(0, 1, int(ln) + 2):
                stamp(x + (nx - x) * t, y + (ny - y) * t, r, col)
            x, y = nx, ny
        stamp(x, y, 2.5, pad)
    for _ in range(70):
        stamp(rng.random() * size, rng.random() * size, 2 + rng.random() * 2, pad)
    return img


_mats = {}


def mat(name, color, metal=0.0, rough=0.5, coat=None, sheen=None, emit=None, normal=None, mr_tex=None,
        base_tex=None, thin_film=None, cull=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    put(b, 'Base Color', hexc(color) if isinstance(color, str) else color)
    put(b, 'Metallic', metal)
    put(b, 'Roughness', rough)
    if coat:
        put(b, ['Coat Weight', 'Clearcoat'], coat[0])
        put(b, ['Coat Roughness', 'Clearcoat Roughness'], coat[1])
    if sheen:
        put(b, ['Sheen Weight', 'Sheen'], sheen[0])
        put(b, 'Sheen Roughness', sheen[1])
        put(b, 'Sheen Tint', hexc(sheen[2]))
    if emit:
        put(b, ['Emission Color', 'Emission'], hexc(emit[0]))
        put(b, 'Emission Strength', emit[1])
    if thin_film:
        put(b, 'Thin Film Thickness', thin_film[0])
        put(b, 'Thin Film IOR', thin_film[1])
    if normal is not None:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = normal[0]
        tn.interpolation = 'Linear'
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = normal[1]
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if mr_tex is not None:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = mr_tex
        sp = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tn.outputs['Color'], sp.inputs['Color'])
        nt.links.new(sp.outputs['Green'], b.inputs['Roughness'])
        nt.links.new(sp.outputs['Blue'], b.inputs['Metallic'])
    if base_tex is not None:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = base_tex
        nt.links.new(tn.outputs['Color'], b.inputs['Base Color'])
    m.use_backface_culling = cull
    _mats[name] = m
    return m


def make_materials():
    leather_img = image_from_array('leather_normal', leather_normal(), 'Non-Color')
    turned_img = image_from_array('turned_metal_mr', turned_metal_rough(), 'Non-Color')
    pcb_img = image_from_array('pcb_color', pcb_color(), 'sRGB')
    mat('alu_shell', '#dfe6f1', metal=1, rough=0.33, coat=(0.55, 0.18))
    mat('alu_plate', '#dfe6f1', metal=1, rough=1.0, mr_tex=turned_img)
    mat('trim_metal', '#e9eef7', metal=1, rough=0.26)
    mat('band_coat', '#c9d3e4', metal=0.7, rough=0.4, coat=(0.45, 0.3))
    mat('leather', '#aeb9cc', metal=0, rough=0.52, sheen=(0.7, 0.45, '#9db8ff'), normal=(leather_img, 0.7))
    mat('cloth', '#0a0f1e', rough=0.92)
    mat('driver_frame', '#10141f', metal=0.7, rough=0.42, coat=(0.3, 0.3))
    mat('driver_dome', '#d3dcec', metal=1, rough=0.2, thin_film=(380.0, 1.7))
    mat('magnet_metal', '#b9c3d3', metal=1, rough=0.24)
    mat('pole_dark', '#2a3140', metal=1, rough=0.38)
    mat('copper', '#c3683b', metal=1, rough=0.3)
    mat('pcb', '#0b2160', metal=0.25, rough=0.45, base_tex=pcb_img)
    mat('chip', '#0a0c14', metal=0.5, rough=0.4)
    mat('foil', '#aab6c9', metal=0.85, rough=0.42)
    mat('back_dark', '#0e121c', metal=0.6, rough=0.6)
    mat('mic_hole', '#04060b', metal=0, rough=1.0)
    mat('ring_light', '#000000', rough=0.5, emit=('#9fe8ff', 6.0))
    mat('emblem_light', '#000000', rough=0.5, emit=('#bfe6ff', 5.0), cull=False)


# ------------------------------------------------------------------ geometry accumulator


class Builder:
    """Collects grids of points with analytic normals, then writes one Blender mesh."""

    def __init__(self):
        self.P, self.N, self.UV, self.F, self.FM, self.mats = [], [], [], [], [], []
        self.n = 0

    def mi(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    @staticmethod
    def _diff(a, axis, closed):
        if closed:
            core = a.take(range(a.shape[axis] - 1), axis=axis)
            d = (np.roll(core, -1, axis=axis) - np.roll(core, 1, axis=axis)) * 0.5
            return np.concatenate([d, d.take([0], axis=axis)], axis=axis)
        return np.gradient(a, axis=axis)

    def grid(self, pts, uv, material, closed=(False, False), normals=None, expect=None, at=None):
        pts = np.asarray(pts, float)
        R, C, _ = pts.shape
        ng = np.cross(self._diff(pts, 0, closed[0]), self._diff(pts, 1, closed[1]))
        ln = np.linalg.norm(ng, axis=2)
        for i in range(R):  # collapsed rows (poles) borrow the neighbouring row's normal
            if (ln[i] < 1e-10).all():
                j, step = (i + 1, 1) if i + 1 < R else (i - 1, -1)
                while 0 <= j < R and (ln[j] < 1e-10).all():
                    j += step
                ng[i], ln[i] = ng[j], ln[j]
        ln = np.maximum(ln, 1e-12)
        mid = at or ((R // 2, C // 2) if normals is not None else (R // 2, 0))
        if normals is not None:
            nn = np.asarray(normals, float)
            flip = float(np.dot(ng[mid], nn[mid])) < 0
        else:
            nn = ng / ln[..., None]
            flip = expect is not None and float(np.dot(nn[mid], expect)) < 0
            if flip:
                nn = -nn  # the winding flips with the normals
        base = self.n
        self.P.append(pts.reshape(-1, 3))
        self.N.append(nn.reshape(-1, 3))
        self.UV.append(np.asarray(uv, float).reshape(-1, 2))
        mi = self.mi(material)
        close = 1e-9
        for i in range(R - 1):
            for j in range(C - 1):
                q = [(base + i * C + j, pts[i, j]), (base + (i + 1) * C + j, pts[i + 1, j]),
                     (base + (i + 1) * C + j + 1, pts[i + 1, j + 1]), (base + i * C + j + 1, pts[i, j + 1])]
                keep = [q[0]]
                for k in range(1, 4):  # collapse coincident corners (poles, tips) into triangles
                    if np.linalg.norm(q[k][1] - keep[-1][1]) > close:
                        keep.append(q[k])
                if len(keep) > 1 and np.linalg.norm(keep[-1][1] - keep[0][1]) < close:
                    keep.pop()
                if len(keep) < 3:
                    continue
                face = tuple(v for v, _ in keep)
                self.F.append(face[::-1] if flip else face)
                self.FM.append(mi)
        self.n += R * C

    def start(self):
        return self.n

    def transform(self, start, rot=None, offset=(0, 0, 0)):
        """Rotate then move everything added since `start`."""
        P = np.concatenate(self.P)
        N = np.concatenate(self.N)
        if rot is not None:
            P[start:] = P[start:] @ rot.T
            N[start:] = N[start:] @ rot.T
        P[start:] += np.asarray(offset, float)
        self.P, self.N = [P], [N]

    def to_object(self, name, location=(0, 0, 0)):
        P = np.concatenate(self.P)
        N = np.concatenate(self.N)
        UV = np.concatenate(self.UV)
        Pb = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
        Nb = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
        me = bpy.data.meshes.new(name)
        me.from_pydata(Pb.tolist(), [], [tuple(int(i) for i in f) for f in self.F])
        me.update()
        uvl = me.uv_layers.new(name='UVMap')
        vi = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', vi)
        uvl.data.foreach_set('uv', UV[vi].ravel().astype(np.float32))
        me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
        me.polygons.foreach_set('material_index', np.array(self.FM, np.int32))
        me.normals_split_custom_set_from_vertices(Nb.tolist())
        for m in self.mats:
            me.materials.append(_mats[m])
        ob = bpy.data.objects.new(name, me)
        ob.location = S(location)
        scene.collection.objects.link(ob)
        return ob


# ------------------------------------------------------------------ primitives


def lathe(B, profile, material, oval=True, segs=128, org=(0, 0, 0), uv_tile=(1, 1)):
    """Surface of revolution about +X. profile is [(radius, height)]; height runs along +X.
    The surface faces to the right of the walk (so a disc facing +X is walked from rim to centre).
    Repeat a point to make a hard edge."""
    pts = [tuple(p) for p in profile]
    strips, cur = [], [pts[0]]
    for p in pts[1:]:
        if abs(p[0] - cur[-1][0]) < 1e-9 and abs(p[1] - cur[-1][1]) < 1e-9:
            if len(cur) > 1:
                strips.append(cur)
            cur = [p]
        else:
            cur.append(p)
    if len(cur) > 1:
        strips.append(cur)
    sy, sz = (SY, SZ) if oval else (1.0, 1.0)
    ang = np.linspace(0, 2 * PI, segs + 1)
    for s in strips:
        if max(abs(p[0]) for p in s) < 1e-9:
            continue  # a strip lying on the axis has no surface
        r = np.array([p[0] for p in s])[:, None]
        h = np.array([p[1] for p in s])[:, None]
        P = np.zeros((len(s), segs + 1, 3))
        P[..., 0] = org[0] + h
        P[..., 1] = org[1] - r * np.sin(ang)[None, :] * sy
        P[..., 2] = org[2] + r * np.cos(ang)[None, :] * sz
        arc = np.concatenate([[0], np.cumsum(np.hypot(np.diff(r[:, 0]), np.diff(h[:, 0])))])
        UV = np.zeros((len(s), segs + 1, 2))
        UV[..., 0] = (ang / (2 * PI))[None, :] * uv_tile[0]
        UV[..., 1] = arc[:, None] * uv_tile[1]
        m = len(s) // 2
        t = np.array([r[min(m + 1, len(s) - 1), 0] - r[max(m - 1, 0), 0], h[min(m + 1, len(s) - 1), 0] - h[max(m - 1, 0), 0]])
        # The outside is on the right of the walk through (radius, height): normal = axis*(-dr) + radial*(dh).
        expect = np.array([-t[0], 0.0, t[1]])  # radial at angle 0 is +Z
        B.grid(P, UV, material, closed=(False, True), expect=expect)


def torus(B, R, r, tube, seg, material, oval=True, sx=1.0, org=(0, 0, 0), uv_scale=(1, 1)):
    """A ring about +X, the same parameterisation as three's TorusGeometry: u runs round the ring, v round the tube."""
    sy, sz = (SY, SZ) if oval else (1.0, 1.0)
    u = np.linspace(0, 2 * PI, seg + 1)[None, :]
    v = np.linspace(0, 2 * PI, tube + 1)[:, None]
    rho = R + r * np.cos(v)
    P = np.zeros((tube + 1, seg + 1, 3))
    P[..., 0] = org[0] + sx * r * np.sin(v) + 0 * u
    P[..., 1] = org[1] + sy * rho * np.sin(u)
    P[..., 2] = org[2] - sz * rho * np.cos(u)
    UV = np.zeros((tube + 1, seg + 1, 2))
    UV[..., 0] = (u / (2 * PI)) * uv_scale[0] + 0 * v
    UV[..., 1] = (v / (2 * PI)) * uv_scale[1] + 0 * u
    expect = np.array([0, 0, -1.0])  # at v=0, u=0 the outside points toward -Z
    B.grid(P, UV, material, closed=(True, True), expect=expect, at=(0, 0))


def rbox(B, centre, dims, radius, material, arc=3):
    """A rounded box with exact normals: every vertex sits `radius` from an inner box."""
    h = np.array(dims, float) / 2
    inner = h - radius

    def samples(hh):
        ii = hh - radius
        return np.concatenate([np.linspace(-hh, -ii, arc + 1), np.linspace(ii, hh, arc + 1)])

    for axis in range(3):
        for sgn in (-1, 1):
            ua, va = [k for k in range(3) if k != axis]
            U, V = samples(h[ua]), samples(h[va])
            P = np.zeros((len(U), len(V), 3))
            Nn = np.zeros_like(P)
            for a, uu in enumerate(U):
                for b, vv in enumerate(V):
                    p = np.zeros(3)
                    p[axis], p[ua], p[va] = sgn * h[axis], uu, vv
                    q = np.clip(p, -inner, inner)
                    d = p - q
                    n = d / np.linalg.norm(d)
                    P[a, b] = np.asarray(centre) + q + n * radius
                    Nn[a, b] = n
            UV = np.stack(np.meshgrid(np.linspace(0, 1, len(V)), np.linspace(0, 1, len(U))), -1)
            B.grid(P, UV, material, normals=Nn)


def squircle(count=44, n=4):
    a = np.linspace(0, 2 * PI, count + 1)
    c, s = np.cos(a), np.sin(a)
    e, k = 2 / n, 2 - 2 / n
    pts = np.stack([np.sign(c) * np.abs(c) ** e, np.sign(s) * np.abs(s) ** e], 1)
    nrm = np.stack([np.sign(c) * np.abs(c) ** k, np.sign(s) * np.abs(s) ** k], 1)
    return pts, nrm


def sweep(B, frames, prof, sizefn, material, uv_scale=(1, 1), caps=False):
    pts, nrm = prof
    Rn, Pn = len(frames), len(pts)
    pos, nor, uv = np.zeros((Rn, Pn, 3)), np.zeros((Rn, Pn, 3)), np.zeros((Rn, Pn, 2))
    arc = 0.0
    for i, f in enumerate(frames):
        w, t = sizefn(i / (Rn - 1))
        if i:
            arc += np.linalg.norm(f['p'] - frames[i - 1]['p'])
        pos[i] = f['p'] + np.outer(pts[:, 0] * w, f['u']) + np.outer(pts[:, 1] * t, f['v'])
        a, b = nrm[:, 0] / w, nrm[:, 1] / t
        l = np.hypot(a, b)
        l[l == 0] = 1
        nor[i] = (np.outer(a, f['u']) + np.outer(b, f['v'])) / l[:, None]
        uv[i, :, 0] = arc * uv_scale[0]
        uv[i, :, 1] = np.arange(Pn) / (Pn - 1) * uv_scale[1]
    B.grid(pos, uv, material, closed=(False, True), normals=nor)
    if caps:
        for end, sgn in ((0, -1), (Rn - 1, 1)):
            nbr = end + (1 if end == 0 else -1)
            tangent = sgn * (pos[end].mean(0) - pos[nbr].mean(0))
            tangent = -tangent if end == 0 else tangent
            tangent /= np.linalg.norm(tangent)
            if end == 0:
                tangent = -(pos[1].mean(0) - pos[0].mean(0))
                tangent /= np.linalg.norm(tangent)
            centre = pos[end].mean(0)
            G = np.stack([np.repeat(centre[None], Pn, 0), pos[end]])
            Nn = np.tile(tangent, (2, Pn, 1))
            UVc = np.stack([np.full((Pn, 2), 0.5), 0.5 + 0.5 * pts])
            B.grid(G, UVc, material, closed=(False, True), normals=Nn)


def catmull(ctrl, n):
    """Centripetal Catmull-Rom through ctrl, resampled to n+1 points evenly spaced by length."""
    P = [np.array(c, float) for c in ctrl]
    P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    dense = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        t0 = 0.0
        t1 = t0 + np.linalg.norm(p1 - p0) ** 0.5
        t2 = t1 + np.linalg.norm(p2 - p1) ** 0.5
        t3 = t2 + np.linalg.norm(p3 - p2) ** 0.5
        for t in np.linspace(t1, t2, 48, endpoint=(i == len(P) - 3)):
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            dense.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    dense = np.array(dense)
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))]
    s = np.linspace(0, seg[-1], n + 1)
    return [tuple(np.array([np.interp(si, seg, dense[:, 0]), np.interp(si, seg, dense[:, 1])])) for si in s]


def offset_profile(pts, d):
    out = []
    for i, p in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dy) or 1
        out.append((p[0] + dy / l * d, p[1] - dx / l * d))
    return out


def rot_from_to(a, b):
    a, b = np.asarray(a, float), np.asarray(b, float)
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3) if c > 0 else np.diag([1.0, -1.0, -1.0])
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1 / (1 + c))


smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

# ------------------------------------------------------------------ the parts of one cup (built facing +X)


def build_cushion():
    B = Builder()
    torus(B, 0.8, 0.2, tube=36, seg=160, material='leather', sx=0.92, org=(-0.17, 0, 0), uv_scale=(10, 2.6))
    return B


def build_shell():
    B = Builder()
    outer = catmull([(0.975, 0), (1.0, 0.03), (1.012, 0.12), (0.995, 0.24), (0.94, 0.34), (0.86, 0.415), (0.775, 0.452)], 44)
    inner = offset_profile(outer, -0.035)[::-1]
    lathe(B, outer, 'alu_shell', segs=128)
    lathe(B, inner, 'alu_shell', segs=128)
    rim = [(0.9575 - math.cos(PI * i / 12) * 0.0175, -math.sin(PI * i / 12) * 0.0175) for i in range(13)]
    lathe(B, rim, 'alu_shell', segs=128)
    lathe(B, [(0.775, 0.452), (0.775, 0.452), (0.74, 0.418)], 'alu_shell', segs=128)
    return B


def build_cap():
    B = Builder()
    pts = [(0.752, 0.452), (0.752, 0.452), (0.756, 0.463), (0.745, 0.47)]
    rs = list(np.arange(0.74, 0.52, -0.02)) + list(np.arange(0.52, 0.44, -0.004)) + list(np.arange(0.44, 0.0, -0.02)) + [0.0]
    for r in rs:
        dome = 0.01 * (1 - (r / 0.74) ** 2)
        chan = -0.011 * math.sin(PI * ((r - 0.46) / 0.04)) if 0.46 < r < 0.5 else 0.0
        pts.append((max(float(r), 0.0), 0.468 + dome + chan))
    lathe(B, pts, 'alu_plate', segs=128, uv_tile=(1, 1.35))
    lathe(B, [(0.0, 0.452), (0.75, 0.452)], 'back_dark', segs=96)  # faces -X, into the shell
    for ang, r in ((40, 0.62), (140, 0.62), (250, 0.62)):
        a = ang * PI / 180
        lathe(B, [(0.014, 0.4745), (0, 0.4745)], 'mic_hole', oval=False, segs=16, org=(0, math.cos(a) * r * SY, math.sin(a) * r * SZ))
    return B


def build_ring():
    B = Builder()
    torus(B, 0.766, 0.011, tube=8, seg=192, material='ring_light', org=(0.463, 0, 0))
    return B


def build_emblem():
    """The crescent mark, from two circles (as the page's old texture drew it), lying at x = 0.484."""
    B = Builder()
    Rr = 0.36 * 0.4
    c2, r2 = np.array([0.42 * Rr, 0.2 * Rr]), 0.86 * Rr  # the cut circle, in the mark's own x/y
    d = float(np.linalg.norm(c2))
    ex = c2 / d
    ey = np.array([-ex[1], ex[0]])
    a = (Rr ** 2 - r2 ** 2 + d ** 2) / (2 * d)
    hh = math.sqrt(max(Rr ** 2 - a ** 2, 0))
    p1, p2 = ex * a + ey * hh, ex * a - ey * hh

    def arc(centre, radius, pa, pb, through):
        """Points on a circle from pa to pb, taking the way round that passes the direction `through`."""
        ta, tb = math.atan2(pa[1] - centre[1], pa[0] - centre[0]), math.atan2(pb[1] - centre[1], pb[0] - centre[0])
        tq = math.atan2(through[1], through[0])
        ccw = (tq - ta) % (2 * PI) <= (tb - ta) % (2 * PI)
        span = (tb - ta) % (2 * PI) if ccw else -((ta - tb) % (2 * PI))
        return [(centre[0] + radius * math.cos(ta + span * k / 60), centre[1] + radius * math.sin(ta + span * k / 60)) for k in range(61)]

    outer = arc(np.zeros(2), Rr, p1, p2, -ex)  # the far side of the big circle
    inner = arc(c2, r2, p1, p2, -ex)           # the cut circle's edge, inside the big one
    to_world = lambda pts: np.array([[0.484, y, -x] for x, y in pts])  # mark x -> world -Z, mark y -> world Y
    P = np.stack([to_world(outer), to_world(inner)])
    UV = np.zeros((2, 61, 2))
    B.grid(P, UV, 'emblem_light', normals=np.tile([1.0, 0, 0], (2, 61, 1)))
    return B


def build_board():
    B = Builder()
    lathe(B, [(0, -0.015), (0.72, -0.015), (0.72, -0.015), (0.72, 0.015), (0.72, 0.015), (0, 0.015)], 'pcb', segs=96, org=(0.38, 0, 0), uv_tile=(1, 0.7))
    for y, z, sy, sz in ((0.12, 0.2, 0.16, 0.18), (-0.3, 0.1, 0.1, 0.12), (0.3, -0.22, 0.12, 0.1), (-0.05, -0.28, 0.14, 0.09), (-0.42, -0.2, 0.08, 0.08)):
        rbox(B, (0.415, y, z), (0.04, sy, sz), 0.008, 'chip', arc=2)
    rbox(B, (0.335, 0, 0), (0.06, 0.92, 0.52), 0.02, 'foil', arc=3)
    for ang in (25, 100, 205, 290):
        a = ang * PI / 180
        lathe(B, [(0, -0.025), (0.04, -0.025), (0.04, -0.025), (0.04, 0.025), (0.04, 0.025), (0, 0.025)], 'trim_metal', oval=False, segs=20,
              org=(0.42, math.cos(a) * 0.6 * SY, math.sin(a) * 0.6 * SZ))
    return B


def build_magnet():
    B = Builder()
    box = lambda r0, r1, h: [(r1, -h), (r1, -h), (r1, h), (r1, h), (r0, h), (r0, h), (r0, -h), (r0, -h), (r1, -h)]
    lathe(B, box(0.3, 0.52, 0.05), 'magnet_metal', oval=False, segs=128, org=(0.24, 0, 0))
    pole = [(0.3, -0.04), (0.3, -0.04), (0.3, 0.06), (0.3, 0.06), (0.0, 0.06), (0.0, 0.06), (0.0, -0.04), (0.0, -0.04), (0.3, -0.04)]
    lathe(B, pole, 'pole_dark', oval=False, segs=96, org=(0.24, 0, 0))
    torus(B, 0.4, 0.034, tube=14, seg=128, material='copper', oval=False, org=(0.17, 0, 0), uv_scale=(6, 1))
    torus(B, 0.4, 0.034, tube=14, seg=128, material='copper', oval=False, org=(0.115, 0, 0), uv_scale=(6, 1))
    return B


def build_driver():
    B = Builder()
    frame = [(0.66, -0.04), (0.66, -0.04), (0.66, 0.05), (0.66, 0.05), (0.57, 0.05), (0.57, 0.05), (0.57, -0.04), (0.57, -0.04), (0.66, -0.04)]
    lathe(B, frame, 'driver_frame', oval=False, segs=128, org=(0.1, 0, 0))
    dome = []
    for r in np.arange(0, 0.6001, 0.008):
        t = r / 0.52
        d = -0.075 * max(0.0, 1 - t * t) ** 0.85 if r < 0.52 else 0.0
        rib = 0.004 * math.cos(r * 90) if r < 0.5 else 0.0
        roll = 0.02 * math.sin((r - 0.52) / 0.08 * PI) if r >= 0.52 else 0.0
        dome.append((float(r), d + rib + roll))
    lathe(B, dome, 'driver_dome', oval=False, segs=96, org=(0.115, 0, 0))
    lathe(B, [(0.0, 0.0), (0.64, 0.0)], 'cloth', oval=False, segs=96, uv_tile=(1, 1))
    return B


# ------------------------------------------------------------------ the frame: yoke, band, pad, slider

A_, B_, YC = 1.9, 2.4, 0.55
TH0 = 19.5 * PI / 180
TH1 = PI - TH0


def ell(th):
    return np.array([A_ * math.cos(th), YC + B_ * math.sin(th), 0.0])


def tan(th):
    t = np.array([-A_ * math.sin(th), B_ * math.cos(th), 0.0])
    return t / np.linalg.norm(t)


def frame_at(th, off=0.0):
    T = tan(th)
    v = np.array([T[1], -T[0], 0.0])
    return {'p': ell(th) + v * off, 'u': np.array([0.0, 0.0, 1.0]), 'v': v}


def build_yoke():
    B = Builder()
    hx, Ry, Rz = CUP_X + 0.23, 1.04, 0.85
    frames = []
    for i in range(90):
        psi = math.radians(-96 + 192 * i / 89)
        p = np.array([hx, Ry * math.cos(psi), Rz * math.sin(psi)])
        T = np.array([0.0, -Ry * math.sin(psi), Rz * math.cos(psi)])
        T /= np.linalg.norm(T)
        frames.append({'p': p, 'u': np.array([1.0, 0, 0]), 'v': np.array([0.0, T[2], -T[1]])})
    sweep(B, frames, squircle(40, 4), lambda s: (0.11, 0.05), 'trim_metal', caps=True)
    for sgn in (-1, 1):
        psi = sgn * math.radians(96)
        y, z = Ry * math.cos(psi), Rz * math.sin(psi)
        direction = np.array([0.0, -y, -z])
        direction /= np.linalg.norm(direction)
        s = B.start()
        lathe(B, [(0, -0.05), (0.075, -0.05), (0.075, -0.05), (0.075, 0.05), (0.075, 0.05), (0, 0.05)], 'trim_metal', oval=False, segs=28)
        B.transform(s, rot_from_to([1, 0, 0], direction), (hx, y + direction[1] * 0.03, z + direction[2] * 0.03))
    rbox(B, (hx + 0.015, Ry + 0.07, 0), (0.3, 0.3, 0.3), 0.1, 'trim_metal', arc=4)
    return B


def build_band():
    B = Builder()
    frames = [frame_at(TH0 + (TH1 - TH0) * i / 179) for i in range(180)]
    sweep(B, frames, squircle(44, 4), lambda s: (0.15 + 0.03 * math.sin(PI * s), 0.05), 'band_coat', caps=True)
    return B


def build_pad():
    B = Builder()
    a0, a1 = 48 * PI / 180, 132 * PI / 180
    frames = [frame_at(a0 + (a1 - a0) * i / 89, -0.15) for i in range(90)]
    size = lambda s: (0.15 * (0.55 + 0.45 * smooth(0, 0.18, math.sin(PI * s))), 0.085 * (0.45 + 0.55 * smooth(0, 0.25, math.sin(PI * s))))
    sweep(B, frames, squircle(40, 3), size, 'leather', uv_scale=(2.4, 2.2), caps=True)
    return B


def build_slider():
    B = Builder()
    E = frame_at(TH0)
    d = -tan(TH0)
    frames = [{'p': E['p'] + d * (0.3 * i / 11), 'u': E['u'].copy(), 'v': E['v'].copy()} for i in range(12)]
    sweep(B, frames, squircle(30, 4), lambda s: (0.15, 0.047), 'trim_metal', caps=True)
    return B


# ------------------------------------------------------------------ assemble


def link(ob):
    return ob


def pair(name, builder, origin=(0, 0, 0), parent=None):
    """Right object plus a mirrored instance for the left, sharing one mesh."""
    right = builder.to_object(name + '_R', origin)
    left = bpy.data.objects.new(name + '_L', right.data)
    left.location = S((-origin[0], origin[1], origin[2]))
    left.scale = (-1, 1, 1)
    scene.collection.objects.link(left)
    if parent:
        right.parent, left.parent = parent
        right.location = left.location = (0, 0, 0)
        left.scale = (1, 1, 1)  # the mirror comes from the parent
    return right, left


def empty(name, parent, local):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.05
    scene.collection.objects.link(e)
    e.parent = parent
    e.location = S(local)
    return e


make_materials()

root_empty = None
single = lambda name, builder: builder.to_object(name)

single('headband', build_band())
single('headband_pad', build_pad())
pair('slider', build_slider())
pair('yoke', build_yoke())

cup = (CUP_X, 0, 0)
shell = pair('cup', build_shell(), cup)
cushion = pair('cushion', build_cushion(), cup)
driver = pair('driver', build_driver(), cup)
magnet = pair('magnet', build_magnet(), cup)
board = pair('board', build_board(), cup)
cap = pair('cap', build_cap(), cup)
pair('ring', build_ring(), parent=cap)
pair('emblem', build_emblem(), parent=cap)

# anchors the page pins its labels to (local to each part, on the right cup)
empty('anchor_cushion', cushion[0], (-0.17, -0.9, 0))
empty('anchor_shell', shell[0], (0.2, -0.93, 0))
empty('anchor_plate', cap[0], (0.47, 0.68, 0))
empty('anchor_board', board[0], (0.4, 0.66, 0))
empty('anchor_magnet', magnet[0], (0.24, -0.49, 0))
empty('anchor_driver', driver[0], (0.1, 0.62, 0))
empty('anchor_plate_centre', cap[0], (0.5, 0, 0))
empty('anchor_rim', shell[0], (0.3, SY, 0))

# ------------------------------------------------------------------ report, save, export

objs = [o for o in scene.objects]
verts = sum(len(o.data.vertices) for o in {o.data: o for o in objs if o.type == 'MESH'}.values())
print('NOCTA_BUILD objects:', len(objs), 'unique-mesh vertices:', verts)

bpy.ops.file.pack_all()
os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
want = dict(
    filepath=OUT_GLB, export_format='GLB', export_yup=True, export_apply=True, export_materials='EXPORT',
    export_image_format='AUTO', export_texcoords=True, export_normals=True, export_tangents=False,
    export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False,
    export_extras=False, use_selection=False, export_draco_mesh_compression_enable=DRACO,
    export_draco_mesh_compression_level=7, export_draco_position_quantization=14,
    export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
)
have = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
dropped = sorted(k for k in want if k not in have)
if dropped:
    print('NOCTA_BUILD exporter options not in this Blender:', dropped)
bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in have})
print('NOCTA_BUILD wrote', OUT_GLB, os.path.getsize(OUT_GLB), 'bytes; draco =', DRACO)
