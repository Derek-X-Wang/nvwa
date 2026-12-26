# S974 fuller body — locked static comparison

Independent review accepted sleeve head `da116abbd0d2c103670b65dc9ef7c9a552bfbf7f` (hosted run 51949660411). The new isolated branch derives from that exact commit. The accepted garment is consumed directly through `SleeveTrial.CONDITIONS.combined` and the existing Doll constructor: `shirt(true)`, material `knit`, .075 stretch and 12 bend compliance. No rest-space, seam, topology, mass, solver, time, damping, collision skin, gravity, pin or friction edits. The original control must reproduce the exact .1096671 held hem rise; its original motion remains a separate unchanged-body control.

## Body contrast locked before execution

Only two horizontal radii of each of the two existing smooth ellipsoids change. The shared body generator supplies collision and drawing, and dimensions are declared once in `static.js`.

| Part | Center XYZ | Original radii XYZ | Fuller radii XYZ |
|---|---|---|---|
| Torso (abdomen included) | (0, .16, 0) | (.51, .76, .265) | (.54, .76, .29) |
| Upper chest | (0, .56, 0) | (.58, .39, .27) | (.60, .39, .285) |

Torso overall width increases 5.88%, depth 9.43%; upper chest width increases 3.45%, depth 5.56%. Vertical extents and centers are identical. Neck/root, shoulder/pivot, head, pelvis, limb geometry, camera and stance are preserved. Both arms are held at 32° and yaw at 0°. The original 6 gravity and 1/120 s time step apply. No garment adjustment, scaling, remeshing, or transform. The two initial garment arrays and full rest structure must be exactly identical to the accepted constructor output. Log SHA-256 of shared source and a canonical garment-state hash before starting either case; do not log geometry arrays.

## Static phase and judgement

Run only tick 0 through 300 (0 to 2.5 s). Capture release geometry prior to any solve; sample every 6 ticks (51 frames, including release and settled endpoint). Audit body vertices, whole edges and faces; nonincident cloth transverse, coplanar and boundary intersections; report minima of body and self clearance. The original stage checks retain their thresholds for sampled crossing, retention, stretch, final quiet mean speed, COM drift and upward contact. Additionally use the same inherited 1.35 maximum edge ratio on every tick, and require the same absolute neck-root fit limits at settled tick 300 (each fixed material half mean Y within .10 of neck root and at least one qualifying edge within .025 conservative neck/upper-chest clearance in the ±.12 Y band). Report signed tilt and angle, per-side displacement from release, hem/cuff/COM displacement, peak vertical drop and exact failure ticks and phase. Do not apply lift or recovery limits to a static phase. If release intersections occur, record them as a failed initial fit even if the unmodified solver later clears them; complete the static diagnostic and preserve all failures. No fuller motion or further dimension search.

The offline page renders the two body specs through the same generator used by the collision solver and uses the same accepted rest-space knit appearance. It labels a failed case explicitly. Hosted browser smoke concerns file load, real rendering and shared static timeline only. Local bundle is source-only and will solve when opened, subject to the separate presentation slot. Privacy boundary: generated procedural model only, read-only checkout, no frames/mesh arrays/artifacts/caches/uploads/private paths or resources, ordinary GitHub-hosted runners; no production/default-branch changes.
