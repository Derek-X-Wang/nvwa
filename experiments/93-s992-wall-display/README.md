# S992 shading-only fallback

The single physical candidate on
`brain/nvwa-s992-wall-balance-candidate` at
`63f22a719f99bd34718a99f3d8913df5283c1e22` is **NO-ADOPT**.
[Run 51976474172](https://github.com/Derek-X-Wang/nvwa/actions/runs/51976474172)
completed both 1,141-state trajectories. The first unmet gate was settling;
the gated slider job was skipped. No retuning or new physical candidate is
part of this work.

| 3× hold measure | S986 control | S992 candidate |
| --- | ---: | ---: |
| Lower absolute front gain | .364093783023725 | .42461680951118697 |
| Lower absolute crown rise | .7703537050694328 | .6205670633041421 |
| Front / depth | .4283456270867354 | .49954918766022005 |
| Crown / height | .3851768525347164 | .31028353165207107 |
| Full height gain / height | .5356436082002949 | .428037141519118 |
| Actual lower volume / rest | 2.98587422723187 | 2.9964166653945505 |
| Upper material centroid lift / height | .4595950021413861 | .3234950213816026 |
| Hold maximum drift (limit .001) | 2.6332365946538837e-7 | .0017288229332877677 |
| Hold maximum speed (limit .003) | .000001552674932852084 | .119522392534608 |
| Upper projected near patch fraction | .03435781302367135 | .031268511994432126 |
| Same region plane sag reduction | .5751955308015946 | .5602501225860785 |
| Near patch current / contact-off plane RMS | .009957148448404802 / .02343936839265589 | .007961785163579019 / .018105258403681632 |
| Near patch current / contact-off dihedral RMS, rad | .08459854688906691 / .10928517601609446 | .1173393460560947 / .08211353607334114 |
| Free cap area | .7173477321439719 | .7043288501985975 |
| Free cap mean outward displacement | .016128198645423985 | .012863875262705436 |
| Free cap mean upward displacement | .5871661747861061 | .415755459423029 |
| Free cap both-direction area fraction | 1 | .8522580885179529 |
| Free cap maximum outward displacement | .03020005758650346 | .03410051643216283 |
| Free cap maximum upward displacement | .606825658996049 | .44326929801425097 |
| Upper depth gain / rest depth | .05160548881301974 | .059124447023154 |
| Upper height retained | .874174219306375 | .860722429880071 |

The attempted candidate changed directional growth (.44,.28,.28) to
(.38,.28,.34), upper shear 15 to 12, upper wall springs 5 to 7.5, and
resolution six to eight cells (432 to 768 boundary triangles and 1,296
to 3,072 tetrahedra per body). Though the geometric attachment rule was
unchanged, the lower fixed-node count changed from 6 to 9 and its discrete
rest backing area from .6158196959288329 to .5293085071189116. Thus mesh
resolution, discretized mass/constraint stiffness and attachment area
confound attribution to directional growth. The stronger spring and softer
upper also confound the decreased lift and changed patch. The larger
fixed underside region showed a translation-invariant sag reduction of
.38418451743781734 and normal dispersion reduction of .12751476194124212,
but dihedral dispersion increased by .49719508418195013. Exact contact-on
held upper speed was .034472739781006456 with lower speed
.000038131842903725846. The high hold speeds despite the small centroid
motion and recovery suggest localized contact motion, not a settled
deformation. The logs do not isolate the cause.

One unimplemented follow-up hypothesis is a spatially graded growth metric
on the original six-cell mesh: keep reference growth at the lower contact
crown and anchor zone and redirect lateral growth toward wall-normal growth
in a predeclared free-front material region. Require the local exponents
to sum to one, hold the upper stiffness and springs fixed at the accepted
values, and keep the exact contact solver/hold gates. This separates the
free front expansion mechanism from the crown/support and removes the
remesh and passive-attachment confounds. Assess the contact patch
independently with the matched null and fixed underside regions. This
hypothesis may still leave too little underside flattening and has not been
run.

## Display change on the accepted track

This separate branch starts at
`44beb4b23568127c0550013433bdbe42cff70d7e`. It imports the original
`experiments/91-s986-wall-signal/interactive/track.cjs` and
`bundle.cjs`, pins their blobs and the original player, and checks the
six source blobs from physics `5093c044706b912992eeed5566264223441fa540`.
It regenerates the accepted track and runs all original gates, including
the settled physics sizes, sampled Float32 interpolation checks,
continuous determinant and volume bounds, and recovery.
The exact accepted track digest from
[run 51968230153](https://github.com/Derek-X-Wang/nvwa/actions/runs/51968230153)
must match
`8eefa2fd4e2595057473f0a8b8e5958b6b88b3e40761f665d1cbbdc2e668e984`.

The production HTML differs only by setting the body facet blend from .22
to zero, plus its player hash. Area-weighted vertex normals are shared
across the same vertices; wall shading, camera, mesh geometry, interpolation,
track and colors are unchanged. This can soften shading seams but cannot
round the polygonal silhouette. The generated page retains every original
browser acceptance gate. A test-only extension compares actual expanded
WebGL position-buffer checksums, repeated vertex normal divergence, and
shared color-interior pixel luminance gradients for both blends at 1, 2.333
and 3 in both fixed views. Color-mask differences measure the effect on
classified pixels and do not certify silhouette changes.
Only numeric readbacks are printed; the pixels and package are kept in
memory. No local execution, export, upload, deployment or presentation is
included. The physical front/contact outcome remains the S986 control.
