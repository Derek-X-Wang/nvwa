# S1007 shoulder round — FIT FAIL / NO ADOPT

Owner-session brain-proxy feedback guided this round. No Derek personal visual acceptance was obtained.

- Frozen player e535380b4483f3405c20edf73372c7813c22afca, [51980719168](https://github.com/Derek-X-Wang/nvwa/actions/runs/51980719168), solver 5bd590edc5f60d742788e247836d4148d56fbbd3.
- Reproduced full frozen control bac21cef927f6141d8d86a4e0f52b45a7a45d685, [51985523097](https://github.com/Derek-X-Wang/nvwa/actions/runs/51985523097). Green job verifies the intentional failed-fit control.
- Single localized seam bending candidate ab2dc29238b9c016b82bc86b0163bdcd68fdf617, [51986499137](https://github.com/Derek-X-Wang/nvwa/actions/runs/51986499137). Red job exits 1 for actual FIT FAIL / HOLD after emitting complete results, with no execution error. Only 40 of 700 bend constraints use compliance 24 instead of 12. The full input path remains +15.624794269166285%, symmetric additional opening 2.604132378194381°, turn 30°, absolute right raise 75°, physical lower, yaw return and shrink. The candidate settles from the same initial paper and uses its own actual tick-300 reference.

## Comparison

| Metric | Frozen control | Single candidate |
| --- | ---: | ---: |
| Initial and grown settlement | pass | pass |
| Static shrink fit and recovery | pass | FAIL |
| Full gesture and return fit | FAIL | FAIL |
| First shoulder slip, every tick | 1335 / 59.486876711° | 1334 / 59.180435956° |
| Right margin on that tick | -.0002648 | -.0004617 |
| First failure on original six-tick cadence | 1338 / -.0028704 | 1338 / -.0037620 |
| 75° hold worst left margin | +.0775295 at 1522 | +.0776372 at 1440 |
| 75° hold worst right margin | -.0268030 at 1527 | -.0276945 at 1531 |
| Static recovery vertex RMS | .0372228 | .0456019 |
| Static recovery shape RMS | .0343487 | .0423396 |
| Static recovery neck L/R | .0484346 / .0487648 | .0596061 / .0602361 |
| Gesture recovery vertex RMS | .0489686 | .0516642 |
| Gesture recovery vertex max | .2082596 | .0814645 |
| Gesture recovery shape RMS | .0453617 | .0475148 |
| Gesture recovery neck L/R | .0607375 / .0617027 | .0686238 / .0680320 |
| Exact input return (both forks) | true | true |
| Geometry gates (both paths) | pass | pass |
| Maximum live edge ratio | 1.2265062614401443 | 1.221466366561611 |
| Minimum intrinsic area ratio | .8884004 | .8885840 |
| Interior interpolation samples | 1590 | 1740 (150 initial settle + 1590 matched path) |
| Playback minimum body clearance lower bound | .0086626 | .0086514 |
| Playback minimum self clearance capped | .0062771 | .0063369 |

All phases complete through 840 / 1380 / 2940, including the candidate's 300-tick release/settle and a total of 3480 solved ticks across its branches. No observed vertex/edge/face body crossings, nonincident self transverse/coplanar/boundary crossings, intrinsic rank loss or adjacent foldover. Six-tick geometry samples and three interior interpolation samples per interval are distinct from every-tick shoulder measurements and stretch/rank checks. The observations do not prove continuous collision avoidance.

The first candidate failure is the same original material vertex 208, X=.1395383 in body axes against the fixed .140 medial envelope. Its nearest right support is neck vertex-support gap .0115307; the control's first failure gap is .0114475. Both are below the unchanged .09 maximum. The bend compliance change did not prevent inward slip. The shoulder fit threshold is unchanged.

| Gesture phase | Control minimum L (tick) | Control minimum R (tick) | Candidate minimum L (tick) | Candidate minimum R (tick) |
| --- | ---: | ---: | ---: | ---: |
| Turn | .0444987 (975) | .0683725 (954) | .0237993 (946) | .0774207 (953) |
| Raise + hold | .0495153 (1289) | -.0268030 (1527) | .0309310 (1289) | -.0276945 (1531) |
| Lower | .0762593 (1684) | -.0262396 (1620) | .0767075 (1682) | -.0269790 (1620) |
| Yaw return | .0738439 (2400) | .0150563 (2147) | .0773752 (2160) | .0115249 (2135) |
| Shrink | .0085658 (2760) | .0554907 (2400) | .0766679 (2746) | .0019598 (2619) |
| Return settle | .0017630 (2787) | .0771854 (2778) | .0767493 (2794) | .0029612 (2797) |

End-of-phase left/right margins respectively:

| Tick | Control L/R | Candidate L/R |
| --- | --- | --- |
| 1200 | .0532166 / .0749527 | .0369719 / .0784590 |
| 1620 | .0776181 / -.0262396 | .0777075 / -.0269790 |
| 2040 | .0784775 / .0228712 | .0784391 / .0188189 |
| 2400 | .0738439 / .0554907 | .0784416 / .0291868 |
| 2760 | .0085658 / .0772299 | .0767595 / .0029905 |
| 2940 | .0031814 / .0771966 | .0767516 / .0029760 |

Both trajectories meet the frozen quiet checks in every applicable phase. The quiet window at the 75° hold has peak vertex speed .0146599/.0172261 and vertex RMS drift .0014242/.0017145 (control/candidate). At 2940 the quiet window has peak vertex speed .0150574/.0004533 and RMS drift .0004632/.0000341. A stable but displaced garment can fail recovery. The smaller candidate maximum vertex displacement does not compensate for its failing neck and shape recovery.

## Drape proxies

Signed hem inclination uses actual hem and adjacent upper-ring points in body axes. Positive values indicate outward flare. Right sleeve actual angle change is RMS relative to paper; seam multiplier is the exact distance-constraint multiplier RMS and is a load proxy.

| Actual tick | Hem maximum angle / outward count, control | Candidate | Right sleeve change (°), control / candidate | Right seam multiplier RMS, control / candidate |
| --- | --- | --- | --- | --- |
| 840 grown settled | -4.5001° / 0 of 24 | -1.5235° / 0 | 13.5826 / 13.7325 | .00078905 / .00038728 |
| 1200 before lift | -4.2803° / 0 | -2.1689° / 0 | 12.8726 / 13.7078 | .00075457 / .00038758 |
| 1338 first six-tick slip | +8.1361° / 6 | +6.8433° / 6 | 10.8693 / 10.8133 | .00089317 / .00044592 |
| 1620 75° hold end | +7.6567° / 4 | +8.1165° / 4 | 17.5673 / 17.5573 | .00111455 / .00056453 |
| 2940 recovered end | -1.4154° / 0 | +5.1939° / 4 | 12.7625 / 12.9457 | .00051595 / .00025680 |

The intervention reduces seam multiplier by about half, but the raised sleeve bending proxy is almost the same. Outward hem flare persists and the candidate has additional flare at recovered size. No claim of improved visual realism.

## Disposition and next diagnostic

Keep the exact partial S992 as the current failed-gesture reference. Reject the seam-only compliance change. Do not enlarge or prepare a fixed player. The observed normal-contact projector lacks a tangential response; the next diagnostic should measure actual body-frame relative tangential slip and normal correction on the collar/shoulder/arm contact patches from the last clearly passing tick through the first breach, with contact identities and velocities preserved. This distinguishes lift-driven fabric transport from near-body sliding before deciding whether an isolated mechanically justified contact change is warranted. A contact change would need passive, bounded, unilateral contact with lift-off and no body attachments, same physical input path, and every original geometry/fit/recovery gate. No second physics change was tried.

Existing measured body sections (4096 radial polygon segments) remain:

| Station | Original circumference | Grown circumference |
| --- | ---: | ---: |
| Chest Y=.64 | 2.808076069584332 | 3.246832178378547 |
| Waist Y=.16 | 2.667005942174617 | 3.083720133785841 |
| Hip Y=-.51 | 2.2222574737273786 | 2.2222574737273786 |

The fixed pelvis currently determines hip girth. Future independent chest/waist/hip edits must solve body section targets with the actual union surfaces (including pelvis), then derive the grade from measured input, preserve the seam feather and shared time provider, and independently verify the contacts and full physical return. See the control protocol for the continuous input and measurement constraints.

Only public scoped GitHub synthetic source and numeric summaries were used. No Mac runtime, syntax check, build or browser, no uploaded artifacts, private assets, install, deployment, merge or extra quota. Visual acceptance, alternative views and actual-geometry overlay remain pending a passing candidate.
