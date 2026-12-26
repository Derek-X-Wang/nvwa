# Wall · growth against a passive soft body

Open [wall.html](wall.html) locally alongside its two scripts when the visual review slot is available. Choose Two bodies, raise the lower target-volume slider, wait, then return it to 100%. The Lower only and Two bodies · no growth controls use the same solver and fixed wall. The page is self-contained and needs no server or network.

## Result

**Max defensible in the fully checked candidate: 8.65% peak full-axis compression, 8.35% after hold. The 30% goal is unmet.** The material pole chord shortens by 13.62% at its peak and 13.17% after hold. A substantial part of the observed motion is upward lift. The larger compression figures from unsuccessful screening trials were transient measurements before an invalid determinant and do not qualify as accepted results.

Basis is the local Node trajectory of the exact page physics source. Dimensions are synthetic units.

| Metric | Initially | Held pair | Recovered pair |
|---|---:|---:|---:|
| Lower target volume / free volume | 100% | 220% | 100% |
| Upper full axial compression | 0% | 8.351% | −0.000003% |
| Upper material-pole chord compression | 0% | 13.169% | −0.000003% |
| Upper transverse extent Y / Z change | 0 / 0% | +2.293 / +3.633% | <0.00001% |
| Upper upward centroid displacement | 0 | 0.075108 | −0.000000081 |
| Upper lower / upper pole upward displacement | 0 / 0 | 0.228157 / 0.056964 | both <0.000001 |
| Lower axial extent change | 0% | +34.965% | −0.000006% |
| Current-target volume error lower / upper | 0 / 0% | −0.7464 / −0.2597% | both <0.000001% |
| Minimum projected gap | 0.054411 | 1e−7 | 0.054411 |
| Contact event span X / Y / Z | 0 / 0 / 0 | 0.068764 / 0.364725 / 0.147688 | 0 / 0 / 0 |
| Maximum nodal residual lower / upper | 0 / 0 | 0.414324 / 0.282468 | 0.000000520 / 0.000000167 |

Lower-only control at the same held target has axial growth +36.271%, transverse +23.765% / +35.645%, upward-facing pole advance 0.326541 versus 0.297420 with contact. The no-growth pair preserves its initial clearance and both bodies' free-rest positions to within 6e−13 units. Thus lower growth creates the contact, and contact modifies its deformation as well as the passive upper body's shape.

## Method

