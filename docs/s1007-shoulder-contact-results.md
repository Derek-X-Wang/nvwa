# S1007 frozen shoulder contact trace — FIT FAIL retained

## Exact identities and verification

| Receipt | Exact SHA | Hosted run |
| --- | --- | --- |
| Partial S992 player | e535380b4483f3405c20edf73372c7813c22afca | https://github.com/Derek-X-Wang/nvwa/actions/runs/51980719168 |
| Frozen solver | 5bd590edc5f60d742788e247836d4148d56fbbd3 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51978575614 |
| Full frozen control, actual FIT FAIL | bac21cef927f6141d8d86a4e0f52b45a7a45d685 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51985523097 |
| Seam-only candidate, FIT FAIL / NO ADOPT | ab2dc29238b9c016b82bc86b0163bdcd68fdf617 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51986499137 |
| Read-only contact trace, reproduced FIT FAIL | e952c145908b6930c9c469732cccdfb31ec96ad1 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51988046596 |

The original control completes growth, static shrink and full motion/physical return at 840/1380/2940; static fit passes, gesture fails at 1335 (59.486876711°) on the one-tick cadence and 1338 on the original six-tick cadence. The 75° hold worst margin is -.0268030. The recovery vector, stretch maximum 1.2265062614401443, minimum intrinsic area .8884004 and all 1590 interior playback samples match the prior verified control. Geometry gates pass. No dynamics, fit thresholds, material, pattern, input path or disposition changed. The green job proves reproduction of the red fit, not a corrected garment.

## Coverage and limits

The observer reads actual solved ticks 1200–2940 inclusive (1741). The selected projection observations comprise 500 complete same-input one-tick shadow replays, each independently advanced from the complete pre-step state with exact equality to the original post-step state, including velocities, previous positions, multipliers and contacts. The original solver is uninstrumented within its step. Projection samples use every six ticks plus every tick 1280–1350, every tick 1440–1620, and fixed landmarks. No raw trajectory output. A gap is nearest-surface proximity, while activity here requires an actual nonzero position correction applied to that particular material vertex. No continuous contact or crossing proof.

## Vertex 208 and the fixed five-vertex collar span

Envelope margins are signed distances to the six original faces in yaw-removed body axes. For vertex 208 the first breach is the medial bound; the other five components at that tick are all positive.

| Tick / pose | Medial | Lateral | Lower | Upper | Back | Front | Nearest support | Own gap | Actual correcting support |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| 1200 / 34.60° | .0749527 | .2900473 | .1455750 | .1314250 | .1060492 | .3039508 | upper chest | .0154001 | upper chest |
| 1290 / 45.72° | .0792476 | .2857524 | .1445850 | .1324150 | .1056647 | .3043353 | upper chest | .0153772 | upper chest |
| 1326 / 56.69° | .0227713 | .3422287 | .1514416 | .1255584 | .1067079 | .3032921 | upper chest | .0126507 | upper chest |
| 1334 / 59.18° | .0006007 | .3643993 | .1668137 | .1101863 | .1034749 | .3065251 | neck | .0121355 | neck |
| 1335 / 59.49° | -.0002648 | .3652648 | .1733086 | .1036914 | .1024921 | .3075079 | neck | .0122463 | neck |
| 1440 / 75° | -.0230341 | .3880341 | .2632156 | .0137844 | .0929907 | .3170093 | neck | .0127708 | neck |
| 1527 / 75° | -.0268030 | .3918030 | .2583078 | .0186922 | .0884270 | .3215730 | neck | .0126480 | neck |
| 1620 / 75° | -.0262396 | .3912396 | .2592445 | .0177555 | .0891461 | .3208539 | neck | .0126626 | neck |
| 2040 / lowered | .0228712 | .3421288 | .1536312 | .1233688 | .1063027 | .3036973 | upper chest | .0148415 | upper chest |
| 2400 / yaw returned | .0554907 | .3095093 | .1488706 | .1281294 | .1062493 | .3037507 | upper chest | .0151421 | upper chest |
| 2760 / size returned | .1281572 | .2368428 | .1248041 | .1521959 | .1154864 | .2945136 | upper chest | .0181622 | none |
| 2940 / settled return | .1339794 | .2310206 | .1219215 | .1550785 | .1141561 | .2958439 | upper chest | .0179183 | none |

At first failure, the five original collar vertices 186/187/188/208/209 have neck gaps .0121758/.0123729/.0114475/.0122463/.0116429. All five receive actual neck corrections; the .0114475 span-minimum belongs to vertex 188. Vertex 208's own gap is .0122463, and actual contact is confirmed by 16 nonzero position updates from neck projections that tick. The span support margin is +.0785525 while the medial envelope margin fails. In all 1741 solved ticks, vertex 208's gap stays in [.0115909,.0189619] and the five-point span's maximum is .0401383, with zero observations above .09 and zero interior witnesses.

