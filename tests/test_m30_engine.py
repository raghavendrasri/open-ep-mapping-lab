"""m30 sandbox, stage 2: the browser engine (demos/m30-common.js) against the Python reference.

The reference is labs/python/epml/atrium.py (mesh and cases) and labs/python/epml/mapping.py (eq-m30-eikonal,
-projection, -idw, -cv-plane, -errors). The engine must build the same mesh and the same cases from the same seed,
and compute the same maps and errors. Its eikonal solver visits vertices in order of arrival instead of sweeping
until nothing changes, so its times differ from the reference by rounding-level amounts; the tolerances below come
from measuring that difference (0.17 ms at most on 24 cases, with total activation times of 70-83 ms).
"""

import json
import math
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from epml import atrium as at
from epml import mapping as mp
from epml import voltage as vo

ROOT = Path(__file__).resolve().parents[1]
ENGINE = (ROOT / "demos" / "m30-common.js").as_posix()
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")


def run_js(body, tmp_path):
    """Run an ES-module snippet with the engine imported as `m`; it must write its result with `out(value)`."""
    result = tmp_path / "out.json"
    script = f"""
import * as m from "{ENGINE}";
import {{ writeFileSync }} from "node:fs";
const fin = (a) => Array.from(a, (x) => (Number.isFinite(x) ? x : null));
const out = (v) => writeFileSync("{result.as_posix()}", JSON.stringify(v));
{body}
"""
    subprocess.run(["node", "--input-type=module", "-e", script], check=True, cwd=ROOT, capture_output=True, text=True)
    return json.loads(result.read_text())


def arr(values):
    return np.array([np.inf if v is None else v for v in values], float)


@pytest.fixture(scope="module")
def mesh():
    return at.simplified_atrium()


def test_random_numbers_and_seeds_match(tmp_path):
    js = run_js("""
const seqs = {}; for (const s of [1, 42, 7919 + 17, 3 * 2654435761 + 4]) { const r = m.mulberry32(s); seqs[s] = [r(), r(), r(), r()]; }
const seeds = {}; for (const k of m.CASE_KINDS) for (const s of [1, 2, 99]) seeds[k + s] = m.caseSeed(k, s);
out({ seqs, seeds });""", tmp_path)
    for s, values in js["seqs"].items():
        r = at.mulberry32(int(s))
        assert values == [r() for _ in values]
    for k in at.CASE_KINDS:
        for s in (1, 2, 99):
            assert js["seeds"][f"{k}{s}"] == at.case_seed(k, s)


def test_mesh_matches(mesh, tmp_path):
    X, F, U = mesh
    js = run_js("""
const M = m.simplifiedAtrium();
out({ X: M.X, tris: M.tris, dirs: M.dirs, radii: m.radii(), openings: m.openings(), area: Array.from(M.area) });""", tmp_path)
    assert np.array_equal(np.array(js["tris"]), F)
    assert np.allclose(js["X"], X, atol=1e-9) and np.allclose(js["dirs"], U, atol=1e-12)
    assert np.allclose(js["radii"], at.radii(), rtol=1e-14)
    for o, (name, u, center, r) in zip(js["openings"], at.openings()):
        assert o["name"] == name and np.allclose(o["center"], center) and o["radius"] == pytest.approx(r)
    area = 0.5 * np.linalg.norm(np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]), axis=1)
    assert np.allclose(js["area"], area)


def test_cases_match(mesh, tmp_path):
    X, F, U = mesh
    js = run_js("""
const M = m.simplifiedAtrium(), res = {};
for (const k of m.CASE_KINDS) for (const s of [1, 2]) {
  const c = m.makeCase(k, s, M);
  res[k + s] = { pace: c.pace, zoneTri: Array.from(c.zoneTri), zoneVert: Array.from(c.zoneVert), speed: Array.from(c.speed), T: fin(c.T) };
}
out(res);""", tmp_path)
    for kind in at.CASE_KINDS:
        for seed in (1, 2):
            ref, got = at.make_case(kind, seed, mesh), js[f"{kind}{seed}"]
            assert got["pace"] == ref["pace"], (kind, seed)
            assert np.array_equal(np.array(got["zoneTri"], bool), ref["zone_tri"]), (kind, seed)
            assert np.array_equal(np.array(got["zoneVert"], bool), ref["zone_vert"]), (kind, seed)
            assert np.array_equal(got["speed"], ref["speed"])
            T, Tref = arr(got["T"]), ref["T"]
            fin = np.isfinite(Tref)
            assert np.array_equal(np.isfinite(T), fin), "the same tissue is unreached"
            d = np.abs(T[fin] - Tref[fin])
            assert d.max() < 0.3 and d.mean() < 0.02, (kind, seed, d.max(), d.mean())


