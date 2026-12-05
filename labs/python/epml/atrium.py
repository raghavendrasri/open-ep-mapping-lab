"""m30 sandbox (demo m30-d1): a simplified left atrium and its hidden-truth cases.

This is the reference implementation. The browser demo builds the same mesh and the same cases from
the same seed, and tests check that it does. Keep the two in step: change both, or neither.

Lengths in mm, times in ms, speeds in mm/ms (= m/s).
Axes: +x patient left, +y superior, +z anterior.
"""

import math

import numpy as np

from . import mapping as mp

# ---------------------------------------------------------------------------- sizes and sources

# Body: an ellipsoid with the mean volume and diameter of the left atrium in healthy controls on
# cardiac CT: 59.8 mL and 30.4 mm [taina2015]. The diameter is taken as anteroposterior, to be
# confirmed from the full text.
LA_VOLUME = 59.8e3          # mm^3
AP_DIAMETER = 30.4          # mm
LR_TO_SI = 27.0 / 22.0      # TODO(source): ratio of the left-right to the superior-inferior radius

# Pulmonary-vein openings: circles with the area of the mean oblong ostium, 17.0 x 10.5 mm on MR
# angiography [mlcochova2005].
VEIN_DIAMETER = math.sqrt(17.0 * 10.5)
# Entry angles of the left superior, right superior, right inferior and left inferior veins
# [mansour2004], read here as angles in the posterior view, counterclockwise from patient left.
VEIN_ANGLES = {"left superior vein": 32.0, "right superior vein": 131.0,
               "right inferior vein": 206.0, "left inferior vein": 329.0}
VEIN_POLAR = math.radians(50.0)   # TODO(source): angle of the vein centers from the posterior pole

MITRAL_DIAMETER = 22.0                  # TODO(source)
MITRAL_DIR = (0.12, -0.55, 0.83)        # anterior and inferior; TODO(source)
LAA_DIR = (0.85, 0.28, 0.45)            # appendage bump, anterior, left and superior; TODO(source)
LAA_AMP = 7.0                           # mm; TODO(source)
LAA_WIDTH = 0.27                        # rad; TODO(source)

# Conduction speeds: 1.0 m/s in normal-voltage and 0.6 m/s in low-voltage left atrium [heil2023].
NORMAL_SPEED = 1.0
SLOW_SPEED = 0.6
# Game choices for the cases (not physiological claims).
SCAR_RADIUS = 10.0
SLOW_RADIUS = 12.0
CASE_KINDS = ("source", "scar", "slow", "block")


def _unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def radii():
    """Ellipsoid radii (x, y, z) with the sourced volume and anteroposterior diameter."""
    rz = AP_DIAMETER / 2
    xy = 3 * LA_VOLUME / (4 * math.pi * rz)
    ry = math.sqrt(xy / LR_TO_SI)
    return np.array([LR_TO_SI * ry, ry, rz])


def openings():
    """Openings as (name, unit direction, center on the wall, radius in mm)."""
    R = radii()
    out = []
    for name, deg in VEIN_ANGLES.items():
        t = math.radians(deg)
        u = _unit([math.sin(VEIN_POLAR) * math.cos(t), math.sin(VEIN_POLAR) * math.sin(t), -math.cos(VEIN_POLAR)])
        out.append((name, u, R * u, VEIN_DIAMETER / 2))
    u = _unit(MITRAL_DIR)
    out.append(("mitral opening", u, R * u, MITRAL_DIAMETER / 2))
    return out


def _angle(a, b):
    return math.acos(max(-1.0, min(1.0, float(np.dot(_unit(a), _unit(b))))))


# ---------------------------------------------------------------------------- mesh

def simplified_atrium(subdivisions=5):
    """Return (verts [n, 3], tris [m, 3], dirs [n, 3]).

    Start from a unit icosphere (the same vertex order as the browser), place each vertex on the
    ellipsoid, push the appendage bump outward, and drop every triangle whose centroid lies within an
    opening's radius of its center. Vertices are renumbered in order of first use.
    """
    U, F = mp.icosphere(1.0, subdivisions)
    R, laa = radii(), _unit(LAA_DIR)
    X = np.empty_like(U)
    for i, u in enumerate(U):
        base = R * u
        bump = LAA_AMP * math.exp(-((_angle(u, laa) / LAA_WIDTH) ** 2))
        X[i] = base + bump * _unit(base)
    ops = openings()
    keep = []
    for f in F:
        c = X[list(f)].mean(axis=0)
        if all(np.linalg.norm(c - center) >= r for _, _, center, r in ops):
            keep.append(f)
    new_id, order, tris = {}, [], []
    for f in keep:
        g = []
        for v in f:
            if v not in new_id:
                new_id[v] = len(order)
                order.append(v)
            g.append(new_id[v])
        tris.append(g)
    return X[order], np.array(tris), U[order]


def edge_use(tris):
    """Map each undirected edge to the number of triangles that use it."""
    use = {}
    for t in tris:
        for i in range(3):
            a, b = int(t[i]), int(t[(i + 1) % 3])
            key = (min(a, b), max(a, b))
            use[key] = use.get(key, 0) + 1
    return use


