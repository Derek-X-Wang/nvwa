# S939 synthetic soft-body benchmark v1

Status: **synthetic scene contract pinned before numerical execution**. Any parameter or measurement change creates a new contract version for both implementations. Here A means the self-authored solver, B means the external solver. The two simulated bodies are indexed 0 and 1.

## Scene and discretization

| Parameter | Fixed value |
| --- | --- |
| Units | SI (m, kg, s, Pa), purely synthetic |
| Growing body 0 | Cuboid from (-1.02, -0.5, -0.5) to (-0.02, 0.5, 0.5) m |
| Neighbor body 1 | Cuboid from (0.02, -0.6, -0.6) to (1.02, 0.6, 0.6) m |
| Initial interface gap | 0.04 m along x |
| Resolution | Each body 2 × 2 × 2 cells, 3 × 3 × 3 nodes, 6 linear tetrahedra per cell |
| Counts per body | 27 nodes, 48 positively oriented tetrahedra, 48 boundary triangles, 8 facing-interface triangles, 9 clamped nodes |
| Initial volumes | 1.0 and 1.44 m³ |
| Density at initial rest | 1.0 kg/m³ |
| Lumped nodal mass | Sum of one quarter of the initial mass of each incident tetrahedron, including the masses of supported nodes |
| Total masses | 1.0 and 1.44 kg, held fixed during growth |
| Support | Body 0 rear x = -1.02 and body 1 rear x = 1.02 m; all xyz coordinates of the nine nodes on each rear face are fixed at rest throughout |
| Initial velocity | Zero at every node |
| External force and gravity | Zero |
| Surface interaction | Frictionless, zero thickness, hard unilateral contact; no adhesion |
| Damping | Multiply reconstructed free-node velocity by exp(-4 h) each substep |
| Time | 3.0 s; 180 output frames at 60 Hz, plus frame 0 |
| Step | h = 1/240 s (4 equal substeps per frame), 12 position sweeps per substep for A |

Canonical mesh generation is integer-indexed. The local node ID is `(i*3+j)*3+k` with i,j,k ∈ {0,1,2}. For each cell (i,j,k) in lexicographic order, traverse the six axis permutations `(0,1,2), (0,2,1), (1,0,2), (1,2,0), (2,0,1), (2,1,0)`. Starting at the cell's low corner, increment one axis at a time and record the four successive vertex IDs. If the signed determinant is negative, swap IDs at positions 2 and 3 (zero-based). The volume of every initial tet is its body's initial volume divided by 48. Adjacent cells share their diagonal triangulation.

Emit the positively oriented tet's faces as `[b,c,d], [a,d,c], [a,b,d], [a,c,b]` for tet `[a,b,c,d]`. Sort by the ascending sorted vertex triple and retain the faces occurring once, preserving the outward winding. Body 0's facing surface uses i=2, body 1's i=0. Body 0's rear support uses i=0, body 1's i=2. Body ordering, node IDs and triangle/tet ordering are canonical for shared measurement. `rest PATH` can emit this exact topology and rest positions when the authorized runner is available.

## Material and growth

The synthetic shear modulus μ = 60 Pa and bulk penalty K = 600 Pa are equal for both bodies. These numbers are only chosen to exercise the numerical method.

For each tetrahedron, let Dm be the initial rest-edge matrix, Ds the current edge matrix, s the prescribed isotropic growth scale and F = Ds (s Dm)⁻¹. This is an elastic deformation gradient relative to the grown rest state. Let J = det F and I₁ = tr(FᵀF). The **decoupled compressible Neo-Hookean** energy density per unit grown rest volume is

```
W(F) = (μ/2) (J^(-2/3) I₁ - 3) + (K/2) (J - 1)^2,  J > 0
E_tet = Vg W(F),  Vg = s^3 V0
```

The volumetric term is quadratic in elastic J. The deviatoric term uses the isochoric first invariant. A volumetric-only penalty, edge-length spring or shape interpolation would be a different constitutive model.

A uses two scalar XPBD constraints per tet. `Cv = J - 1` with compliance `1/(K Vg)` and `Cd = sqrt(J^(-2/3) I₁ - 3)` with compliance `1/(μ Vg)`. Both are dimensionless and have stored multipliers reset to zero at the start of each substep. The XPBD update is `Δλ = (-C - α̃ λ)/(Σ w_i |∇C_i|² + α̃)` and `Δx_i = w_i ∇C_i Δλ`, where `α̃ = compliance / h²`, w_i is inverse lumped mass (zero for clamped nodes). A solves volume then deviatoric in each tet, iterates body 0 then body 1, and follows each sweep with both directions of contact. Compliance is material-derived and recalculated using the grown tet volume. This split gives the stated energy when considered with both penalties. The scalar square-root gradient at the isochoric minimum is handled by a numerical dead zone of `Ibar - 3 <= 1e-12` (reject below `-1e-10`); the deviatoric constraint and multiplier are then zero. A uses the cofactor derivative of J and the analytic isochoric invariant gradient, checked against central differences in the prepared tests.

