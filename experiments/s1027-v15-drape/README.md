# S1027 public V15 fixed-pose geometry gate

This is the prerequisite for one physical drape trial. The Mac does source and
Git-object inspection only. No assets are authored or exported. The hosted
job on the task branch emits numerical text, with no install, cache or upload.
The KB command and known local skill/wiki paths are absent. Reuse Nvwa's
public V15 source, existing accessory fit and triangle audit.

- Source: public `07becc97722c0d8b2e0d304cf88f8c10e7ebde93`, V15 tree
  `f38a27dc4dba0b92fddc025ade94f6f561f47362`, manifest
  `ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401`.
  All 60 manifest payloads match their CC0-1.0 records and the tracked bytes.
  The license directory retains the full CC0 text and MPFB graphical asset notice.
- V15 is the experimental belly-shape profile. The model rest pose is held
  throughout. The body surface is the OBJ `body` group in ascending original
  vertex order, with original polygon winding and fan triangulation. The
  19,158-point cage supplies 13,380 body points, 13,378 quads and 26,756 triangles.
  Every polygon edge has two incident faces with opposite winding.
- Use the existing V15 runtime test's three positive weights, waist 0.3,
  bust 0.2, hip depth 0.2, with all other parameters at their zero default.
  These weights are dimensionless. Read the source sparse deltas with the
  original loader's 0.1 factor exactly once. Report actual section perimeters
  in centimetres at fixed target-defined default heights, including percentage
  changes. The first diagnostic cap is 10% at each of the three stations.
- The public sportsuit has 1,797 source points and 3,436 triangles. Fit once to
  the default full cage using experiment 63's signed normalized helper mapping
  and existing scaled offsets in model metres. The whole body remains in the
  geometry check even where the visual garment mask hides it.
- The pinned experiment 97 mesh contact path appends zero-inverse-mass
  moving body surface triangles to the same cloth solver. The current gate
  uses the existing experiment 55 triangle audit, not a substitute collider.
  Report the first observed nonincident transverse or coplanar body/garment
  or self intersection, in that order of geometry prerequisites. A geometry
  failure stops before dynamic trial setup. Passing this first gate would
  still require a verified cloth material/rest initialization, contact and
  post-growth quiet checks before any visual slot.

Prior long swatch `3135512129589155e1fc211eb7ecec4f1529292c` / run
`52013472904` passed on its own synthetic body. The historical growth and
gesture check remains FIT FAIL for full motion. A first V15 check carries no
garment fit, styling, shoulder, full-motion or same-shirt acceptance claim.

## First geometry receipt (retained)

Source `c5b34abee73f15d262b835686c26ee80575093ab`, hosted run
[52023376357](https://github.com/Derek-X-Wang/nvwa/actions/runs/52023376357).
Default/full body nonincident crossing scans reported no first crossing;
2,048 body points changed (14.592 mm maximum). Fixed section circumference:

| Station | Default cm | Fuller cm | Change |
| --- | ---: | ---: | ---: |
| Waist | 69.7734 | 74.2907 | +6.4743% |
| Bust | 82.3828 | 85.8779 | +4.2425% |
| Hip | 95.7279 | 98.2006 | +2.5830% |

**FAIL**: default fitted sportsuit triangle 2924 (source points 1023,
1274, 1632) crosses body triangle 22152 (ordered body points 4775, 4804,
4803), before cloth simulation. Both source trees remained clean. That
garment is excluded from the solver below.

## Single long swatch fallback, frozen before execution

Reuse the exact 21-by-33-point cotton rectangle from the S1008 pin, including
2.4 width, 3.84 length, .12 rest spacing, alternating diagonal faces, solver
materials, gravity, mass, bend/edge constraints and fixed top row. Use the
V15 full body (unmasked, all 26,756 triangles) in the same model rest pose and
three measured target weights. Convert model metres to four solver units per
metre with a single common positive scale. +Y is up and source +Z is forward.
The swatch is centered on X=0, top at the fixed bust section height plus .12 m,
tilted 30 degrees outward from vertical as in S1008. Choose the one support
depth from the actual default triangles overlapping the projected rectangle:
max vertex depth relative to the inclined plane plus .05 solver units. This
is a conservative initial separation calculation on the exact mesh, with a
separate existing triangle-pair clearance check and inside test. The support
remains fixed in both arms. No wall, side or hem support; no fitted outfit.

Use the pinned S1008 zero-inverse-mass triangle injection, with the original
S949 triangle contact projection. In memory only, its existing AABB sweep
discards fixed boxes outside the union bounding box of movable triangles and
fixed/fixed pairs, whose correction is always zero. The remaining narrowphase
and pair order are unchanged. A four-step made-up fixed-triangle control
requires bit-identical original and accelerated positions, velocities, and
contact counts before the actual experiment. A passive readout counts
successful body-triangle projections and retains a witness. Each step checks
the exact supplied body coordinates and fixed top row; source/original rest
hashes are recorded. No live rest adjustment is used.

At 120 Hz, settle for 720 steps on the default mesh. Require actual contact,
quiet over the final half second, and no observed intersections or excessive
stretch. Fork that same complete cloth state into two continuations: one
quintic default-to-fuller ramp over exactly 360 steps (3 s), one fixed default
mesh. Both then hold for 240 steps. The same-topology one-way collider receives
the actual interpolated V15 vertices on each step. Sample at step 12 and each
phase boundary using the pinned triangle audit on body/cloth and nonincident
cloth/cloth pairs. Check closed-body inside status at phase boundaries. Track
stretch every step (limit 1.35), contact counts, sampled first crossing and
hold drift/mean speed, plus physical moving-vs-static free-point displacement
(max .012, RMS .002 and outward .009 minimum in solver units), using the
historical quiet thresholds (.01 max, .05 center and .16 mean speed). The first
failure ends the only candidate, without a retry or alternative placement.
Numbers are early diagnostic evidence, not appearance or fit acceptance.
