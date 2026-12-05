# m30 sandbox spec · "Map it yourself" (demo m30-d1) and the Sandbox page

Stage 3 plan (demos). Status: **go-ahead from the author on 2026-11-30.** The answers to the questions in
§10 are my recommended defaults; the author can change any of them at a stage review.

Author decisions so far (2026-11-29):
- The sandbox is m30's planned demo m30-d1. This is not a new module, so the curriculum does not change.
- It is 3D from the start, using three.js vendored in `vendor/`. This answers outline question 3.
- It appears in two places: inside m30, and on its own full-screen page linked from the home page.
- This spec comes first; no code is written until it is approved.
- 2026-11-30: after trying the prototype, the author said to go ahead.

## 0. What the prototype showed (2026-11-29)

A private prototype page (not in the repo) ran the whole loop: a 3D atrium, hidden truth, clicking for
points, electrograms, maps, Reveal and the challenges. Findings that change this spec:

- **Speed.** It loads in under a second, and a point takes about 50 ms in headless Chromium with software
  WebGL. The hidden truth takes milliseconds to compute in the browser, so the cases are **computed in
  the browser** from a seed, not shipped as a data file. That gives any number of layouts, and no data
  budget is needed. A Python reference (`epml/atrium.py`) defines the same meshes and cases; tests check
  that the browser reproduces them.
- **Interpolation power.** With p = 2, far points blur the whole map on a closed surface. p = 3 about
  halved the LAT error (4.6 → 2.5 ms with 150 points in one case). The default is now 3.
- **Scar challenge.** Even careful mapping only reached a Dice overlap of 0.5–0.65: scar edges read high
  because of the far field from nearby tissue and the interpolation. The pass mark is now 0.5, with a
  60-point budget, and the feedback explains the edge effect.
- **Display.** The inside of the atrium is drawn dark, so openings read as holes. Reveal turns the view
  to face the hidden feature.
- **Breathing.** m30 writes breathing as $A\sin(2\pi t/T_{\text{resp}})$ about the mean position.
  Shechter 2004 reports a 4.9 mm caudal shift on inspiration, which is a peak-to-peak excursion, so
  $A = 2.45$ mm. The slider shows the excursion.

Demos m30-d2 ("How many points?") and m30-d3 ("Same tissue, different voltage") stay as the outline
plans them: 2D canvas, precomputed curves.

## 1. What the reader does

1. **Pick a case.** Each case is a simulated left atrium with a hidden activation pattern.
2. **Take points.** Click or tap the surface. The catheter "touches" that spot. The system records:
   - a position, with localization error and breathing motion;
   - a unipolar and a bipolar electrogram;
   - an activation time (LAT) and a bipolar voltage, annotated from those electrograms.
3. **Watch the maps grow** as points are added: the LAT map with isochrones, the voltage map, and
   conduction-velocity arrows.
4. **Reveal the truth.** The true activation is shown side by side with the map, along with an
   error map and a score.
5. **Try a challenge** (Sandbox page): find the source, outline the scar, or catch the slow zone,
   each within a set number of points.

The sandbox only maps. It has no ablation, lesion or treatment tools (CLAUDE.md §2: out of scope).

## 2. Screens

**Main view (3D).** The atrium is shaded by the chosen map. The view shows:
- acquired points as dots, at the measured position;
- a thin line from each dot to where it was projected onto the wall;
- a crosshair at the center of the view, for keyboard acquisition.

The reader can rotate, zoom and reset the view.

