# S955 bilateral upper-arm fold experiment

Independent synthetic experiment. Public CC0 V15 input only; no external reference, model, library, or pipeline. Existing product profiles, mesh density, and runtime remain untouched.

## Frozen comparison before seeing results

The original S939 files are copied byte-for-byte from `473adc045668eb21def6a68c59471f9a87abdcc3`. Its exact hosted run [51940523937](https://github.com/Derek-X-Wang/nvwa/actions/runs/51940523937) passed all proper-intersection controls and reported ZERO for source, neutral, slider endpoint and posed endpoint in both orders. This remains a smooth same-topology control, not evidence for new topology or a sharp regional fold.

The new synthetic surface has a bilateral circumferential upper-arm compression crease (analogous to localized soft-tissue creasing under compression; not a chest or an elbow-flex claim). Each arm has two specified cross-section anchor planes, with a fixed model-space frame and same-handed upright orientation. Planes locate the region, not vertex IDs. Target anchor planes can be independently annotated. The generator uses a localized triangular radial depression, neighboring bulge and axial redistribution, with continuous transitions and no shift at the outer support boundaries. The source and target anchor planes differ; methods may use only those planes, observed neutral geometry and source geometry/slider. The edited target surface, generator coefficients, permutation and source correspondences are scoring-only. Target quads are triangulated using the opposite diagonal and vertices/faces are shuffled. Point count is unchanged; this is a changed triangle connectivity challenge, still with stock sampling. It is not a general remeshing or unknown-pose test.

Predeclared source masks: `left/right_region` (axial fraction 0.20–0.85, radial distance < 0.075 m), `left/right_core` (0.42–0.68), `left/right_anchor` (0.20–0.28 or 0.77–0.85). The source upper-arm axis comes from the CC0 rig. All six masks are frozen and hashed before target generation, and used for every method and state. The scoring permutation transports matching query membership, never correspondence. All opposite triangles are searched. The scorer also uses the fixed target triangles for adjacent-face angle comparisons; sharp truth edges are predeclared by a shared 45° threshold on these fixed edge cohorts. Counts, median and P95 in mm (both directions), pointwise diagnostics, angle distribution, recall of sharp truth edges, newly sharp edges and proper self-intersection counts are reported for neutral, slider 0.5 and slider 1.0. Intersection counts use the exact S939 proper noncoplanar test, excluding incident, coplanar and touching pairs. Neutral is copied exactly in every method; deltas are separate. No posed state is claimed for the new fold; the old pose remains in the control.

Methods, all with identical fixed masks and target input:

- `nearest`: nearest source vertex in ordinary 3D, with its source slider delta (discrete nearest-point baseline).
- `anchor`: 3D nearest vertex after mapping target regional axial coordinates between the two supplied planes into the source plane interval.
- `chart`: nearest vertex in a flattened axial/circumferential chart, neglecting radial displacement; angular seam is periodic. No anchor rescaling.
- `chart_anchor`: chart plus anchor rescaling.
- `chart_anchor_smooth`: same as `chart_anchor`, two Jacobi averaging passes on the *slider delta* within the coarse fold region, zero boundary blending outside it. Comparing this with `chart_anchor` ablates smoothing. The observed neutral remains immutable in all arms.

The chart is regional and uses the rig axis and geometry only. Outside the region, the ordinary 3D baseline is shared. Selection of a source vertex uses deterministic coordinates, never its ID. No full-rig or anatomical inference is claimed.

Decision rule: a promising candidate reduces endpoint P95 in both directions on both core masks versus nearest, without higher whole-surface intersection count or reduced sharp-edge recall. Also report losses/unchanged outcomes; no post-selection of masks or averaging away failures. Neutral equality and the source hash are hard invariants. No target labels or triangle graph matching enter the candidate.