Growth is independent of current deformation. At the end time t of each substep, set `u = clamp((t - 0.25)/2.0, 0, 1)` and `s0(t) = 1 + 0.12 u²(3 - 2u)`. `s1(t) = 1`. Targets are `V_target,i = V_initial,i s_i³`. Body 0's final target is 1.404928 m³, body 1's stays 1.44 m³. Fixed masses imply reduced rest density in the growing body. Growth is a stress-free isotropic change of reference geometry; the clamped support and contact generate stresses. The solver never overwrites x with grown rest positions. In the zero-growth control both scales stay 1 for the entire same scene, so zero force and the initial gap should maintain rest.

B should use the same energy, mass convention, growth, support, step and damping. If its constitutive or damping implementation differs, identify that difference in the result. B's solver iteration count, convergence criterion and precision must be reported even if its algorithm requires a different iteration budget. Keep the baseline numbers fixed when comparing; any convergence/refinement experiment is a separately labeled run.

## A's contact scope and validity rules

A first projects interface vertices against the opposing facing triangles using their current yz footprint. Within the footprint it computes signed normal separation and barycentric weights. A negative gap is corrected along the current triangle normal, distributed by inverse mass to the vertex and all three opposing triangle nodes. Both sides are visited, in ascending source vertex order, choosing the deepest negative candidate on shared projected edges. The contact correction is the hard, zero-compliance unilateral position projection, rebuilt each sweep with frozen normal and barycentric weights. No friction or collision thickness is added. The first hosted result for the facing-vertex-only method failed the unchanged 0.03 m sampled-penetration smoke bound at 0.08064190448878007 m. A second pass now visits the ten fixed sample points of every source boundary triangle in both directions. If a sample is inside the other body's tetrahedral union, it projects along the vector to the closest point on the other body's complete boundary, with inverse-mass-weighted source and target barycentric corrections. It skips distances ≤ 1 nm. The full-surface measurement still includes separate closest-distance and crossing witnesses. Elasticity is fully three-dimensional; the first facing pass requires single-valued interface projections. The supplemented method samples side contacts but is not exhaustive edge-edge collision, self-contact, tunneling protection or continuous time of impact. Mesh, energy, growth, press schedule, compliance and smoke bounds are unchanged.

A rejects non-finite state and J ≤ 1e-6 at substep entry, after prediction, during each tetrahedral constraint evaluation and after each complete correction sweep. It also fails if a facing triangle's outward x component of the unnormalized normal is ≤ 1e-10 m² (or non-finite), indicating a collapsed/folded projection. The final reconstructed velocities are checked. A rejected substep restores previous positions and velocities, leaves the tick unchanged and returns failure. There is no automatic time adaptation, tet deletion, absolute-value volume or inversion repair. The quadratic bulk energy by itself is not an inversion barrier. A single projection can temporarily invalidate a neighboring tet before a later check. Neither the determinant checks nor the sampled measurements prove global injectivity or absence of all interpenetrations. The common measurement accepts a positive-volume B mesh even if B's contact algorithm permits a folded facing projection.

An invalid run is a failed run, even if earlier frames had valid values. Report the failing frame/substep, body/tet where known, and reason. Partial CSV rows before failure do not count as completion. End-state checks cannot certify B's substep path; require B to report minimum elastic J, inversion/non-finite/failure counts per substep from its own solver. Do not discard failed trials or silently retry with different settings.

## Common measurements

Measure both body directions on the deformed mesh, in world coordinates. Use frame 0 and every output frame 1–180. Export the CSV in the order `frame,time_s,body,growth_scale,volume_m3,target_m3,volume_error,min_elastic_j,compression,bulge_y,bulge_z,penetration_m,patch_m2`. Retain the full trace and final frame; compare each body, maximum frame penetration over both directions, maximum absolute frame volume error, minimum frame determinant, final compression/bulge and final/peak patch. The zero-growth control uses the same measurements and frame cadence.

