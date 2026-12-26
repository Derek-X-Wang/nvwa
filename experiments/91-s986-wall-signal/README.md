# S986 wall protrusion signal

The immutable S985 comparison is [the original shallow wall lift sample](../90-s985-wall-lift/README.md), pinned at `b0c54c0cfc43f9ba374ee8f85069a90ff00cbbaf`. Its hosted result at 1.8× target volume had a held upper material-centroid rise of .04504177 and a pole lift of .03786711, with all its dynamic gates passing. Its geometry is a clipped full ellipsoid. S986 preserves those files and imports the same dynamic solver, including its contact projection, volume/shear constraints, damping, wall, crossing and inversion checks. The comparison is repeated with extra measures to establish the shallow reference on the same reporting basis.

## Numerical signal

Both candidate bodies must have complete flat, fixed backs on the same wall (world Z = 0) and curved, rounded half-ellipsoid surfaces. The geometry builder uses half of the existing cube-to-sphere mapping and the same six-tet cell decomposition. It checks curved surface radii, closed topology, positive rest tetrahedra, backing area and fixed-node membership. Geometry dimensions and resolution remain pending the specific minimal geometry receipt.

The paired bench changes only interbody contact between on and off trajectories. The upper target remains 1 throughout, and the inherited solver has no upper motion drive. The old 60 Hz, eight scans, ramp/hold/release/settle schedule, signed sampled body/wall gaps, crossings, output and intermediate determinant checks, volume error <5% against the moving target, stable hold and recovery remain. The contact-off trajectory must show intentional overlap, an upper nodal residual <= 1e-6 and no contact load. End separation is required for both.

New physical measures are computed from current signed tetra volumes and centroids. At a 3× target, the actual lower ratio must remain in (2.85, 3.15) across the last half-second of hold. The upper actual volume centroid must rise by at least .25 of the whole rest vertical extent throughout that window. Report the older material centroid too, which weights tetra rest volumes. Surface comparison is measured separately at the end of the settled hold.

- The contact patch comes from overlap of the solver's directional triangle projections, clipped to its .002 near-gap band. Report actual patch area, projected coverage, face count, shared-edge count, RMS dihedral angles, RMS normal dispersion, and plane RMS for the same material region in the matched contact-off hold. Require at least two shared edges and a reduction of more than 1% in both RMS dihedral and normal dispersion, with nonzero uncontacted curvature. This is a provisional numerical resolution criterion for visible flattening.
- The upper free cap is fixed by the rest geometry, above the rest centroid and beyond half of its wall-normal depth, excluding contacting faces. Report area-weighted outward/upward displacement relative to contact-off, both-direction area fraction and maxima. Require positive mean displacement in both directions exceeding 0.01% of the corresponding rest dimension and nonzero area moving both ways. These surface measures are independent of the centroid gate.
- Log the held summary as soon as it is available, then the completed trajectory, paired metrics and exact failed tick/target/reason. The old reference reports all new surface measures without requiring it to meet the new physical thresholds.

On the standard free hosted Ubuntu runner, the reference job uses the pinned checkout action and built-in Node, branch-scoped push, no installation, artifacts, caches or uploads. It emits numeric summaries only. The geometry-candidate input and run are deferred until the minimal geometry is settled. No static reference, KKT or energy criterion is part of this bench.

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

## Presentation outline after numerical signal

1. Budget an initial five independently settled sizes at target ratios 1, 1.5, 2, 2.5 and 3 once the 3× candidate passes. Intermediate sizes retain all applicable physical safety/settling gates; the contact/shape signal must be preserved at the accepted endpoint. Refine only intervals that fail the swept-interpolation checks. Reuse the same accepted topology and fixed wall attachments. Keep the exact actual and target volume of every settled size in the package metadata.
2. Test each proposed piecewise-linear nodal interval before exposing any slider stop. Use at least 17 evenly spaced points per interval for the full sampled gap, true crossing and geometry checks, including reverse traversal and non-key stops. The signed determinant of each linearly interpolated tet is cubic; evaluate its extrema as well as endpoints, and evaluate the cubic total volume against the linearly interpolated target. The wall and fixed-node coordinates remain valid by linear interpolation of valid endpoints. For continuous self/interbody crossings use conservative space-time bounds and refine unresolved intervals; a sampled test alone cannot certify an arbitrary intermediate stop. Every intermediate stop must use the same tested interpolation rule, with unresolved intervals explicitly blocked from a full sweep claim.
3. Only after the numerical and interpolation signals, build the standalone offline playback. Fixed 45° default view, pure side-view toggle, solid colors, subtle facets, stable wall and camera framing. No shape solver in the player. Budget geometry and embedded data so opening to first rendered frame takes less than 3 seconds offline. Verify offline opening, arbitrary intermediate stops, both camera positions and correct solids in the authorized shared presentation slot. Preserve the exact geometry-source and track identity. No local generation, viewing or publishing before the slot is granted.
