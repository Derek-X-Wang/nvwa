# s939 unfamiliar body alignment — source candidate

**Status: experimental candidate / HOLD.** The branch-only hosted check is the
numeric evidence source. No local run or visual result is part of the candidate.
Numeric limits below are candidate reference thresholds, independent of owner
acceptance.

## Portfolio lookup

The read-only portfolio lookup used the documented query procedure and found
no indexed cross-project body registration or rig/morph transfer implementation.
This finding is limited to the available snapshot.

The portfolio's `Prototype Before Deciding` pattern is applicable: isolate
one hypothesis, fix the comparison and rejection conditions in advance, and
use actual measured evidence to decide whether to continue. Within Nvwa, reuse
experiment 63's `original_weights` and column-major `point` helpers, use the
existing Humentity CUBE endpoint and sparse-target unit conventions, and keep
the s928/s937 named GLB boundary for the subsequent product check.

## Hypothesis and source

An observed, moderately deformed upright adult body with the same oriented
surface topology may admit reliable transfer of one positive shape slider
and a single-joint diagnostic skin. The correspondence procedure has no access
to original target vertex IDs. The ordered input is a control; the second
input independently shuffles points, remaps faces, shuffles polygons and
rotates their corner starts. Both use the identical candidate entry point.
Their connectivity is still exactly that of the stock body. This is an
optimistic topology assumption and a narrow feasibility test. Truly changed
topology, unknown body pose, substantial rotation, reflected coordinates,
unknown axes, clothing, arbitrary custom meshes and full-rig retargeting are
outside the supported scope.

The only material is the existing CC0 graphical stock in
`assets/characters/mpfb-b1-v15` (manifest SHA-256
`ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401`).
`base.obj` is already scaled to model metres in the packaged data. This
differs from the raw MPFB OBJ scale. The positive target
`measure-upperarm-circ-incr.target` retains raw sparse displacements and uses
the production loader's factor 0.1 exactly once. The source slider is the
positive direction of `upper_arm_girth`, labelled `Upper Arm Girth` with a
zero default and [0, 1] range in the experimental derivative. No additional
shape sources are used. The original raw rig has 53 named bones, and the
experimental output uses two aggregate skin joints solely for the elbow
pose; source rig identity and all existing product profiles are preserved.
The shipped native default and existing profile/Work identities are preserved.
Original point IDs remain in ascending source order, observed points
stay in the observed order, and all source files are opened read-only and
authenticated before and after the CPU run.

## Candidate and scoring boundary

1. `stock.py` extracts the OBJ `body` polygon group and its used source points
   in original order. The joint helper cubes stay in the source rig. The
   observed mesh receives only the surface, with no helpers, skin, morphs,
   source IDs, landmark labels or generator parameters.
2. `run.py` constructs a deterministic synthetic unfamiliar surface. It applies
   a smooth trigonometric deformation of centimetre order, a positive uniform
   scale of 1.12, 8° yaw and translation. It retains the truth permutation and
   field for scoring. Neither value enters `alignment.match` or `transfer`.
3. `alignment.py` refines joint graph colours from vertex adjacency and polygon
   valence, uses singleton equivalence classes as anchors and propagates over
   directed polygon edges. A remaining class can use a mutual-nearest geometric
   anchor only with a second-choice distance margin in both directions exceeding
   max(1 mm, half the best-match distance). The declared frame is upright,
   same-handed and approximately same-facing, with positive scale. Coarse
   height/centre alignment is available when graph anchors cannot determine yaw.
   This is the left/right and forward-facing control. Unresolved ambiguous
   classes fail. Require an injective map and exact oriented polygon multiset.
4. Fit translation, uniform scale and yaw from the recovered neutral pairs, then
   learn a generic cubic spatial residual using regularized least squares. The
   matcher is based on connectivity/geometry. It knows neither the trigonometric
   ground-truth field nor its coefficients. Every seventh stock point in spatial
   order is held out of the geometric regression. These points remain visible
   to the correspondence procedure. Report both similarity-only and deformation
   fit errors against neutral ground truth over all points and the regression
   holdout.