**View presets and names** (added 2026-12-01 at the author's request; tried in the prototype):
- **Presets:** AP, RAO 30°, LAO 45°, left lateral (LL), right lateral (RL), PA, superior and inferior.
- **Naming rule:** views are named as in fluoroscopy, by where the detector sits. AP means it faces the
  chest, LAO that it is over the left side of the chest, RAO over the right [us6049732]. That patent lists
  RAO 30 or 45, AP and LAO 30 or 45 as the frequently used views, which gives the RAO 30° and LAO 45°
  presets. The angle from AP is a suffix (RAO30), and views a C-arm cannot reach are allowed as virtual
  views [us6625482]. So past 90° the names continue (LAO 120°) up to PA at 180°.
- **Tilt:** cranial is toward the head and caudal toward the feet. This naming needs a source;
  `TODO(source)`.
- **Live name:** the current view's name updates as the reader rotates, for example "LAO 21° ·
  Cranial 14°". The matching preset button is highlighted.
- **Orientation figure:** a small human figure in the corner turns with the view.
  - Front cues: face with eyes and nose, feet pointing forward, and a red heart on the chest, left of
    the midline.
  - Back cue: dark hair at the back of the head.
  - "L" and "R" mark the patient's sides.
  - It is our own drawing (CLAUDE.md §4: no vendor screenshots or icons).

**Side panel.**
- **Electrogram of the last point:** unipolar and bipolar traces, with the annotation marker
  (canvas, existing `plot.js`).
- **Readouts:** number of points, fill distance $h$ (always shown), LAT RMSE and slow-zone
  velocity error (shown only after Reveal).
- **Map selector:** LAT, voltage, velocity arrows, truth (after Reveal), error $\lvert\hat T - T\rvert$
  (after Reveal).

**Controls** (all keyboard-reachable; values with units):

| Control | Range | Default | Source of default |
| --- | --- | --- | --- |
| Case | 4 cases + free mapping | Find the source | — |
| Mean position error | 0–3 mm | 0.73 mm | Magnetic system in vivo [gepstein1997]. Preset "impedance" 2 mm [wittkampf1999] |
| Breathing excursion (peak to peak) | 0–10 mm | 4.9 mm, along the caudal axis ($A$ = half of it) | Mean caudal motion on inspiration [shechter2004] |
| Catheter orientation | random / along the wavefront / across it | random | Shows the m23 effect [anter2016; takigawa2018] |
| Annotation rule | unipolar steepest downstroke / bipolar peak | unipolar | m22 equations |
| Interpolation power $p$ | 1–4 | 3 | Design default (eq-m30-idw); p = 2 blurs the map (§0) |
| Voltage cutoff | 0.1–1.0 mV | 0.27 mV, one of the marks (§5) | Marks at 0.2, 0.27 and 0.45 mV [kapa2014] |
| Auto-acquire | 10 / 50 / 100 random points, seeded | — | For quick play, testing and screen-reader users |

The mean position error is converted to a per-axis spread with $\sigma = \bar e / (2\sqrt{2/\pi})$,
the mean of a 3D Gaussian error. Breathing phase is drawn at random for each point, so no breathing
period is needed.

## 3. Model (badge: `simulation`)

| Step | Model | Equation | Already tested? |
| --- | --- | --- | --- |
| Ground truth | Eikonal activation on our mesh, from one pacing site at $t_0 = 0$. Normal tissue 1.0 m/s, slow zone 0.6 m/s [heil2023], scar 0 | eq-m30-eikonal | Yes (`epml/mapping.py`, `tests/test_m30_mapping.py`) |
| Position | True contact point plus Gaussian error plus breathing displacement | eq-m30-localization | Yes |
| Electrograms | Local plane-wave approximation: local speed and direction from the true activation gradient at the contact point, then the m22 unipolar and bipolar traces. Height 1 mm [riccio2021], spacing 2 mm [iafdb], front width 0.3 mm [loose2014; wang1991] (m03 defaults) | eq-m22-intrinsic, m23 amplitude equations | Equations yes; the 3D wrapper is new |
| On scar | No local signal. The far field from the nearest activating tissue is attenuated with distance, using the m23 height factor | m23 `heightFactor` | Equation yes; use is new |
| Projection | Measured point to the nearest point on the wall | eq-m30-projection | Yes |
| Map | Inverse-distance weighting with surface distances | eq-m30-idw | Yes |
| Velocity | Plane fit to nearby points | eq-m30-cv-plane | Yes |
| Score | LAT RMSE over all vertices; fill distance $h$ | eq-m30-errors | Yes |

The demo introduces no new equations. The only new code is glue: the 3D electrogram wrapper and the
far-field rule on scar. Both get numeric tests (§7).

**Assumptions** (listed under the demo, as CLAUDE.md §4 requires):
- One beat, paced from a hidden site. Eikonal spread with isotropic speed (no fiber direction) and a
  sharp scar border (no partial conduction).
- Electrograms from a local plane-wave model, so they are not exact near collisions, corners or the
  scar border.
- In this model, slow conduction does not lower voltage. In patients the two often occur together;
  this is a simplification.
- Every point is assumed to have good contact (contact loss is a later option). No electrical noise
  is added. Traces are drawn on a fine time grid, which is a display choice (m04 covers real
  sampling).
- Simplified anatomy (§4). Voltages are in model units scaled to millivolts (§5); absolute values
  are illustrative.
- What would change the result: anisotropy, a reaction–diffusion model, a real geometry, a
  multielectrode catheter, or noise.

## 4. Geometry and cases

**Geometry.** We generate our own simplified left atrium in code, in line with the 2026-11-04
decision to use our own geometry: an ellipsoidal body with four pulmonary-vein openings, the mitral
opening and an appendage bump, from a subdivided icosphere (about 10,000 vertices).

- **Size:** the body's volume is 59.8 mL and its anteroposterior diameter 30.4 mm, the means in
  healthy controls on cardiac CT [taina2015]. The abstract does not say which diameter was measured;
  anteroposterior is assumed until the full text is read. The left-right to superior-inferior ratio
  is `TODO(source)`.
- **Vein openings:** circles with the area of the mean oblong ostium, 17.0 × 10.5 mm on MR
  angiography [mlcochova2005], so 13.4 mm across. Their positions around the posterior wall use the
  entry angles in [mansour2004] (32°, 131°, 206° and 329°), read as angles in the posterior view; this
  reading must be confirmed from the full text.
- **Still `TODO(source)`:** the mitral opening size, the appendage bump, and how far the veins sit
  from the posterior pole.

**Cases** (each one precomputed: mesh, tissue labels, true LAT at every vertex):

| Case | Hidden truth | Challenge (Sandbox page) | Pass rule (a game rule, not a clinical criterion) |
| --- | --- | --- | --- |
| Find the source | Focal spread from a random site | Find the earliest site | Your earliest mapped site is within 10 mm of the true source |
| Map the scar | Focal spread around a scar patch | Outline the scar (60-point budget) | Overlap (Dice) of your below-cutoff area with the true scar ≥ 0.5 |
| Catch the slow zone | A 0.6 m/s zone in 1.0 m/s tissue [heil2023] | Find it with a point budget | Velocity arrows inside the zone read < 0.8 m/s |
| Line of block | A line the wave must go around | Explore (score only) | — |
| Free mapping | Any case | — | — |

For scale, the page notes that published left atrial maps used about 141 ± 12 points
(contact mapping in sinus rhythm) [kapa2014], and 228.5 ± 95.6 points point-by-point versus
923.0 ± 382.6 with a multielectrode catheter [liang2017].

**No data file.** Cases are built in the browser from a case kind and a seed (§0). The Python
reference `labs/python/epml/atrium.py` builds the same mesh and cases with the same random-number
generator; tests check that the browser matches it. Scar and slow zones are placed by straight-line
distance, so the layout does not depend on the solver. The zone sizes (10 and 12 mm) are game
choices.

**Line of block.** Triangles that cross or touch the cutting plane are blocked. The plane passes
through a mesh vertex, so "touching" has to count: otherwise a rounding difference of about 1e-17
between Python and the browser decides whether a triangle is blocked, and leaving the touching
triangles open leaves a gap the wave slips through (stage 2, 2026-12-04). One vertex on the line is
then unreached, which the map treats like scar.

## 5. Voltage scale and cutoff

The model's bipolar amplitude is scaled so that normal tissue with random catheter orientation has a
median near the mean left atrial bipolar voltage reported in patients at first AF ablation:
1.44 ± 1.27 mV [kapa2014]. That makes the millivolt axis comparable to published values, but it
remains a calibration, not a prediction.

The cutoff slider shows reference marks from the literature:
- 0.2 mV (posterior wall and vein junction) and 0.45 mV (other regions) [kapa2014];
- 0.27 mV (best match to scar on delayed-enhancement MRI in that study) [kapa2014];
- ≤ 0.2 mV for dense scar [liang2017].

Cutoffs depend on electrode size and spacing [anter2016], which the sandbox can show. So far only
the abstracts of [kapa2014] and [liang2017] have been read; the full papers are read in stage 3,
before any value appears in course text. No default cutoff is set until the author approves one.

## 6. Interaction and accessibility

**Mouse and touch.** Drag to rotate (OrbitControls), wheel or pinch to zoom, click or tap the
surface to take a point. A drag does not count as a click.

**Keyboard.** Tab to the view. Arrow keys rotate, + and − zoom, Enter takes a point under the
crosshair, R resets the view. Every control is a native input. After a preset or a keyboard rotation, the
live region announces the view name (for example "View: LAO 21°, Cranial 14°"), and the view's label
includes it.

**Screen readers.**
- A live region announces each point, for example "Point 12: activation −34 ms, voltage 1.2 mV,
  fill distance 18 mm".
- After Reveal it announces the score.
- A "Show points as a table" toggle lists every point.
- A text description summarizes the current map.

**No WebGL.** The page shows a still image of an example map, the text description and the table.

**Determinism.** A seeded random-number generator, so the same seed and the same clicks always give
the same map. This is needed for tests and for shared challenge results.

## 7. Tests (before the stage counts as done)

- **Python** (`tests/test_m30_atrium.py`, stage 1): the mesh is a closed surface with the
  expected openings, the cases follow their rules, and scar has no activation.
- **JS against Python** (`tests/test_m30_engine.py`, stage 2, run with Node as in
  `tests/test_m24_demos.py`): random numbers, the mesh and every case layout match exactly, and
  activation times match within 0.3 ms; surface distances, projection, IDW, plane-fit velocity,
  RMSE, fill distance, the voltage scale, the electrograms, the far-field rule, the position errors
  and the challenge scoring.
- **Playwright**, in headless Chromium with software WebGL:
  - The page loads without console errors and the canvas draws.
  - Auto-acquire with seed 1 followed by Reveal gives the RMSE that Python computes for the same
    seed.
  - Keyboard flow: Tab, Enter and the live region all update.
- **The usual suite:** badge filter (exactly one badge plus an Assumptions list), render check,
  links and labs.

## 8. Files

| File | What |
| --- | --- |
| `vendor/three/` | three.js **0.187.0** (MIT, current npm release, checked 2026-11-29): `three.module.js`, `three.core.js`, `addons/controls/OrbitControls.js`, `LICENSE` and a README with version and SHA-256 sums |
| `demos/m30-common.js` | Engine: surface distances, projection, IDW, velocity, scoring, electrograms, seeded RNG |
| `demos/m30-d1-map-it-yourself.js` | 3D view and controls |
| `labs/python/epml/atrium.py` | Python reference for the geometry and cases (stage 1) |
| `modules/m30-capstone-mini-mapping-system.qmd` | Demo block with badge and Assumptions |
| `sandbox/index.qmd` | Full-screen page: the same demo, the challenges, "how this works" links to m16–m26 and an education-only notice |
| `index.qmd` | A "Try the mapping sandbox" link |
| tests as in §7 | |

**Loading three.js.** The pages load three.js through an import map that points `three` to
`/vendor/three/three.module.js`, because OrbitControls imports from `'three'`. There is still no
build step.

**Size.** Measured on 0.187.0:
- three.module.js is 659 KB and three.core.js 1.47 MB, or about 0.42 MB together after gzip;
- OrbitControls is 41 KB (8.5 KB after gzip).

They load only on the two sandbox pages.

## 9. Sources

Already in `references.bib`: gepstein1997, wittkampf1999, shechter2004, heil2023, anter2016,
takigawa2018, riccio2021, iafdb, loose2014, wang1991, cantwell2015, sethian1996.

New, checked on PubMed (to be added to `references.bib` when first used):

| Key | Source | Used for |
| --- | --- | --- |
| kapa2014 | Kapa S, Desjardins B, Callans DJ, Marchlinski FE, Dixit S. Contact electroanatomic mapping derived voltage criteria for characterizing left atrial scar in patients undergoing ablation for atrial fibrillation. J Cardiovasc Electrophysiol 2014;25(10):1044–1052. DOI 10.1111/jce.12452, PMID 24832482 | Voltage marks, voltage scale, point count |
| liang2017 | Liang JJ, Elafros MA, Muser D, et al. Comparison of left atrial bipolar voltage and scar using multielectrode fast automated mapping versus point-by-point contact electroanatomic mapping in patients with atrial fibrillation undergoing repeat ablation. J Cardiovasc Electrophysiol 2017;28(3):280–288. DOI 10.1111/jce.13151, PMID 27997060 | Dense-scar mark, point counts |

These two close two "still to source" items in the m30 outline: atrial voltage thresholds and
typical point counts.

Added 2026-11-30 for the geometry (PubMed; abstracts read):

| Key | Source | Used for |
| --- | --- | --- |
| taina2015 | Taina M, Rissanen V, Hedman M, et al. Diagnostic performance of left atrial diameter measurement in computed tomography to detect increased left atrial volume. In Vivo 2015;29(4):487–491. PMID 26130793 | Atrium volume and diameter |
| mlcochova2005 | Mlčochová H, Tintěra J, Porod V, et al. Magnetic resonance angiography of pulmonary veins: implications for catheter ablation of atrial fibrillation. Pacing Clin Electrophysiol 2005;28(10):1073–1080. DOI 10.1111/j.1540-8159.2005.00228.x, PMID 16221266 | Vein opening size |
| mansour2004 | Mansour M, Holmvang G, Sosnovik D, et al. Assessment of pulmonary vein anatomic variability by magnetic resonance imaging: implications for catheter ablation techniques for atrial fibrillation. J Cardiovasc Electrophysiol 2004;15(4):387–393. DOI 10.1046/j.1540-8167.2004.03515.x, PMID 15089984 | Vein positions |

Added 2026-12-01 for the view names (public patents; text read on the USPTO site):

| Key | Source | Used for |
| --- | --- | --- |
| us6049732 | US patent 6,049,732, "Electrophysiological interface system for use with multiple electrode catheters" | AP, RAO and LAO defined by detector position; frequently used angles |
| us6625482 | US patent 6,625,482, "Graphical user interface for use with multiple electrode catheters" | Angle as a suffix (RAO30); virtual views |

Still `TODO(source)`: the cranial and caudal naming, the body's left-right to superior-inferior ratio, the mitral opening, the appendage
bump and the veins' distance from the posterior pole.

## 10. Questions for the author, with the defaults taken on 2026-11-30

Defaults: (1) our own simplified atrium; (2) a home-page link and an entry in the More menu;
(3) pass rules 10 mm, Dice 0.5 and < 0.8 m/s; (4) the §5 calibration, with the cutoff starting at
0.27 mV; (5) the official unminified three.js files. The original questions:


1. **Geometry:** our own simplified atrium (recommended; no license questions), or a real public
   geometry, such as OpenEP example data or a published shape atlas, if its license allows?
2. **Menu:** home-page link only, or also an entry in the More menu?
3. **Challenge pass rules** (10 mm, Dice 0.7, < 0.8 m/s): these are game rules. Keep them, or set
   your own?
4. **Voltage:** approve the calibration in §5, and choose whether the cutoff slider starts at one of
   the marked values or empty.
5. **three.js:** vendor the official unminified files (no tooling; about 0.42 MB after gzip), or
   minify once when vendoring?

## 11. Build order after approval (stop for review after each)

1. Geometry and cases: the Python reference `epml/atrium.py` and its tests.
2. Engine (`m30-common.js`, including the browser copy of the geometry and cases) and JS-against-Python
   tests. *Done 2026-12-04, awaiting review:* the browser builds the mesh in about 45 ms and all
   twelve test cases in about 0.2 s in Node; its activation times differ from Python's by at most
   0.17 ms.
3. 3D demo in m30, with accessibility and Playwright tests.
4. The Sandbox page with challenges, and the home-page link.