| Window | Solved ticks | Vertex 208 active correction / projection samples | Span any active support / projection samples | Vertex 208 nearest surface counts |
| --- | ---: | ---: | ---: | --- |
| 1200–1290 | 91 | 25/25 | 25/25 | chest 91 |
| 1291–1334 | 44 | 44/44 | 44/44 | chest 40, neck 4 |
| 1335 | 1 | 1/1 | 1/1 | neck 1 |
| 1336–1439 | 104 | 29/29 | 29/29 | neck 104 |
| 1440–1620 | 181 | 181/181 | 181/181 | neck 181 |
| 1621–2040 | 420 | 70/70 | 70/70 | neck 130, chest 290 |
| 2041–2400 | 360 | 60/60 | 60/60 | chest 360 |
| 2401–2760 | 360 | 35/60 | 60/60 | chest 360 |
| 2761–2940 | 180 | 0/30 | 30/30 | chest 180 |

Each vertex in the span receives body corrections on every sampled tick through yaw return, and the span has active chest or neck support on every sample. Some vertices also receive head corrections during the lift/hold. Every sample during approach and hold has actual support correction at vertex 208; in three samples through lowering the correcting surface differs from the nearest geometric surface. During return, 208 and 209 can be near the chest with no active correction, while the other three vertices still receive chest corrections. This demonstrates why proximity and projection activity must remain separate.

## Kinematics and correction timing

Relative motion subtracts movement of the previous nearest surface material point (including actual body pose/size), then projects to that surface's tangent plane. X is positive outward, Y upward, Z depth in body axes. On a nearest-identity switch this uses the previous surface for that one interval; the switching count is included.

| Window | Vertex 208 net tangent X,Y,Z | Span mean net tangent X,Y,Z | Vertex 208 tangent path | 208 net displacement in moving shoulder axes |
| --- | --- | --- | ---: | --- |
| 1200–1290 | +.0042989, -.0009686, -.0003922 | +.0041006, -.0008634, -.0002861 | .0047212 | +.0766497, -.0006670, -.0003844 |
| 1291–1334 | -.0782717, +.0253805, -.0032468 | -.0779938, +.0246705, -.0010633 | .0910748 | +.0668949, -.0645944, -.0021898 |
| 1335 | -.0009169, +.0064937, -.0009411 | -.0006383, +.0072488, -.0001910 | .0066253 | +.0075352, -.0035899, -.0009828 |
| 1336–1439 | -.0229553, +.0898092, -.0092592 | -.0188175, +.1016927, -.0076448 | .0940925 | +.1975999, -.0044966, -.0094786 |
| 1440–1620 | -.0031715, -.0039061, -.0039486 | -.0002475, -.0004380, -.0052875 | .0098838 | -.0046348, -.0021177, -.0038674 |
| 1621–2040 | +.0473661, -.1055783, +.0184351 | +.0372513, -.1199034, +.0144705 | .1335482 | -.3823379, +.0392574, +.0171566 |
| 2041–2400 | +.0354474, -.0050237, +.0010413 | +.0333518, -.0055395, +.0013428 | .0639703 | +.0241454, +.0224432, -.0000534 |
| 2401–2760 | +.1024824, -.0266763, -.0025894 | +.1053483, -.0286882, -.0026038 | .1073574 | +.0310656, +.0626903, +.0092371 |
| 2761–2940 | +.0058957, -.0026695, -.0014321 | +.0058359, -.0021751, -.0011881 | .0159530 | +.0034101, +.0055298, -.0013303 |

All five vertices switch nearest support from chest to neck during approach and back during lowering. Tangential motion shows a strongly coherent inward/upward migration of the collar span before and through breach while support correction persists, then nearly static displaced contact during the hold. The moving shoulder axes are explicit rotating coordinates; their displacement includes changing arm pose and is distinct from relative tangential surface motion.

Position correction magnitudes below are summed over the original solver's eight sweeps for the right seam's sleeve stretch updates on seam vertices. They are not force measurements. The observed magnitude rises from .1073754 at 1290 to .1829454 at 1326 and .2037286 at 1334 (one tick before breach), .2030126 at 1335 and .3974251 at 1440. During the hold the peak traced magnitude is .4021621 at 1519. At 1335 the net correction of those sleeve stretch updates on the seam is +.0310758 outward / +.0528512 upward, with the adjacent bodice stretch on seam showing -.0298341 inward / -.0468397 downward. They are consistent with motion transferring through the garment but do not directly identify a cause of slip. Vertex 208 itself at 1335 receives summed edge-correction X=-.0065197 and body-correction X=+.0064202, bend-correction X=-.0000641. These are opposing solver position updates, not forces. Within-tick normal and distance projections can cancel, while the solved vertex still moves tangentially. Timing and correction magnitude alone cannot prove that sleeve pull causes the transition.

## Single next hypothesis, not implemented

The evidence favors slide along supported collar surfaces over a loss of nearby support at onset. The existing body projection applies only an ellipsoid-gradient correction and does not oppose relative tangential slip. Test a passive, bounded tangential contact response at actual active garment/body contact (a Coulomb-style response limited by the accompanying unilateral normal correction, in the moving support frame). Use the same geometry, material, fit envelope and motion. Release the tangential correction when contact is inactive, and handle simultaneous surfaces without double counting correction. Do not attach cloth to the body. The observation does not establish the correct coefficient or show that this change will pass shoulder retention or recovery; those outcomes would require a separate authorized matched physical test. No new policy or variant in this round.

No Mac runtime/test/build/browser, private data, artifacts/uploads or new variants. Source-only preparation and one scoped free standard hosted runner execution.