5. `transfer.py` computes the edit as `fit(p + stock_delta) - fit(p)`. Deliver it
   on the observed neutral point in its own order. Do not add the neutral fit
   residual to the edit. `PersonalNeutral` stores the aligned stock, observed
   neutral offset, observed rest and fitted rest; `SliderDelta` stores only the
   independent endpoint displacement. The observed and fitted identity offsets
   are measured in the recovered similarity gauge independently of the edit.
   Similarity and residual have a gauge ambiguity, so no unique physical
   decomposition of the relative global scale and personal offset is inferred.
   The score computes `truth(p + value * stock_delta) -
   truth(p)` directly, including value 0.5 where the derivative's linear slider
   can differ from a nonlinear truth field. Report the active morph cohort as
   well as the whole body.
6. The original `lowerarm_l` rig head and tail identify the elbow and wrist
   helper cubes. Fit these source helper points through the deformation and take
   the cube means. The observed surface contains no such helper points, so these
   are meaningful off-surface predictions. Transport and normalize all positive
   source skin weights, summing the elbow subtree into one rotating influence
   and all other bones into one fixed influence. With only the elbow rotating
   this aggregation is exact LBS for this diagnostic, irrespective of the original
   per-point influence count. Use a public 38° rotation about target model Z at
   the fitted elbow, with the fitted wrist as a descendant witness. The scorer
   evaluates the known transformed helper means and an independent scalar pose
   expression. The axis/angle are controlled inputs, and full local bone frames,
   anatomical roll, other joints, dynamic skeleton fitting and realistic motion
   are future work. Both truth and candidate use a neutral fixed bind for the
   combined edit/pose check, as a conventional GLB morph plus skeletal skin does.

The neutral fit residual is computed on fitted source points. The delivered
mesh's neutral coordinates are exactly the observed coordinates. The edit
delta residual is computed separately at 0, 0.5 and 1. Posed error compares the
actual transferred edited surface and skin against the independent analytic
ground truth at each value. The neutral posed result isolates skin and pivot
effects from slider transfer. Each vector-error row records signed mean,
minimum and maximum XYZ, per-axis mean absolute, mean/RMS/p95/max Euclidean
distance in millimetres. Joint rows include rest and posed elbow/wrist position,
signed and absolute segment-length error and direction angle. Also report
recovered correspondence count/accuracy, anchor counts and confidence margin,
scale error, yaw, translation, normalized influence error and effect magnitude.

The scorer alone uses the synthetic permutation to check exact correspondence,
align results for order invariance and evaluate the ground-truth slider and
pose. An indistinguishable two-component control must reject; the removed-face,
same-count altered connectivity and same-count reversed-winding controls must
reject. In particular, equal vertex counts alone are insufficient. Automated
geometry rejection is limited to this candidate's represented topology and
adequacy checks. Symmetric meshes that admit multiple graph isomorphisms can
still be ambiguous; the scored exact correspondence is a release gate for this
fixture and would need labelled controls on truly unfamiliar data.

## Quantified acceptance plan

These are preregistered thresholds, in both ordered and reindexed lanes. A
failure keeps HOLD and the observed mismatch is retained for the next decision.

| Quantity | Required first evidence |
| --- | --- |
| Correspondence | 100% source-to-target by withheld truth; all oriented polygons match; observed order preserved and zero slider exact |
| Reindex control | Fewer than 1% of target indices coincide with source index by chance; fitted rest and deltas agree across permutations to 0.00001 mm max |
| Global similarity | Absolute relative scale error ≤ 3%; absolute yaw error ≤ 3°; signed scale/translation errors reported |
| Neutral fit | Cubic RMS ≤ 50% of similarity-only RMS; all-point and held-out RMS ≤ 5 mm, p95 ≤ 8 mm, max ≤ 18 mm |
| Slider effect | ≥ 100 nonzero source surface displacements and truth endpoint max ≥ 5 mm; candidate endpoint max within 80–120% of truth; active-point delta RMS ≤ 2 mm and max ≤ 6 mm at each sampled value |
| Skin weights | ≥ 100 points have elbow weight > 0.01; max transfer error and sum-to-one error ≤ 1e-10 |
| Joint pose | Truth maximum pose displacement ≥ 50 mm; candidate neutral pose max within 80–120% of truth; elbow and wrist rest/posed errors ≤ 6 mm; segment length error ≤ 8 mm, direction error ≤ 4° |
| Posed mesh | Moving-cohort RMS ≤ 5 mm, p95 ≤ 8 mm, max ≤ 15 mm at each sampled value |
| Rejections/source | Reject all four controls; source hashes match before/after |

The executable gates in `run.py` require all quantities together. The raw
report includes signed and absolute errors even if thresholds are missed. Large
symmetry, unweighted input, rank-deficient fitting or topology disagreement
stop with a specific exception, with no fallback to index matching. Matching
is intentionally topology-assisted, so even a perfect score establishes only
same-topology transfer. The learned deformation and off-surface joint results
are the independent feasibility signals.