def test_distances_along_the_wall_match(mesh, tmp_path):
    X, F, _ = mesh
    picks = [(17, [0.2, 0.3, 0.5]), (9001, [1 / 3, 1 / 3, 1 / 3]), (15000, [0.9, 0.05, 0.05])]
    js = run_js(f"""
const M = m.simplifiedAtrium(), picks = {json.dumps(picks)};
out(picks.map(([k, b]) => {{ const q = m.pointOn(M, k, b); return {{ q, d: fin(m.distanceFrom(M, q, k)) }}; }}));""", tmp_path)
    for (k, b), got in zip(picks, js):
        q = np.asarray(b) @ X[F[k]]
        assert np.allclose(got["q"], q)
        ref = mp.eikonal(X, F, F[k], 1.0, t0=np.linalg.norm(X[F[k]] - q, axis=1))
        d = np.abs(arr(got["d"]) - ref)
        assert d.max() < 0.3 and d.mean() < 0.02


def test_projection_matches(mesh, tmp_path):
    X, F, _ = mesh
    rng = np.random.default_rng(3)
    pts = (X[rng.integers(0, len(X), 12)] + rng.normal(0, 3.0, (12, 3))).tolist()
    js = run_js(f"""
const M = m.simplifiedAtrium();
out({json.dumps(pts)}.map((p) => m.projectToWall(M, p)));""", tmp_path)
    q_ref, idx_ref = mp.project_to_mesh(np.array(pts), X, F)
    for got, q, k, p in zip(js, q_ref, idx_ref, pts):
        assert np.allclose(got["q"], q, atol=1e-9)
        assert got["tri"] == k or np.isclose(np.linalg.norm(np.array(got["q"]) - p), np.linalg.norm(q - p))
        assert np.allclose(np.asarray(got["bary"]) @ X[F[got["tri"]]], got["q"])


def test_map_equations_match(tmp_path):
    rng = np.random.default_rng(5)
    dist = rng.uniform(0.5, 40, (25, 7))
    dist[3, 2] = 0.0                                  # an exact hit
    vals = rng.uniform(-20, 60, 7)
    xy = rng.uniform(-8, 8, (9, 2))
    times = 12 + xy @ np.array([0.8, -0.5]) + rng.normal(0, 0.2, 9)
    truth = rng.uniform(0, 80, 40)
    est = truth + rng.normal(0, 4, 40)
    js = run_js(f"""
const d = {json.dumps(dist.tolist())}, v = {json.dumps(vals.tolist())};
out({{ idw2: m.idw(d, v, 2), idw3: m.idw(d, v, 3), vel: m.planeFitVelocity({json.dumps(xy.tolist())}, {json.dumps(times.tolist())}),
  rmse: m.rmse({json.dumps(est.tolist())}, {json.dumps(truth.tolist())}), fill: m.fillDistance({json.dumps(dist.T.tolist())}) }});""", tmp_path)
    assert np.allclose(js["idw2"], mp.idw(dist, vals, 2.0)) and np.allclose(js["idw3"], mp.idw(dist, vals, 3.0))
    assert js["idw3"][3] == pytest.approx(vals[2])
    assert np.allclose(js["vel"], mp.plane_fit_velocity(xy, times))
    assert js["rmse"] == pytest.approx(mp.rmse(est, truth))
    assert js["fill"] == pytest.approx(mp.fill_distance(dist.T))


