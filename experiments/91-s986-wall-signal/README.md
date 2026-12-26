# S986 wall protrusion signal

The immutable S985 comparison is [the original shallow wall lift sample](../90-s985-wall-lift/README.md), pinned at `b0c54c0cfc43f9ba374ee8f85069a90ff00cbbaf`. Its hosted result at 1.8× target volume had a held upper material-centroid rise of .04504177 and a pole lift of .03786711, with all its dynamic gates passing. Its geometry is a clipped full ellipsoid. S986 preserves those files and imports the same dynamic solver, including its contact projection, volume/shear constraints, damping, wall, crossing and inversion checks. The comparison is repeated with extra measures to establish the shallow reference on the same reporting basis.

## Numerical signal

Both candidate bodies have complete flat backs constrained to the same wall (world Z = 0) and curved, rounded half-ellipsoid surfaces. Astra specifies lower radii (1,1.05,.85), upper (.65,.75,.60), .03 initial vertical gap. The geometry builder uses half of the existing cube-to-sphere mapping and the same six-tet cell decomposition at resolution six. It checks curved surface radii, closed topology, positive rest tetrahedra, backing area and fixed-node membership. The lower is fixed in a small disk patch below its center (normalized vertical center -.45, radius .36). The upper disk has no fixed node and moves tangentially on area-weighted passive wall springs with stiffness 5 per unit rest area, a first-trial implementation choice. The springs act from the original rest coordinates without a changing target. The full backing remains exactly at z=0 through prediction, every correction, and output. The elastic gradients exclude the constrained normal degree of freedom.

The paired bench changes only interbody contact between on and off trajectories. The upper target remains 1 throughout, and the inherited solver has no upper motion drive. The old 60 Hz, eight fixed scans, .44/.28/.28 growth metric, damping, signed sampled body/wall gaps, crossings, output and intermediate determinant checks, volume error <5% against the moving target, stable hold and recovery remain. Smoothstep segments reach 1.8, 2.2, 2.6 and 3 at 120, 180, 240 and 300 ticks, hold for 180 ticks, reverse the same 300-tick path, then allow 360 ticks for passive recovery. The contact-off trajectory must show intentional overlap, an upper nodal residual <= 1e-6 and no contact load. End separation is required for both.

New physical measures are computed from current signed tetra volumes and centroids. At a 3× target, the actual lower ratio must remain in (2.85, 3.15) across the last half-second of hold. The upper mass centroid, integrated with the tetra rest masses, must rise by at least .25 of the whole rest vertical extent throughout that window. Report the current volume centroid and bottom-minus-mass-centroid displacement separately. Surface comparison is measured at the end of the settled hold.

- The contact patch comes from overlap of the solver's directional triangle projections, clipped to its .002 near-gap band. Report actual patch area, projected coverage, face count, shared-edge count, RMS dihedral angles, RMS normal dispersion, and plane RMS for the same material region in the matched contact-off hold. Require at least two shared edges and a reduction of more than 1% in both RMS dihedral and normal dispersion, with nonzero uncontacted curvature. This is a provisional numerical resolution criterion for visible flattening.
- The upper free cap is fixed by the rest geometry, above the rest centroid and beyond half of its wall-normal depth, excluding contacting faces. Report area-weighted outward/upward displacement relative to contact-off, both-direction area fraction and maxima. In the attached candidate require measurable positive front depth gain and crown rise relative to contact-off. Report the projected patch fraction of the upper downward-facing projection, sag reduction (plane RMS versus the corresponding rest patch), depth gain, crown rise relative to whole rest height and height retained. Astra's tentative guides (10%, 50%, 5%, 15%, 75% respectively) are reported independently from the hard gate outcome.
- Log the held summary as soon as it is available, then the completed trajectory, paired metrics and exact failed tick/target/reason. The old reference reports all new surface measures without requiring it to meet the new physical thresholds.

On the standard free hosted Ubuntu runner, the scoped job uses the pinned checkout action and built-in Node, branch-scoped push, no installation, artifacts, caches or uploads. It emits numeric summaries only. The current run attempts Astra's single minimal candidate. No static reference, KKT or energy criterion is part of this bench.

## Hosted reference receipt