def boundary_loops(tris):
    """Closed loops of boundary edges (edges used by one triangle), as lists of vertex indices."""
    nbr = {}
    for (a, b), n in edge_use(tris).items():
        if n == 1:
            nbr.setdefault(a, []).append(b)
            nbr.setdefault(b, []).append(a)
    loops, seen = [], set()
    for start in nbr:
        if start in seen:
            continue
        loop, prev, cur = [start], None, start
        seen.add(start)
        while True:
            nxt = [v for v in nbr[cur] if v != prev]
            if not nxt or nxt[0] == start:
                break
            prev, cur = cur, nxt[0]
            if cur in seen:
                break
            seen.add(cur)
            loop.append(cur)
        loops.append(loop)
    return loops


def region_of(direction, position):
    """Plain-language region of a point, for labels and screen-reader announcements."""
    for name, _, center, r in openings():
        if np.linalg.norm(np.asarray(position) - center) < r + 6.0:
            return "near the " + name
    if _angle(direction, LAA_DIR) < 1.3 * LAA_WIDTH:
        return "appendage"
    u = _unit(direction)
    names = [("lateral wall", u[0]), ("septum", -u[0]), ("roof", u[1]), ("floor", -u[1]),
             ("anterior wall", u[2]), ("posterior wall", -u[2])]
    return max(names, key=lambda p: p[1])[0]


# ---------------------------------------------------------------------------- random numbers

def mulberry32(seed):
    """The browser's random-number generator (mulberry32), so both sides draw the same numbers.

    `seed` is reduced like JavaScript's `seed | 0`. Returns a function giving floats in [0, 1).
    """
    a = int(seed) & 0xFFFFFFFF
    M = 0xFFFFFFFF

    def rand():
        nonlocal a
        a = (a + 0x6D2B79F5) & M
        t = ((a ^ (a >> 15)) * (1 | a)) & M
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & M)) & M) ^ t
        return ((t ^ (t >> 14)) & M) / 4294967296

    return rand


def case_seed(kind, seed):
    """Seed of the case generator: `seed * 2654435761 + 97 * (1 + index of the kind)`.

    Each kind gets its own stream, so the same seed gives different layouts for different kinds.
    """
    return int(seed) * 2654435761 + 97 * (1 + CASE_KINDS.index(kind))


# ---------------------------------------------------------------------------- cases

def far_from_openings(position, direction, margin):
    """True if a point is more than `margin` mm beyond every opening's rim and off the appendage."""
    return all(np.linalg.norm(position - c) > r + margin for _, _, c, r in openings()) \
        and _angle(direction, LAA_DIR) > LAA_WIDTH


def _pick(rand, n, ok):
    for _ in range(5000):
        v = int(rand() * n)
        if ok(v):
            return v
    raise RuntimeError("no vertex satisfies the case constraints")


def make_case(kind, seed, mesh=None, with_truth=True):
    """Build one hidden-truth case.

    Returns a dict with: kind, seed, pace (vertex), speed (per triangle, m/s), zone_tri and
    zone_vert (scar, slow zone or line of block), and T (true activation time per vertex, ms; inf
    where tissue does not conduct) if `with_truth`.
    """
    if kind not in CASE_KINDS:
        raise ValueError(f"unknown case kind: {kind}")
    X, F, U = mesh if mesh is not None else simplified_atrium()
    nV, nT = len(X), len(F)
    r = mulberry32(case_seed(kind, seed))
    speed = np.full(nT, NORMAL_SPEED)
    zone_tri = np.zeros(nT, bool)
    zone_vert = np.zeros(nV, bool)
    if kind == "source":
        pace = _pick(r, nV, lambda v: far_from_openings(X[v], U[v], 7.0))
    elif kind in ("scar", "slow"):
        center = _pick(r, nV, lambda v: far_from_openings(X[v], U[v], 11.0) and U[v][2] < 0.3)
        radius = SCAR_RADIUS if kind == "scar" else SLOW_RADIUS
        d = np.linalg.norm(X - X[center], axis=1)
        zone_vert = d < radius
        zone_tri = zone_vert[F].all(axis=1)
        speed[zone_tri] = 0.0 if kind == "scar" else SLOW_SPEED
        pace = _pick(r, nV, lambda v: far_from_openings(X[v], U[v], 7.0) and radius + 18 < d[v] < radius + 45)
    else:
        cdir = U[_pick(r, nV, lambda v: far_from_openings(X[v], U[v], 12.0))]
        rnd = [r() - 0.5, r() - 0.5, r() - 0.5]
        tang = _unit(np.cross(cdir, rnd))
        n = _unit(np.cross(cdir, tang))
        for k, t in enumerate(F):
            sd = U[t] @ n
            m = U[t].sum(axis=0)
            # A triangle is on the line if it crosses or touches the plane. The plane passes through the vertex at
            # its center, whose signed distance is a rounding error of about 1e-17. Counting distances within 1e-9
            # of zero as touching closes the line at that vertex and keeps Python and the browser from rounding it
            # to opposite signs.
            if sd.min() < 1e-9 and sd.max() > -1e-9 and _angle(m, cdir) < 0.55:
                zone_tri[k] = True
                zone_vert[t] = True
        speed[zone_tri] = 0.0
        side = _unit(cdir + 0.35 * n)
        best, pace = math.inf, -1
        for v in range(nV):
            a = _angle(U[v], side)
            if a < best and not zone_vert[v]:
                best, pace = a, v
    out = {"kind": kind, "seed": int(seed), "pace": int(pace), "speed": speed,
           "zone_tri": zone_tri, "zone_vert": zone_vert}
    if with_truth:
        out["T"] = mp.eikonal(X, F, pace, speed)
    return out