def test_voltage_scale_and_electrograms(tmp_path):
    """Spec §5: normal tissue at random orientation has a median bipolar amplitude of 1.44 mV [kapa2014]. The traces
    use the m22 front model; the unipolar steepest downstroke falls on the local activation time."""
    js = run_js("""
const amps = []; for (let k = 0; k < 360; k++) { const e = m.electrograms(0, 1.0, m.HEIGHT, (Math.PI * (k + 0.5)) / 360); amps.push(Math.max(...e.bip) - Math.min(...e.bip)); }
const e = m.electrograms(37.3, 0.6, m.HEIGHT, 0);
const far = m.electrograms(0, 1.0, m.HEIGHT + 4, 0);
import("./demos/m22-common.js").then((m22) => out({ median: m.median(amps), lat: m22.steepestDownstroke(e.t, e.uni),
  along: Math.max(...e.bip) - Math.min(...e.bip), across: (() => { const x = m.electrograms(0, 1, m.HEIGHT, Math.PI / 2); return Math.max(...x.bip) - Math.min(...x.bip); })(),
  far: Math.max(...far.bip) - Math.min(...far.bip), acal: m.ACAL }));""", tmp_path)
    assert js["median"] == pytest.approx(1.44, rel=0.02)
    assert js["lat"] == pytest.approx(37.3, abs=0.05)
    assert js["across"] < 1e-9 < js["along"], "a bipole across the wavefront sees nothing (m23)"
    # Far field: raising the electrode from 1 to 5 mm scales the bipolar amplitude as eq-m23-amplitude says.
    assert js["far"] / js["along"] == pytest.approx(vo.bipolar_pp(5, 2) / vo.bipolar_pp(1, 2), rel=0.01)


def test_acquisition_errors_have_the_set_size(tmp_path):
    """eq-m30-localization: mean position error as set; breathing along the caudal axis, A = half the excursion."""
    js = run_js("""
const M = m.simplifiedAtrium(), C = m.makeCase("source", 1, M), r = m.mulberry32(11);
const exact = []; for (let i = 0; i < 15; i++) { const [k, b] = m.randomSurfacePoint(M, r); const q = m.acquire(M, C, k, b, { meanError: 0, breathing: 0, orientation: "along", rule: "uni" }, r); exact.push([q.posErr, q.lat - q.trueLat]); }
const errs = []; for (let i = 0; i < 3000; i++) { const s = 0.73 / (2 * Math.sqrt(2 / Math.PI)); errs.push(Math.hypot(s * m.gauss(r), s * m.gauss(r), s * m.gauss(r))); }
const br = []; for (let i = 0; i < 40; i++) { const [k, b] = m.randomSurfacePoint(M, r); const q = m.acquire(M, C, k, b, { meanError: 0, breathing: 4.9, orientation: "along", rule: "uni" }, r); br.push([q.measured[0] - q.p[0], q.measured[1] - q.p[1], q.measured[2] - q.p[2]]); }
const a = () => m.acquire(M, C, 500, [0.2, 0.3, 0.5], { meanError: 0.73, breathing: 4.9, orientation: "random", rule: "bip" }, m.mulberry32(5));
const x = a(), y = a();
out({ exact, meanErr: errs.reduce((s, e) => s + e, 0) / errs.length, br, same: [x.lat, x.volt, ...x.q].join() === [y.lat, y.volt, ...y.q].join() });""", tmp_path)
    for pos_err, lat_err in js["exact"]:
        assert pos_err < 1e-9 and abs(lat_err) < 0.05
    assert js["meanErr"] == pytest.approx(0.73, rel=0.05)
    br = np.array(js["br"])
    assert np.allclose(br[:, [0, 2]], 0) and np.all(np.abs(br[:, 1]) <= 4.9 / 2 + 1e-12)
    assert js["same"], "the same seed gives the same point"