[Run 51964784589](https://github.com/Derek-X-Wang/nvwa/actions/runs/51964784589) passed on `17313623d00b4d5d8d1f860f02e7191d629e08c6` in 1m16s on the standard Ubuntu runner. Both 601-state trajectories and the negative controls passed. This repeats the historical 1.8× material-centroid lift and pole lift to within 1e-5 units. It is the shallow comparison only.

| Held measure | Contact on | Contact off |
| --- | ---: | ---: |
| Actual lower volume / rest volume | 1.8008885335943106 | 1.8015634079750003 |
| Upper whole rest height | 1.3 | 1.3 |
| Upper material-centroid lift | .04504176650559044 | 2.0872192862952943e-14 |
| Upper actual-volume-centroid lift | .045217075867472145 | 2.142730437526552e-14 |
| Upper actual-volume-centroid lift / rest height | .03478236605190165 | 1.6482541827127323e-14 |
| Upper top-pole lift | .037867113803944585 | -1.4432899320127035e-14 |
| Upper load | 2.139610373349723 | 0 |
| Upper patch normal RMS (radians) | .08419971190423124 | .25077636461953234 |
| Upper patch dihedral RMS (radians) | .11195735364290242 | .2845894330073685 |
| Upper patch plane RMS | .0047726598491219735 | .009926316976070224 |

The contact patch has area .011783646394504008, projected area .01114180262038198, 15 faces and 16 shared edges. Its free cap has area .9289006340850944, mean outward displacement -.0057648703913783465, mean upward displacement .050791351557050425, outward/upward area fraction .2809402429938379, and maximum outward/upward displacements .012394173351914173 and .0742340074473925. The patch flattening criterion passes, and the free-cap mean outward/upward criterion fails. The 3× growth and 25% centroid targets remain unproved.

Contact-on minimum sampled gap 9.999999997858944e-8, zero true crossings, self crossings, inversions or anchor/wall violations; minimum output determinant .8002585424391795 and intermediate determinant .5520701270749111. Its maximum moving-target volume errors were .0006668607421338457 and .0006178140515156194 as fractions. Last-half-second maximum drift 3.4156922605388366e-9, speed 2.1234986766180774e-8, minimum centroid rise fraction .03478236574625631, final maximum rest residual 2.8159346456504524e-7. The contact-off minimum gap was -.14535327504086887 with up to 50 intentional crossing pairs and upper maximum nodal residual 6.441752815387556e-13. Both recovered and separated.

## Astra minimal candidate receipt

[Run 51965684695](https://github.com/Derek-X-Wang/nvwa/actions/runs/51965684695) passed in 2m22s on source `5093c044706b912992eeed5566264223441fa540`. All hard paired physical and surface gates passed, first unmet gate `null`. The projected patch size is the only unmet tentative visual guide. Presentation and interpolation remain unverified.

| Growth checkpoint | Actual lower volume / rest | Upper mass-centroid rise / rest height |
| --- | ---: | ---: |
| 1.8 | 1.797001961419697 | .196002692730326 |
| 2.2 | 2.1942172502398805 | .28927257304960047 |
| 2.6 | 2.5904313775728633 | .3763810394291717 |
| 3 (ramp end) | 2.9858550587456025 | .4559790496049312 |
| 3 (held) | 2.98587422723187 | .4595950021413861 |

The last half-second minimum actual lower volume ratio was 2.9858742268863105, maximum 2.985874229124456; minimum upper mass-centroid rise fraction .45959498699510604. The maximum mass rise fraction during the trajectory was .46205787704906004 at tick 314 with target 3 and actual lower ratio 2.9859230411492144. At hold the upper mass-centroid displacement was .597473502783802, with height 1.3, current volume-centroid displacement .5965707456084266, whole bottom rise .7213560423323697, bottom-minus-mass-centroid .12388253954856776, and crown rise .5577825274306571. Contact-on held upper spring force in X was -4.3975021970610095 against a 4.394823200026495 positive contact load. Mean tangential upper backing rise was .5810455716691586. The matched contact-off upper mass-centroid rise fraction was 2.4074780624752107e-14 and maximum nodal residual 7.409798942426362e-13, with zero contact load.

| Held surface measure | Actual | Tentative guide |
| --- | ---: | ---: |
| Projected patch / upper projection | .03435781302367135 | .10 (unmet) |
| Rest patch sag reduction | .5751955308015946 | .50 |
| Front depth gain | .05160548881301974 | .05 |
| Crown rise / whole rest height | .42906348263896704 | .15 |
| Height retained | .874174219306375 | .75 |

Actual near patch area .026593638177286022, projected patch .02645853909646441, upper projection .7700879877958293, 19 faces, 21 shared edges. Contact, matched-off and rest plane RMS respectively .009957148448404802, .02343936839265589 and .023439368392695285; contact and matched-off normal RMS .08070817053719605 and .2065065396844109 radians; dihedral RMS .08459854688906691 and .10928517601609446 radians. The free upper cap mean outward and upward displacements were .016128198645423985 and .5871661747861061, with both-direction area fraction 1. The depth increased from .6 to .6309632932878119.

Both trajectories completed 1141 states. Contact-on minimum gap 9.999999986409769e-8, zero body/self crossings, backing error zero continuously at the checked prediction/correction/output samples, zero wall or anchor error and no tetra inversions. Minimum output determinant .9007004897197207, intermediate determinant .7235033940317793; lower and upper maximum target-volume errors .0047466670407394496 and .0029432219903982038 as fractions. Last-half-second drift 2.6332365946538837e-7 and speed .000001552674932852084; final maximum rest residual 6.837691833244887e-7. Both separated and recovered. The contact-off intentional overlap reached -.8285190318540404 and 115 crossing pairs with zero self-crossing. The lower fixed patch had 6 nodes and area .6158196959288329 of 3.260172232777247; both complete backs had 49 wall-plane nodes. No player changes or Mac execution were made.

## Presentation outline after numerical signal

1. Budget an initial five independently settled sizes at target ratios 1, 1.5, 2, 2.5 and 3 once the 3× candidate passes. Intermediate sizes retain all applicable physical safety/settling gates; the contact/shape signal must be preserved at the accepted endpoint. Refine only intervals that fail the swept-interpolation checks. Reuse the same accepted topology and fixed wall attachments. Keep the exact actual and target volume of every settled size in the package metadata.
2. Test each proposed piecewise-linear nodal interval before exposing any slider stop. Use at least 17 evenly spaced points per interval for the full sampled gap, true crossing and geometry checks, including reverse traversal and non-key stops. The signed determinant of each linearly interpolated tet is cubic; evaluate its extrema as well as endpoints, and evaluate the cubic total volume against the linearly interpolated target. The wall and fixed-node coordinates remain valid by linear interpolation of valid endpoints. For continuous self/interbody crossings use conservative space-time bounds and refine unresolved intervals; a sampled test alone cannot certify an arbitrary intermediate stop. Every intermediate stop must use the same tested interpolation rule, with unresolved intervals explicitly blocked from a full sweep claim.
3. Only after the numerical and interpolation signals, build the standalone offline playback. Fixed 45° default view, pure side-view toggle, solid colors, subtle facets, stable wall and camera framing. No shape solver in the player. Budget geometry and embedded data so opening to first rendered frame takes less than 3 seconds offline. Verify offline opening, arbitrary intermediate stops, both camera positions and correct solids in the authorized shared presentation slot. Preserve the exact geometry-source and track identity. No local generation, viewing or publishing before the slot is granted.

## Interactive source and audit

`interactive/` pins all six physics and metric source blobs from `5093c044706b912992eeed5566264223441fa540`. The original shallow sample is unchanged. The interactive stage initially budgets nine settled target sizes, from 1 to 3 every .25, with 60 ramp ticks and 180 hold ticks at each new size, checking the last 30 ticks against the original quiet gates. It then reverses and recovers using the pinned physical solver. Every simulated state is subject to the same geometry, volume, crossing and backing gates. The 3× endpoint also retains its mass-centroid and surface signal. The matched contact-off null remains established by the pinned paired run.

The renderer and numeric audit both use `reconstruct.js`: piecewise linear interpolation of stored Float32 nodes, rounded to Float32 at the actual slider position. No snapping or runtime solver. If raw interpolation conflicts with contact, the package planner may bake a small lower-only clearance into free nodes, never touching the upper or the lower fixed patch. The exact amount is reported per size, capped at .002 units. The raw settled states remain unchanged and separately measured. If that clearance budget is insufficient, add an independently settled midpoint and retry, with at most 17 stored sizes. No solver runs in the page. Every accepted rendered interval is checked at 129 evenly spaced fractions (at most .001953125 in volume target for the initial spacing), using the actual Float32 mesh for sampled signed body gaps, self/interbody true crossings, wall/anchor fidelity, inversion and relative volume. Continuous determinant and volume bounds use each tetra's cubic polynomial and a conservative Float32 rounding perturbation. Triangle crossings and body gap are sampled, and remain uncertified between those samples; report exact spacing and any rejection. The displayed fixed coordinates equal the Float32 encoding of their source rest positions.

The standalone `player.html` embeds the checked Float32 track and the exact shared reconstruction function. It starts at size 1 with a fixed 45° view; selecting Side uses a pure wall-side camera, and continuous arbitrary slider stops retain the selected target. Reload starts at size 1 and 45°. The package budget is 512 KiB. The hosted check builds the HTML only in memory, opens it as a data URL in the existing headless Chromium with offline mode enabled, and checks initial and reload first-visible timing (<3s), arbitrary target checksum, side camera, stationary stop, reverse and rest reconstruction, and zero external HTTP requests. It creates no exported files, screenshots or artifacts. The real Mac first visible time and visual inspection remain pending the explicit single presentation slot.

After a hosted pass and the slot grant, generate the private offline HTML with `node experiments/91-s986-wall-signal/interactive/package.cjs <absolute-private-output.html>`. It regenerates and audits the same stable states and actual Float32 representation, then exclusively creates a private file. Package bytes and source/track hashes are reported; the package contains the physical reference and disclosure of the 3.44% localized patch and 57.52% sag reduction. Do not run the command before the presentation slot or commit the resulting page.