- Source follows S955 at [cba2db91](https://github.com/Derek-X-Wang/nvwa/commit/cba2db91a8b02bd12e24da103cdb0dbbaa8a3a29), which ported the S939 decoupled compressible Neo-Hookean XPBD constraints, lumped tetrahedral masses, positive tet winding, projected vertex/face and edge/edge separation events, and independent strict crossings. The sample is isolated from product code.
- Procedural cube-to-sphere lattice mapped to unequal rounded ellipsoids. Lower semiaxes X/Y/Z = 1/1.05/0.50 and upper = 0.65/0.75/0.35. Clip the rear of each at normalized Z = −0.72 and move its patch onto fixed Z = 0. Centers along X start at −1.03 and +0.65. Each has 25 independently fixed rear nodes. Zero inverse mass keeps them fixed, unilateral wall projection enforces nonnegative Z.
- The contact axis is +X (upward on screen). The lower evolves a stress-free growth metric with diagonal factors g^0.44, g^0.28, g^0.28. Their product is exactly g, the slider-controlled volume ratio. Elastic projection uses F times the inverse growth metric. The upper has g = 1 at every step. No driven rigid translation, orientation or prescribed upper shape. Lower and upper free volumes are 2.020414 and 0.656634. Density 1, shear 200 lower and 15 upper, bulk 6400 both. The material parameters are synthetic.
- The target ratio moves at 0.85/s of simulated time, with 1/60 s steps and eight alternating-order XPBD sweeps. Velocity damping exp(−8h). The contact projection acts only along X with equal and opposite mass-weighted corrections to the two participating triangles. It uses a 1e−7 gap guard, near-contact threshold 0.002. This is a directional hard-contact model for ordered bodies, so contact cannot be interpreted as general arbitrary-normal contact.
- Full axial compression = 1 − (current upper max X − min X) / 1.30. Pole chord compression = 1 − (current upper free-pole X separation) / 1.30. The latter follows material points and equals (contact-side lift − top-side lift) / 1.30. Centroid lift and the two pole lifts are separate signed measures. Transverse bulge is actual extent change relative to the corresponding free extent. The volume error is signed tet volume / (free volume × current growth ratio) − 1.
- A failed prediction, elastic evaluation, correction sweep, final crossing/clearance check, wall violation or anchor violation rejects the step and restores the previous positions, velocities and growth. The page displays the error and Reset starts a new trial. Arbitrary interactive trajectories have only the live discrete checks, not an exhaustive proof.

The initial isotropic-growth and stiffer-lower trials mostly displaced the upper without much extent reduction. A shallow, broader upper mount with isotropic growth to 350% passed a full trajectory (7.70% peak, 7.58% held); further growth failed at ~393%. Stronger or more directional rest-metric trials inverted tets earlier. A longer lower at 180% axial radius with isotropic growth reached ~9.19% at one screened state before failing near 218% growth. Mild directional growth to 220% was selected because it passed the entire checked approach, hold, release and recovery trajectory with higher held compression. Increasing its growth above ~235% caused a corrected-tet failure during screening. No claim of a global optimum is made.

Independent Astra and second built-in contact reviews supported +X unilateral projection for these ordered solids while flagging small inverse-mass denominators at anchored rear regions and the difference between lift and compression. Astra proposed the longer-lower trial. Fable was unavailable in the built-in model list.

## Discrete coverage

`node check.cjs` runs the browser's exact physics source. Negative controls witness deliberately overlapping bodies (gap −0.065589, 30 crossing pairs), inverted tets, analytic growth-relative volume, strict cross/self intersections and shared-vertex, endpoint and coplanar exclusions. Each of the three trajectories checks 411 states (initial, 85 ramp, 90 hold, 85 reverse, 150 recover). Pair and no-growth states each examine 186,624 cross-body and 181,056 eligible same-body pairs. Single states examine 90,528 eligible same-body pairs. Total 339,439,968 eligible pair visits across the three trajectories.

All three had zero sampled crossing pairs, inverted tets, wall penetrations or anchor displacement. Minimum pair output J = 0.580232, minimum pair prediction/post-sweep J = 0.109753, worst pair absolute target-volume error = 0.7487%. Single worst absolute error = 0.7039%. Gap checks cover vertex-face and edge-edge overlap events. The independent crossing predicate tests strict edge-through-triangle intersections after bounding-box rejection. Same-body pairs sharing a vertex, coplanar and endpoint-only intersection are excluded. Discrete results are no proof of continuous collision freedom or general injectivity.

## Resolution and display

Each simulated body has 343 nodes (218 boundary, 125 interior), 1,296 tets and 432 actual boundary triangles. Both together have 686 nodes, 2,592 tets and 864 boundary triangles, 2.25 times the S955 surface triangle count. Both oblique and side views render these exact boundaries with per-face flat shading, no smooth subdivision, wireframe or exported mesh. The side view marks the fixed rear-patch spans. Dashed upper outline shows its fixed free-rest silhouette. Canvas depth sorting is an approximate display method; collision evidence comes from the independent geometry checks.

Local CLI on the checked trajectory measured approximately 40.2 ms solver + 11.3 ms independent checks per pair step, so 60 simulated steps/s is not feasible at that measured speed. The page renders at most one solved step per animation frame and exposes separate solver, measurement and drawing timings. Simulation time may run slower than wall time. The hosted browser verifies true interaction and reports timings; the local visual playback review is deferred to the owner's slot.

## Hosted path and source boundary

The isolated push workflow runs only on `brain/nvwa-s974-wall` in the public repository on a standard Ubuntu runner. It uses a source SHA check, read-only checkout without persisted credentials, preinstalled Node/Python/Chrome/ChromeDriver, and no added dependencies. The browser loads the real offline page, sends native range keys and mode-selection interactions, measures every completed step, and validates release. The driver records owned process identity and rechecks it before deleting its own browser session and terminating its own driver. Missing browser binaries fail the browser check.

Only synthetic generator/solver, UI, checks, documentation and the branch-specific workflow are versioned. No external resource, image, generated mesh, replay, artifact, cache, deployment or main change is required.