## Fold sample mask and additional measurements

Before any synthetic target is generated, `declare_fold_mask` fixes two groups
from neutral stock. Their points lie within 105 mm of the elbow and ±75 mm
along its neutral forearm direction. A 3 mm exclusion band divides the positive
Z-bend side (`fold_inside`) from its opposite (`fold_outside`). These are
predeclared anatomical-region proxies rather than detected creases. Each
group's source point IDs and eligible two-face edges are hashed and counted.
The mask is scoring-only, and matching receives neither it nor posed geometry.

For the neutral fit and the edited/posed meshes at 0, 0.5 and 1, query the exact
nearest triangle on the whole opposite surface in both directions, limiting
query points to each predeclared region. Use a common source polygon fan
triangulation in the scorer after restoring the withheld permutation, so a
reindexed polygon's arbitrary corner start does not change the comparison.
Report median/p95/max distance in mm in both directions and pooled. Report the
median/p95/max adjacent polygon-normal angle in degrees and signed/absolute
change from observed neutral on two-face edges with both endpoints in the
region. Report candidate-versus-truth normal-angle residuals as well. Nearby
opposite folds can be nearest triangles, so pointwise identity/edit/pose error
remains a separate measurement. Empty groups or degenerate-only edge cohorts
are explicitly `MISSING`. These added measurements have no owner-approved
acceptance limits. Report both mesh orders and source-order pose invariance.

## Isolated log-only hosted check

The selected V15 subtree and notices are present in public commit
`07becc97722c0d8b2e0d304cf88f8c10e7ebde93` (V15 tree
`f38a27dc4dba0b92fddc025ade94f6f561f47362`). The manifest lists the exact
selected base, rig, weights, vertex groups and morph as CC0-1.0; the hosted
experiment authenticates those data before and after reading. No source content
is copied into a new directory or acquired from an external provider.

The CPU candidate uses only Python standard-library code and the existing
checked-in source. `.github/workflows/s939-morph-ci.yml` follows the isolated
branch-only GLB workflow pattern on Ubuntu 24.04. It confirms the exact commit
and runs only this numeric command, with log output and a clean-checkout check.
There are no extra dependencies, caches, uploads, figures or generated assets.

```sh
python3 -B experiments/s939-body-transfer/run.py
```

The full JSON receipt and `S939_SUMMARY` line are logged. The candidate's
precommitted thresholds determine the numeric exit code. They are reference
criteria; any production adoption and owner acceptance are separate decisions.

## GLB handoff and later viewing slot

Only after the numeric gate and a separately approved local viewing slot, the
same source can export the reindexed candidate into a new distinct external
directory. The hosted workflow never uses this optional command:

```sh
python3 -B experiments/s939-body-transfer/run.py --export-glb /absolute/new/s939-body-transfer.glb
```

The exporter refuses paths inside the checkout and uses exclusive creation.
It serializes the observed point order, triangulates the existing polygons,
stores one named `Upper Arm Girth` position/normal target at weight zero,
stores the two normalized aggregate influences and inverse binds, and includes
the constant one-second `S939 Elbow Flex` diagnostic clip plus wrist witness.
The existing s928 metadata bridge pattern (`targetNames`, weight defaults,
clip name and duration) applies directly to this data. Use a distinct s939
profile/asset identity with the actual GLB bytes and license. The s928 fixture
bridge's hard-coded fixture identity is specific to its sample; the next
product-side check should use the named importer with the s939 identity. No
new loader, alternative Studio, or Work schema is required by this candidate.

The subsequent acceptance should read the actual exported position accessor,
joint weights and bind/posed transforms through the existing importer/runtime
and compare to the CPU candidate before visual work. Use ≤ 0.02 mm maximum
position/pose discrepancy for the float32 serialization and actual runtime
readback and ≤ 1e-6 normalized weight discrepancy. Confirm the named slider's
0, 0.5 and 1 effects, the named elbow pose and zero default, save to a fresh
Work and reopen through the existing path; compare source/old Work hashes
before and after. s928/s937's existing importer and CPU gates must still pass.
Real visual inspection, full-rig/changed-topology capability, clothing and
native/Web acceptance remain unmeasured. Keep the s939 receipt and any assets
separate from existing sample and product defaults. No local media or state
files are part of this source candidate.