def test_maps_match_and_challenges_respond(tmp_path):
    """computeMaps against mapping.idw, rmse and fill_distance on the same points; then each challenge passes when
    the reader maps the right place densely, and the line of block shows its smoothing error."""
    js = run_js("""
const M = m.simplifiedAtrium(), set = { meanError: 0.73, breathing: 4.9, orientation: "random", rule: "uni" };
const C = m.makeCase("source", 1, M), r = m.mulberry32(21), P = [];
for (let i = 0; i < 30; i++) { const [k, b] = m.randomSurfacePoint(M, r); P.push(m.acquire(M, C, k, b, set, r)); }
const maps = m.computeMaps(M, C, P, 3);
const near = (kase, n, rad, rr, s) => { const c = kase.kind === "source" ? M.X[kase.pace] : M.X[kase.center]; const pts = [];
  for (let i = 0; pts.length < n && i < 50000; i++) { const [k, b] = m.randomSurfacePoint(M, rr); if (m.norm(m.sub(m.pointOn(M, k, b), c)) < rad) pts.push(m.acquire(M, kase, k, b, s, rr)); } return pts; };
const res = {};
const S = m.makeCase("source", 2, M); { const pts = near(S, 15, 15, m.mulberry32(1), set); res.source = m.challenge(M, S, pts, m.computeMaps(M, S, pts)); }
const L = m.makeCase("slow", 1, M); { const pts = m.updateVelocities(M, near(L, 45, 14, m.mulberry32(2), { ...set, breathing: 0 })); res.slow = m.challenge(M, L, pts, m.computeMaps(M, L, pts)); }
const Sc = m.makeCase("scar", 1, M); { const pts = near(Sc, 90, 16, m.mulberry32(3), { ...set, orientation: "along" }); const mp4 = m.computeMaps(M, Sc, pts, 4); res.scar = m.challenge(M, Sc, pts, mp4); res.scarFar = pts.filter((q) => q.far).map((q) => [q.farDist, q.volt]); }
{ const rr = m.mulberry32(6), pts = []; for (let i = 0; i < 220; i++) { const [k, b] = m.randomSurfacePoint(M, rr); pts.push(m.acquire(M, C, k, b, { ...set, breathing: 0 }, rr)); }
  m.updateVelocities(M, pts); res.uniformSpeed = m.median(pts.filter((q) => Number.isFinite(q.speed)).map((q) => q.speed)); }
const B = m.makeCase("block", 1, M); { const pts = []; const rr = m.mulberry32(4); for (let i = 0; i < 120; i++) { const [k, b] = m.randomSurfacePoint(M, rr); pts.push(m.acquire(M, B, k, b, set, rr)); } res.block = m.challenge(M, B, pts, m.computeMaps(M, B, pts)); }
out({ dist: P.map((q) => fin(q.dist)), lat: P.map((q) => q.lat), T: fin(C.T), lat3: fin(maps.lat), rmse: maps.rmse, fill: maps.fill, res });""", tmp_path)
    dist = np.array([arr(d) for d in js["dist"]])
    lat = mp.idw(dist.T, js["lat"], 3.0)
    assert np.allclose(arr(js["lat3"]), lat)
    T = arr(js["T"])
    assert js["rmse"] == pytest.approx(mp.rmse(lat, T))
    assert js["fill"] == pytest.approx(mp.fill_distance(dist))
    res = js["res"]
    assert res["source"]["pass"] and res["source"]["distance"] < 10
    assert res["slow"]["pass"] and res["slow"]["medianInside"] < 0.8
    # In uniform 1.0 m/s tissue, plane fits over the whole atrium read close to 1.0 m/s.
    assert 0.85 < res["uniformSpeed"] < 1.25
    assert res["scar"]["dice"] > 0.4
    # On scar, the far field fades with distance from working tissue: deeper than 4 mm, points read below the
    # 0.27 mV mark; right at the edge they can read as normal (the edge effect in spec §0).
    far = np.array(res["scarFar"])
    assert np.all(far[far[:, 0] > 4, 1] < 0.27) and (far[:, 0] > 4).sum() >= 3
    assert np.corrcoef(far[:, 0], np.log(far[:, 1]))[0, 1] < -0.8
    assert res["block"]["rmseNear"] > 2 * res["block"]["rmseElsewhere"], "interpolation smooths across the line"