| Quantity | Definition |
| --- | --- |
| Volume | Sum of signed current tet determinants divided by 6; reject nonpositive/invalid tets |
| Volume error | `(V - V_target)/V_target`, signed; worst error uses absolute value. Target includes deliberate growth |
| Minimum elastic J | Smallest `det(F)` across that body's tets; record frame minima separately from substep validity |
| Compression | `1 - thickness/(s Lx0)`. Thickness is the mean directed x separation from the fixed rear plane to the facing interface, integrated over the initial interface triangle area (mean of each triangle's three vertex x values). Positive = shorter than grown stress-free thickness |
| Bulge y and z | `current global axis extent/(s initial axis extent) - 1` measured separately from all body nodes; positive = lateral expansion relative to intended growth |
| Signed surface distance | Euclidean nearest distance to the other body's complete boundary triangles (plane interior or closest segment), negative if the point is inside any of the other body's positive tets by barycentric inclusion (tolerance 1e-10), positive outside |
| Penetration | Maximum of `max(0,-signed_distance)` over all vertices, all surface-edge midpoints, all triangle centroids and three triangle quadrature points (2/3,1/6,1/6 and permutations). Measured independently on both bodies; this is a sampled lower bound for surface overlap depth |
| Contact patch | Approximate deformed area on each body's complete surface within signed distance ≤ 0.005 m of the other body, including interior samples. Each triangle contributes one third of its current area for each of the three quadrature points passing the threshold. Report both directions and optionally their mean; this is a proximity-area estimate, not a force integral or exact geometric intersection |

Use the same triangulation and sample locations to compare. A proximity area can be large during bad penetration, so interpret it with depth and validity. Samples cannot rule out crossings between witnesses or collision during a substep. The mean interface thickness avoids relying on a single extreme vertex for compression; y/z extents still include corners and are resolution-dependent. No appearance or material claim follows from this mesh.

Timing is wall-clock solver time for the 720 substeps (prediction, elastic/contact solves, solver validity and velocity update). Exclude scene construction, measurement, CSV serialization, snapshots and rendering. A reports solver and measurement milliseconds separately on stderr. For comparison, use release builds on the same CPU/OS runner class, without concurrent workloads where possible. Record the host, compiler, precision, effective solver iterations, run count and per-run times. Use one warm-up then at least three complete timed runs for each implementation, report median and range, with invalid runs identified. The initial functional run can provide a labeled single-run timing. No timing or speed comparison is available before actual runs.

## Exchange and replay

Use IEEE f64 for A, fixed order, a fixed step count, serial loops, no random inputs or external assets. CSV excludes elapsed time except physical time. Same executable and machine should replay positions, velocities and metric CSV exactly. Do not require bit equality across compilers, platforms or different solvers. For B, record its floating-point precision, determinism settings and repeat variation. Use ordinary absolute/relative tolerances for cross-platform and A/B measurements. No source-independent numeric threshold can establish equivalent quality by itself.

A and B exchange generated text snapshots only outside Git. The strict `s939-v1` format is one header `s939-v1 FRAME growth|zero-growth`, followed by records for body 0 then body 1. IDs are local to each body. Record vertices in ascending local ID, then surface faces in canonical order, then tets in canonical order.

```
v BODY ID X Y Z
f BODY A B C
t BODY A B C D
```

Coordinates are world-space metres. Use enough digits for round-trip precision. Indices/winding match `rest` output exactly. `measure PATH` uses the same volume and surface metrics for either solver without simulating. It validates the snapshot version, frame, topology, finite coordinates, rear supports (1e-6 m tolerance for import) and positive elastic J. It does not manufacture a complete run history from a final snapshot. B should provide every frame for common postprocessing, or implement the exact same metrics and supply final snapshots for independent cross-check. Compare only outputs with the same mode and frame.

## Fixed-rest press and supplemental measurements

`press` uses the same two intersection-free shapes, mesh, material, mass, step, damping and contact rules with both rest scales fixed to 1. It is the common non-growing comparison if B cannot grow its reference geometry. Prescribe a symmetric inward x translation of the rear supports, with all their y/z coordinates fixed. Body 0 shift is +d and body 1 shift is -d. For physical time t in seconds, `d = 0.08 [smoothstep((t-0.25)/1.25) - smoothstep((t-2.0)/1.25)]` metres; smoothstep uses clamped u and `u²(3-2u)`. This closes the 0.04 m gap and adds 0.12 m total prescribed compression. Contact and elastic response determine the free vertices.

| Phase | Output frames | Physical time (s) |
| --- | --- | --- |
| Rest | 0–15 | 0–0.25 |
| Compression | 16–90 | 0.25–1.50 |
| Hold | 91–120 | 1.50–2.00 |
| Release | 121–195 | 2.00–3.25 |
| Recovery | 196–240 | 3.25–4.00 |

240 frames, 960 substeps. Volumes reference 1.0 and 1.44 m³ throughout this fixed-rest comparison. Growth and zero-growth retain the original 180-frame contract. Compression uses the actual moving rear support coordinate in press mode. A world-space position is prescribed only for the supports and the time law changes only elastic reference geometry in growth mode.

Additional columns after the original v1 CSV fields are:

- `closest_sample_gap_m`: smallest signed other-surface distance over the same ten sample instances per source triangle. For separated full surfaces the unsigned sampled gap is an upper bound on their exact minimum distance.
- `inside_samples`: count of triangle sample instances with signed distance < -1e-9 m, including shared vertices/edges counted per source triangle.
- `crossing_pairs`: count of pairs of boundary triangles (one from each body) with at least one segment strictly crossing the opposite triangle plane at signed endpoints farther than 1 nm, within the other triangle by the barycentric tolerance 1e-10. This symmetric count is repeated in both body rows; it excludes coplanar and near-endpoint intersections and is a witness, not exhaustive intersection detection.
- `inverted_tets`: zero in valid output rows; the solver fails if a checked elastic J is nonpositive or below its validity threshold. Failed runs have no implied zero count.
- `rest_displacement_p95_mm`, `rest_displacement_max_mm`: nearest-rank 95th percentile and maximum nodal Euclidean displacement from initial rest, including supported nodes. Recovery error means these values after press supports return at frames 195 and 240. They measure displacement rather than volume recovery. Growth displacement is reported but is not a recovery metric.
- `interface`, `rim`, `other` angle p95/max in degrees: absolute change from initial dihedral angle between outward normals of each pair of boundary triangles sharing an edge. Interface means both triangles are facing; rim means one is facing; other means neither is facing. Report nearest-rank p95 and maximum in each region, in that order. These are changes in adjacent face angle, not smooth-surface curvature or tissue measurements.

Treat <5% absolute volume error against the current V_ref as an advisory target, not a pass/fail threshold. Report actual maxima even if over 5%. Record numeric phase timing separately as physical duration and solver seconds. Gravity and sliding are NOT RUN: no gravitational force and frictionless normal interaction are prescribed. Volume is evaluated in each scenario. `press` is an extension of the v1 snapshot mode with the same canonical topology, strict frame range 0–240 and moving support checks.

## Separate event-contact revision (preserved baseline 0bdcca7)

The exact hosted sampled-contact baseline `0bdcca714be4990ed4f02ae09631c60aa1f69724` passed eight tests in https://github.com/Derek-X-Wang/nvwa/actions/runs/51937376490. Its growth maximum was 20 strict crossing pairs despite 6.747213544e-10 m maximum sampled penetration; press maximum was 8 strict crossing pairs despite zero sampled penetration. These are measured residual intersections, not collision-free acceptance. The localized failing press case is frame 120, t=2 s, end of hold: 8 crossing pairs, patch 1.0839396377 and 1.0226283817 m², target volumes 1 and 1.44 m³. Its initial geometry had a 0.04 m gap, zero crossing pairs, no inside samples and 48 unique boundary triangles per body.

The new revision adds a conservative spatial contact pass at the end of each substep. Compare all current outward +x triangles of body 0 and outward -x triangles of body 1, including tilted side faces. Their x separation is a linear function over each intersecting pair of projected yz triangles. Candidate extrema are each triangle vertex within the other projected triangle and each projected segment/segment intersection. The two body nodes receive inverse-mass weighted x separation at these actual face/edge event candidates, without changing their yz positions during this pass. Nonnegative barycentric weights mean each subsequent correction moves body 0 only left and body 1 only right, so previously satisfied event gaps cannot decrease during the same pass. This is conservative for the prescribed left/right ordering and piecewise-linear facing envelopes; it is a directional separation constraint, not general normal contact or continuous time-of-impact detection. Existing normal-based contact and elasticity remain.

The event solver uses a 10 nm (1e-8 m) numerical separation guard, projected double-area/parallel tolerance 1e-14 m², and barycentric tolerance 1e-10. Nearly degenerate projections are skipped, collinear overlap endpoints are supplied by vertex events, and the independent original strict crossing predicate still measures intersections across the entire boundary. The referee threshold remains 1 nm on both signed endpoint-to-plane distances and 1e-10 in barycentric inclusion. It counts each canonical cross-body triangle pair once if any of its six edges supplies a crossing; both body rows report the same count. Same-body adjacent triangles are excluded by the cross-body loop, interior faces are removed during mesh construction, and unique sorted boundary vertex triples are checked. Coincident/coplanar touch and endpoint-only touch are excluded by the strict sign predicate. Separate adjacent cross-body triangle pairs may witness the same geometric intersection curve; this is a pair count, not a count of distinct curves. No actual crossing is removed from the old metric.

The existing eight-test suite adds the fixed-rest frame-120 regression inside the growth/contact test, with positive patch requirements and a zero cross-body-pair requirement at that one frame. A failure prints the frame, time, first canonical face pair and measured patch/gap/depth. The analytic overlap control retains the prior 0.02 m penetration assertions and strict crossing predicate checks, and verifies the event pass for the deliberately overlapped cuboids. Growth and press tracing still report all-frame maxima independently. Material law, mass, growth/press forces and support schedule, substep/sweep counts, smoke bounds, and existing workflow are unchanged. This revision does not imply global injectivity or continuous collision-free trajectories.
