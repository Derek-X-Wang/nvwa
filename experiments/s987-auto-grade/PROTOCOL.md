# S987 stage 2 — measurement-driven automatic grading

## Pinned references and read-only KB lookup

Stage 1 rib neckline remains an improved **FIT FAIL** at source afa7b7112895dea07542b3bbdde8e406e1b3510e, [run 51966980758](https://github.com/Derek-X-Wang/nvwa/actions/runs/51966980758). The entire Stage 1 source and its historical workflow are frozen. Its private presentation file SHA-256 is d88b8ca62f5c9290095fcf243d082801f7d38045d15a72e18ee3886968d8c05f and its embedded payload SHA-256 is 1f85de88dbbf3ae2eb69d16c031e422179c413462cb1ca8008dee016dbfe16ee. Preserve the file unchanged and reuse the actual rib track during the later private presentation. S985 source 412148ca890c6e2ada8bcaed09834f4ffababe62 / [run 51963448910](https://github.com/Derek-X-Wang/nvwa/actions/runs/51963448910) remains the original FIT FAIL.

Before work, queried the known local KB snapshot and the documented query-mode skill in the Home Repo os/docs/superpowers/plans/2026-07-15-kb-skill.md. The installed skill and registry were already known unavailable. The index, Nvwa, Luban, Prototype Before Deciding and Relais Cloud pages yielded no cross-project automatic cloth sizing solution. Follow the matched head-to-head comparison and predeclared evidence/coverage model from Seshloom and Relais Cloud. No registry, project scan, KB update, or additional project search.

## One synthetic body with measured size change

The reference is the exact prior Stage 1 rib-neck candidate and its Stage 1 body. The automatic grade uses one enlarged, neutral matte synthetic mannequin with the same smooth-shaded analytic ellipsoid primitives. The torso and upper chest retain their vertical radii and centers; their X and Z radii are multiplied by 1.30. Thus torso (.54,.76,.29) becomes (.702,.76,.377), upper chest (.60,.39,.285) becomes (.78,.39,.3705). All neck, head, pelvis, shoulder, arm, leg parts, skeletal centers/axes and motion stay identical. The analytic union has visible joins at parts; it is not a continuous realistic human scan. It is the actual collider geometry and the same renderer uses it directly. No Tripo, external bodies, texture, mesh assets, or new rendering target.

Reproducible horizontal body-frame planes at rest yaw 0°:

| Plane | Y | Anatomical construction datum |
| --- | --- | --- |
| Hip | -.51 | Pelvis center |
| Waist | .16 | Torso center |
| Chest | .64 | Existing uncut garment chest-ring height |

The intersection of each centered torso, upper chest and pelvis ellipsoid with a plane is a centered XZ ellipse, excluding arms and legs. For the outer union, at each angle take the maximum radial distance of the intersecting ellipses. Circumference is the closed 4096-point polygon perimeter of that actual radial outline. Verify agreement with 8192 points to <1e-5 model units. Report width, depth, circumference, participating parts, ratios, and hip separately. Chest and waist circumference ratios must be within [1.295,1.305]; hip is measured independently, and is expected to remain unchanged because the virtual hip section is dominated by the unchanged pelvis. These are fixed-height model sections, not a human measuring-tape procedure, centimeters, or inference of body mass.

## Deterministic grading

For hip, waist and chest the grade station factor is measured new-body circumference divided by measured Stage 1 body circumference. At the original rib opening Y=1.005 the scale is exactly 1. For a point between stations, interpolate factors with smoothstep, s(y)=a+(b−a)(3t²−2t³), with t the fractional position in Y. Below the hip use its ratio; at and above the collar use 1. Scale X and Z of every bodice rest vertex by s(y), keeping Y and its material identity. The station heights are structural measurements, with no independent fit parameters. No grade value is picked manually. Controls perturb each measured ratio independently to verify its influence.

Measure the reference and new virtual 24-sided garment pattern at all three planes by linear interpolation of the uncut station radii after applying the grade. These are virtual rest-pattern girths because the actual armhole holes and eased seam curve interrupt some horizontal sections. Also report true sewn armhole boundary lengths, cuff perimeter, collar width/depth, collar geometric and constraint perimeter, and realized station factors. These distinguish the intended sizing geometry from cloth as draped.

The exact corrected Stage 1 topology, armhole and cuff IDs, sewing paths, neck, hem and sleeve correspondence are retained. The cuff's axial plane, opening shape, and orientation remain fixed relative to the corresponding arm axis. To carry forward the corrected cuff placement for a larger grade, derive the outward cross-axis displacement from the larger of:

- projection of the actual lower armhole midpoint's grade displacement on the existing sleeve cross-axis;
- change in the maximum outward cross-axis coordinate of the actual bodice at the original cuff axial plane, computed by triangle/plane intersections.

This deterministic construction preserves at least the old bodice-to-cuff plane margin even when waist and chest grades differ. It uses the measured pattern shape, no adjustable clearance or fit trial. Translate the old cuff ring rigidly along that axis, with zero axial shift; reconstruct the middle sleeve ring by the original .52 seam-to-cuff mapping. It does not change sleeve topology or approximate the cuff as part of the torso shell.

Carry the exact Stage 1 rib rule and materials: fixed opening radii .225/.205, 24 rim target edges at 98% of geometric rim length, compliance .055 versus base .075, bend 12, unit inverse masses, gravity 6, damping .965, skin .009, eight sweeps and same contact solver. Rebuild rest constraints from the graded pattern. The automatic doll inherits the exact Stage 1 rib integrator and projection method. No manual grade choice, cloth pins, seam rewiring, support threshold changes or after-the-result tuning.

The matched comparison varies the mannequin size and its deterministic corresponding grade together; it is an original-size reference vs a larger automatic-size application. It does not isolate grade's causal effect on the enlarged body alone. Exactly two conditions, no unchanged undersized trial against the larger body, no further size or fit sweep. The reference must reproduce the prior Stage 1 outcome (static/turn PASS, lift/lower FIT FAIL, right-neck peak .1614571, recovery RMS .05128/.0474456, first failed tick 804).

## Unchanged show gates and phase coverage

Reuse the actual Stage 1 metrics.js and compare the complete shared sampling, crossing, shoulder, quiet, and recovery judgment source block byte-for-byte against pinned Stage 1. Return motion, camera, light, skin color, and garment color identical; run the actual renderer call path with no raster on the hosted runner and verify collider states at every sampled tick. Phase clocks: release 0–300, turn 300–660, 32°→75° lift/hold 660–1080, 75°→32° lower/rest 1080–1500, 120 ticks/s, sample every six ticks. Both conditions have the same pose and set of arm/shoulder landmark references.

- **.12 right-neck travel remains advisory for the separate show only**, .08 old tilt also logged as a historical metric. Stage 1 historical result does not change.
- Zero sampled body V/E/F crossings and nonincident self intersections, wall N/A; same intrinsic rank-loss area floor 1e-4 for every tick and sampled playback path and zero positive-area incident foldover; <=35% every-tick stretch.
- Quiet holds use the unchanged .16 mean speed, .5 peak speed, .05 COM drift, .05 vertex RMS drift and positive support thresholds.
- Both sides' fixed lateral five neckline vertices must stay within signed X [.140,.505], Y [.783,1.060], Z [-.205,.205] body-frame envelope and nearest support gap <=.09. Report signed margin, worst vertex and closest envelope and body points.
- Compare quiet end with own settled tick 300 in yaw-removed frame, and log pre-lift tick 660. Same limits COM/hem/each neck center .05, both cuffs .08, position RMS/max .05/.12 and shape RMS/max .04/.10.
- For a finite simulation continue collecting full-phase evidence even if a fit check fails. A release with actual crossing, rank loss, or local overlap cannot be safely admitted to dynamics; retain the real tick-zero sample, body/face/edge and self evidence, and exact blocker, mark quiet and recovery unreached. If nonfinite state occurs later, retain all valid prior samples and the failure tick. Record actual FIT FAIL without fabricating later frames or modifying the grade.
- The standard free Ubuntu job on brain/nvwa-s987-auto-grade runs one measured pair with no output file uploads. Validate clean source, frozen Stage 1 and earlier paths, body inputs and grade isolation. The exact run's logs are numeric summary evidence, not visual evidence. The new show result determines workflow disposition; Stage 1 FIT FAIL is retained.

## Private presentation readiness and limits

Target private delivery 09:45–11:00 PT, only after brain explicitly assigns the presentation slot and existing owner/browser work and wall are clear. Until then, source preparation and standard hosted numeric checks only. No local run, build, bake, render or browser. No install, upload, cache, credentials, new cloud resources, deployment, release, PR merge or other branch.

In the assigned slot, make one owner-only directory outside the source worktree and generate a new HTML, reading but preserving the exact previous Stage 1 private file:

```sh
python3 -B experiments/s987-auto-grade/quick_bundle.py /private/local/directory/automatic-grade.html "$(git rev-parse HEAD)" /private/local/directory/stage1/neckline.html
```

Reuse the actual existing Stage 1 rib coordinates by verifying the pinned file and payload checksums. Precompute the new size's actual display samples once, verify binary64 sample and interpolation round-trip, record payload hash and verify source fingerprint. The one-open offline HTML contains the unchanged analytic body and renderer, no cloth solver or network. Side-by-side same camera and scale, pictures and shared scrub bar by default, numeric Details closed, prominent Stage 1 FIT FAIL and actual new disposition. If there is a blocker the candidate holds its last valid sample with the blocker reported. Measure navigation-relative first painted frame and enabled Play in existing Chrome, target <3 s, with the actual picture, seeking and playback. Leave the earlier private reference unchanged. No uploaded artifacts or screenshots.
