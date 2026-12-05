"""m30 sandbox, stage 1: the simplified atrium and its hidden-truth cases (labs/python/epml/atrium.py).

The browser demo must reproduce this mesh and these cases from the same seed (stage 2 adds those
checks). Here we check the reference itself: sizes against their sources, a clean mesh, and cases
that behave as described.
"""

import math

import numpy as np
import pytest

from epml import atrium as at
from epml import mapping as mp


@pytest.fixture(scope="module")
def mesh():
    return at.simplified_atrium()


def test_random_numbers_match_the_browser():
    """mulberry32 gives the same floats as the browser's JavaScript version (values from Node)."""
    fixtures = {
        1 * 2654435761 + 6: [0.16232171771116555, 0.6516768319997936, 0.9524078955873847,
                             0.9164889811072499, 0.9183877906762064],
        3 * 2654435761 + 4: [0.14472481608390808, 0.7680204946082085, 0.36458860198035836,
                             0.8198391553014517, 0.4654974837321788],
        42 * 2654435761 + 5: [0.7440379990730435, 0.7458256119862199, 0.1607583644799888,
                              0.22167867445386946, 0.7303370966110379],
        1 * 7919 + 17: [0.05638388451188803, 0.9311983487568796, 0.08584768604487181],
    }
    for seed, expected in fixtures.items():
        r = at.mulberry32(seed)
        assert [r() for _ in expected] == expected


def test_size_matches_its_sources():
    """Volume 59.8 mL and anteroposterior diameter 30.4 mm [taina2015]; vein openings with the area
    of a 17.0 x 10.5 mm ostium [mlcochova2005]."""
    rx, ry, rz = at.radii()
    assert 4 / 3 * math.pi * rx * ry * rz == pytest.approx(59.8e3, rel=1e-12)
    assert 2 * rz == pytest.approx(30.4)
    assert rx / ry == pytest.approx(at.LR_TO_SI)
    assert math.pi * (at.VEIN_DIAMETER / 2) ** 2 == pytest.approx(math.pi * 17.0 * 10.5 / 4)


def test_mesh_is_a_clean_surface_with_five_openings(mesh):
    X, F, U = mesh
    assert 8000 < len(X) < 11000
    assert set(at.edge_use(F).values()) == {1, 2}, "every edge is shared by one or two triangles"
    assert len(at.boundary_loops(F)) == 5, "four vein openings and the mitral opening"
    n = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]])
    assert np.all((n * X[F].mean(axis=1)).sum(axis=1) > 0), "every triangle faces outward"
    assert (0.5 * np.linalg.norm(n, axis=1)).min() > 0.05, "no degenerate triangles"
    assert np.allclose(np.linalg.norm(U, axis=1), 1.0)
    # One connected piece.
    nbr = [[] for _ in X]
    for a, b in at.edge_use(F):
        nbr[a].append(b)
        nbr[b].append(a)
    seen, stack = {0}, [0]
    while stack:
        for w in nbr[stack.pop()]:
            if w not in seen:
                seen.add(w)
                stack.append(w)
    assert len(seen) == len(X)


def test_openings_have_their_sourced_size(mesh):
    """The rim of each opening sits at its radius from its center (to within mesh resolution)."""
    X, F, _ = mesh
    loops = at.boundary_loops(F)
    for name, _, center, r in at.openings():
        rim = min(loops, key=lambda loop: np.linalg.norm(X[loop].mean(axis=0) - center))
        d = np.linalg.norm(X[rim] - center, axis=1)
        assert 2 * d.mean() == pytest.approx(2 * r, rel=0.03), name


def test_vein_positions_follow_their_entry_angles():
    """Veins sit on the posterior wall at the entry angles of [mansour2004], read in the posterior
    view: superior veins above, inferior below, left veins on the left."""
    for name, u, _, _ in at.openings():
        if "vein" not in name:
            continue
        assert u[2] < 0, f"{name} is on the posterior wall"
        angle = math.degrees(math.atan2(u[1], u[0])) % 360
        assert angle == pytest.approx(at.VEIN_ANGLES[name])
        assert (u[1] > 0) == ("superior" in name)
        assert (u[0] > 0) == name.startswith("left")


def test_cases_are_reproducible_and_varied(mesh):
    layouts = {}
    for kind in at.CASE_KINDS:
        paces = []
        for seed in range(1, 7):
            a = at.make_case(kind, seed, mesh, with_truth=False)
            b = at.make_case(kind, seed, mesh, with_truth=False)
            assert a["pace"] == b["pace"] and np.array_equal(a["zone_tri"], b["zone_tri"])
            paces.append(a["pace"])
            layouts[(kind, seed)] = a
        assert len(set(paces)) >= 5, f"{kind}: new seeds give new layouts"
    # The same seed gives different layouts for different kinds.
    assert len({layouts[(k, 1)]["pace"] for k in at.CASE_KINDS}) == len(at.CASE_KINDS)


@pytest.mark.parametrize("kind", at.CASE_KINDS)
def test_case_truth_behaves_as_described(mesh, kind):
    X, F, U = mesh
    for seed in (1, 2):
        c = at.make_case(kind, seed, mesh)
        T, p = c["T"], c["pace"]
        assert T[p] == 0 and not c["zone_vert"][p]
        assert at.far_from_openings(X[p], U[p], 7.0)
        assert 40 < np.max(T[np.isfinite(T)]) < 150, "total activation time is in a sane range"
        if kind == "source":
            assert not c["zone_tri"].any() and np.isfinite(T).all()
        if kind == "scar":
            assert np.all(c["speed"][c["zone_tri"]] == 0)
            # Vertices whose every triangle is scar are never reached; all others are.
            live = np.zeros(len(X), bool)
            live[F[c["speed"] > 0].ravel()] = True
            assert np.all(np.isinf(T[~live])) and np.all(np.isfinite(T[live]))
            assert (~live).sum() > 50
        if kind == "slow":
            assert np.all(c["speed"][c["zone_tri"]] == at.SLOW_SPEED) and np.isfinite(T).all()
            uniform = mp.eikonal(X, F, p, at.NORMAL_SPEED)
            assert np.all(T >= uniform - 1e-9), "slowing a zone never makes activation earlier"
            assert np.max(T - uniform) > 3.0, "and it delays the tissue beyond it"
        if kind == "block":
            assert np.all(c["speed"][c["zone_tri"]] == 0)
            # Like scar: vertices that touch a conducting triangle activate; only vertices inside the line do not.
            live = np.zeros(len(X), bool)
            live[F[c["speed"] > 0].ravel()] = True
            assert np.all(np.isfinite(T[live])) and np.all(np.isinf(T[~live]))
            # Across the line, close neighbors activate far apart: the wave has to go around.
            on = [v for v in np.where(c["zone_vert"])[0] if np.isfinite(T[v])]
            lag = max(abs(T[a] - T[b]) for a in on for b in on if np.linalg.norm(X[a] - X[b]) < 2.0)
            assert lag > 10.0


def test_regions_are_named(mesh):
    X, _, U = mesh
    names = {at.region_of(U[v], X[v]) for v in range(0, len(X), 7)}
    expected = {"roof", "floor", "septum", "lateral wall", "anterior wall", "posterior wall", "appendage"}
    assert expected <= names
    assert any(n.startswith("near the ") and "vein" in n for n in names)
