# S1027 public V15 fixed-pose geometry gate

This is the prerequisite for one physical drape trial. The Mac does source and
Git-object inspection only. No assets are authored or exported. The hosted
job on the task branch emits numerical text, with no install, cache or upload.
The KB command and known local skill/wiki paths are absent. Reuse Nvwa's
public V15 source, existing accessory fit and triangle audit.

- Source: public `07becc97722c0d8b2e0d304cf88f8c10e7ebde93`, V15 tree
  `f38a27dc4dba0b92fddc025ade94f6f561f47362`, manifest
  `ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401`.
  All 60 manifest payloads match their CC0-1.0 records and the tracked bytes.
  The license directory retains the full CC0 text and MPFB graphical asset notice.
- V15 is the experimental belly-shape profile. The model rest pose is held
  throughout. The body surface is the OBJ `body` group in ascending original
  vertex order, with original polygon winding and fan triangulation. The
  19,158-point cage supplies 13,380 body points, 13,378 quads and 26,756 triangles.
  Every polygon edge has two incident faces with opposite winding.
- Use the existing V15 runtime test's three positive weights, waist 0.3,
  bust 0.2, hip depth 0.2, with all other parameters at their zero default.
  These weights are dimensionless. Read the source sparse deltas with the
  original loader's 0.1 factor exactly once. Report actual section perimeters
  in centimetres at fixed target-defined default heights, including percentage
  changes. The first diagnostic cap is 10% at each of the three stations.
- The public sportsuit has 1,797 source points and 3,436 triangles. Fit once to
  the default full cage using experiment 63's signed normalized helper mapping
  and existing scaled offsets in model metres. The whole body remains in the
  geometry check even where the visual garment mask hides it.
- The pinned experiment 97 mesh contact path appends zero-inverse-mass
  moving body surface triangles to the same cloth solver. The current gate
  uses the existing experiment 55 triangle audit, not a substitute collider.
  Report the first observed nonincident transverse or coplanar body/garment
  or self intersection, in that order of geometry prerequisites. A geometry
  failure stops before dynamic trial setup. Passing this first gate would
  still require a verified cloth material/rest initialization, contact and
  post-growth quiet checks before any visual slot.

Prior long swatch `3135512129589155e1fc211eb7ecec4f1529292c` / run
`52013472904` passed on its own synthetic body. The historical growth and
gesture check remains FIT FAIL for full motion. A first V15 check carries no
garment fit, styling, shoulder, full-motion or same-shirt acceptance claim.

## First geometry receipt (retained)

Source `c5b34abee73f15d262b835686c26ee80575093ab`, hosted run
[52023376357](https://github.com/Derek-X-Wang/nvwa/actions/runs/52023376357).
Default/full body nonincident crossing scans reported no first crossing;
2,048 body points changed (14.592 mm maximum). Fixed section circumference:

| Station | Default cm | Fuller cm | Change |
| --- | ---: | ---: | ---: |
| Waist | 69.7734 | 74.2907 | +6.4743% |
| Bust | 82.3828 | 85.8779 | +4.2425% |
| Hip | 95.7279 | 98.2006 | +2.5830% |

**FAIL**: default fitted sportsuit triangle 2924 (source points 1023,
1274, 1632) crosses body triangle 22152 (ordered body points 4775, 4804,
4803), before cloth simulation. Both source trees remained clean. That
garment is excluded from the solver below.

## Single long swatch fallback, frozen before execution

Reuse the exact 21-by-33-point cotton rectangle from the S1008 pin, including
2.4 width, 3.84 length, .12 rest spacing, alternating diagonal faces, solver
materials, gravity, mass, bend/edge constraints and fixed top row. Use the
V15 full body (unmasked, all 26,756 triangles) in the same model rest pose and
three measured target weights. Convert model metres to four solver units per
metre with a single common positive scale. +Y is up and source +Z is forward.
The swatch is centered on X=0, top at the fixed bust section height plus .12 m,
tilted 30 degrees outward from vertical as in S1008. Choose the one support
depth from the actual default triangles overlapping the projected rectangle:
max vertex depth relative to the inclined plane plus .05 solver units. This
is a conservative initial separation calculation on the exact mesh, with a
separate existing triangle-pair clearance check and inside test. The support
remains fixed in both arms. No wall, side or hem support; no fitted outfit.

Use the pinned S1008 zero-inverse-mass triangle injection, with the original
S949 triangle contact projection. In memory only, its existing AABB sweep
discards fixed boxes outside the union bounding box of movable triangles and
fixed/fixed pairs, whose correction is always zero. The remaining narrowphase
and pair order are unchanged. A four-step made-up fixed-triangle control
requires bit-identical original and accelerated positions, velocities, and
contact counts before the actual experiment. A passive readout counts
successful body-triangle projections and retains a witness. Each step checks
the exact supplied body coordinates and fixed top row; source/original rest
hashes are recorded. No live rest adjustment is used.

At 120 Hz, settle for 720 steps on the default mesh. Require actual contact,
quiet over the final half second, and no observed intersections or excessive
stretch. Fork that same complete cloth state into two continuations: one
quintic default-to-fuller ramp over exactly 360 steps (3 s), one fixed default
mesh. Both then hold for 240 steps. The same-topology one-way collider receives
the actual interpolated V15 vertices on each step. Sample at step 12 and each
phase boundary using the pinned triangle audit on body/cloth and nonincident
cloth/cloth pairs. Check closed-body inside status at phase boundaries. Track
stretch every step (limit 1.35), contact counts, sampled first crossing and
hold drift/mean speed, plus physical moving-vs-static free-point displacement
(max .012, RMS .002 and outward .009 minimum in solver units), using the
historical quiet thresholds (.01 max, .05 center and .16 mean speed). The first
failure ends the only candidate, without a retry or alternative placement.
Numbers are early diagnostic evidence, not appearance or fit acceptance.

## Long swatch receipt (stopped at default settle)

Exact source `80a703429aa23eb59a5861f84561416e26bf7f3a`, hosted run
[52024225501](https://github.com/Derek-X-Wang/nvwa/actions/runs/52024225501).
The run is red at the preregistered `default_settle` gate. All five checkouts
were clean at the end. The four-step broadphase control was bit-identical to
the original solver and recorded 63 successful fixed-triangle contacts.

The actual one-candidate V15 placement has a 0.60 m width, 0.96 m length,
30-degree tilt, and support at model Y=0.534855 m, Z=0.104797 m. The initial
clearance measurement reached its capped 6.25 mm and all 693 cloth points
were outside the closed body. Initial body/self crossings were zero and
maximum edge ratio was 1.000000000000003. The first actual body-triangle
projection was tick 54 (0.45 s), cloth points [92,112,113] against ordered
body points [1795,1796,1812]. Top and body coordinates passed the one-way
checks on every executed tick. Rest size was fixed.

At tick 720 (six seconds) there were 43,270 successful body projections,
including 4,564 in the last 60 steps; 21 cloth faces were within the contact
band. The minimum measured gap at this endpoint was 2.25 mm. All 60 sampled
settling states reported zero body and nonincident cloth self crossings, and
the final closed-body inside count was zero. Maximum stretch was 1.035153.
The settling loop took 31.7 s on the standard hosted CPU.

| Last half-second quiet metric | Measured solver units | Gate |
| --- | ---: | ---: |
| Maximum point drift | 0.025486 (6.37 mm) | 0.01 (2.50 mm) |
| Center drift | 0.005713 (1.43 mm) | 0.05 |
| Maximum sampled mean speed | 0.013513 | 0.16 |

The maximum drift gate failed, so the matched moving/static fork, three-second
growth, post-growth hold and response were unreached (zero executed steps).
The default mesh contact result is concrete; the growing-mesh drape result is
missing. No additional candidate or visual trial was run. The earlier sportsuit
intersection and shoulder/full-motion failure remain their original findings.

## Passive late-window trace and one conditional continuation

The old text log shows whole-cloth mean velocity halving approximately every
second, but only records a local displacement maximum for the last half-second.
The narrowly authorized follow-up executes the exact six-second runner once,
with read-only displacement measurements for [4.0,4.5], [4.5,5.0], [5.0,5.5]
and [5.5,6.0] s. Each maximum is the largest distance of any material point
from its own position at the window start, across all 60 steps. Keep the
point ID and tick of the maximum and the center/mean-speed window maxima.
Only one in-memory reference array per window is needed. No trajectory is
saved or uploaded.

The original swatch runner, geometry reader, public V15 tree and all pinned
physics/mesh/audit dependencies retain their exact identities. The source
seams only add observations and a conditional continuation at the old quiet
barrier. Before interpreting decay, require exact reproduction of the initial
placement/clearance, first contact, all six printed one-second samples,
60 successful geometry audits, 43,270 body contact projections, final
stretch 1.0351528279263398, final-half-second maximum .02548560707859355,
center and speed, and final position state SHA-256
`6b3d70632cd38f35f45b5815d749cd718ab91585a237cb1af74eb3315c812a66`.
Their original disposition remains failed default settle. A source or value
mismatch stops before any continuation.

Require all four late-window maxima to be strictly decreasing, with the
six-second maximum at least 20% below the first. Only on that result keep
advancing the same live cloth on the unchanged default body, at most to step
1440 (12 s total). Each complete half-second uses the original quiet thresholds
and actual contact/geometry checks; require two consecutive quiet windows with
maximum drift <= .01 solver units (2.50 mm). Any loss of contact, sampled
crossing, stretch failure, or deadline ends the candidate. The earlier red
receipt is retained even if the conditional protocol proceeds.

Only after two consecutive quiet windows, fork the complete, actual live
state and verify both state copies against it. The original 360-step growth,
matched unchanged-body branch, 240-step hold and existing diagnostics are
executed without changing their code, inputs, thresholds or rest size. There
is one standard hosted numerical job, one candidate, and no retry or visual
trial. This follows the public V15 swatch evidence only.

## Conditional continuation receipt (early diagnostic pass)

Exact source `8e0db95904526f6ae5c4dc735523d3047dbd7b22`, hosted run
[52025039102](https://github.com/Derek-X-Wang/nvwa/actions/runs/52025039102),
success on the standard Ubuntu runner. All five checkouts remained clean.
The old six-second state SHA-256 and every preregistered numerical receipt
matched exactly. Its original quiet failure is still recorded above.

| Half-second ending at | Max displacement (mm) | Max cloth point |
| --- | ---: | ---: |
| 4.5 s | 18.5344 | 673 |
| 5.0 s | 13.1187 | 692 |
| 5.5 s | 9.4696 | 672 |
| 6.0 s | 6.3714 | 692 |
| 6.5 s | 4.4146 | 672 |
| 7.0 s | 3.0570 | 672 |
| 7.5 s | 2.1283 | 692 |
| 8.0 s | 1.5049 | 692 |

The first four maxima were strictly decreasing, with a 65.6239% reduction
from the first to last. The same live state therefore advanced, and passed
two consecutive quiet windows at step 960 (8 s). The exact complete fork was
verified, including position, velocity and previous-position SHA-256 values
reported in `LIVE_FORK`. No reset or earlier growth occurred. The original
360-step moving and static continuations each completed their additional
240-step hold.

| Quantity | Moving V15 | Static V15 |
| --- | ---: | ---: |
| Steps from fork | 600 | 600 |
| Sampled collision audits from fork | 50 | 50 |
| Successful body contact projections | 46,675 | 47,775 |
| Maximum edge/rest ratio | 1.036056 | 1.035610 |
| Final half-second maximum drift (mm) | 0.6609 | 0.1129 |

The 80 settling audits and 100 fork audits all completed with zero sampled
body/cloth and nonincident cloth self crossings. Closed-body inside counts
were zero at every checked boundary. The moving branch had 28,513 actual
body triangle contact projections during growth. All top support and body
coordinate checks passed, and original rest and endpoint body hashes were
unchanged. Rest size stayed fixed.

At growth end, same-material-point moving versus static response was max
8.6210 mm, RMS 3.5596 mm and maximum forward displacement 8.5246 mm. After
the two-second hold it was max 8.7704 mm, RMS 4.4417 mm and maximum forward
displacement 8.6828 mm. Both hold quiet results met the unchanged thresholds.
These measurements establish a physical response of one procedural rectangular
swatch to the modest fixed-pose V15 mesh growth. They carry no garment fit or
visual assessment. The prior outfit red result and full-motion/shoulder red
results remain unchanged. Native Mac and visual playback were not run.

## Offline diagnostic player gate (frozen before hosted execution)

The accepted numeric run kept no frame payload. Replay its exact source in
memory from the same pins and require all 46 retained numerical receipts
(excluding only the job's source head and elapsed settle time) to equal the
accepted run, including its matched six-second failure, late windows,
eight-second quiet fork, growth/hold decisions and endpoint hashes. No
changes to `settle-trace.cjs`, `swatch.cjs`, geometry loader, materials or
solver. The only additional seams capture actual common-fork and sampled
moving/static states at 0, 12, …, 600 continuation steps (51 frames, 10 Hz).
The static body is verified unchanged in every captured frame and stored once.
Report new aggregate double-precision capture and float32 display hashes;
the original hosted receipt authenticated the quiet state, endpoints and
numerical outcomes, but did not retain hashes of every individual frame.

Round each captured coordinate once to Float32 for WebGL. Audit the exact
display values for body and nonincident cloth self crossings, clearance,
stretch and fixed support, plus closed-body inside checks at common start,
growth end and hold end. No time interpolation or geometric smoothing. Use
the actual full body and rectangle indices and verify their display-buffer
readback and every displayed frame's position-buffer readback. The page uses
flat triangle shading, a common orthographic camera with fixed bounds and
scale, simultaneous moving/still panes, and a side silhouette overlay at the
same scale. The overlay separately shows the body and swatch silhouettes
without occlusion, and does not enlarge differences. Time selects whole
computed frames; slow playback may skip frames. The Details retain both
previous failures and the swatch-only scope. No force or fit inference.

The standard preinstalled hosted Chrome opens a file assembled in RAM with
the network disabled, using the earlier S1008 approach. Verify payload
hashes, initial pane equality, actual final body/cloth pixels, independent
side-mask differences, physical framing and real-time playback. Retain only
numerical text. No frame/pixel assets, artifacts, caches, external requests
or package installs. Delete the RAM page/profile after checking. A later Mac
viewing slot would need the same exact source and pins, freshly regenerated
in memory with the same receipt and display guards. Hosted numerical and
pixel evidence cannot establish cross-host identity or personal visual
acceptance before that slot is authorized.

## Offline diagnostic receipt (hosted visual check passed)

Exact visual source `73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3`, hosted run
[52026530775](https://github.com/Derek-X-Wang/nvwa/actions/runs/52026530775),
success. All 46 physics receipts from `8e0db95904526f6ae5c4dc735523d3047dbd7b22`
matched, including the old six-second failure, quiet fork, 180 physical
audits, moving/static growth and hold. The new replay capture has aggregate
Float64 hash `6c0b3f48b139693d4216d57951bcd2296ed42f378f1fc6e947806e6738da6697`
and Float32 displayed-payload hash
`6e72250ba3ce85097fd510b70534c62b17ba7b227018984642252a9ec6bf7aa3`.
These are new replay hashes, not per-frame hashes retained by the earlier job.
Maximum coordinate rounding was 0.000030 mm. All 102 displayed cloth/body pairs
were audited: zero crossings or self crossings, zero inside points in six
boundary pairs, minimum gap 2.249988 mm and fixed support displacement zero.

Offline Chrome 158.0.8127.88 drew all 51 frames and verified 204 actual
position-buffer readbacks as well as the actual body and cloth index buffers.
The full initial paired images had zero differing pixels in both camera
views. The final 45° view contained 53,876 and 54,329 visible cloth pixels;
the side view contained 9,299 and 8,630. The side outlines identify body and
cloth change independently: 1,418 differing body-mask pixels and 791 differing
cloth-mask pixels (each mask is 600 × 660). At the common orthographic scale
of 379.377 canvas pixels/metre, the 8.7704 mm maximum cloth response is at most
3.33 canvas pixels. The natural-scale change is subtle; the outline comparison
helps locate it and no displacement is enlarged. Playback drew 50 successive
frames in 5.0154 s. Zero external requests or page errors were reported.
No screenshots, geometry, trajectory or browser profile were retained or
uploaded. This is real hosted pixel evidence, separate from a human view.

Later approved private Mac slot: reuse the exact visual source and physics
pins, check all accepted receipts in a fresh local replay, feed the RAM-only
page to the installed local Chrome using the same runtime browser interface
(the hosted launcher is Linux-specific), and watch the five-second playback
once plus the same-scale side overlay. Stop on cross-host numerical mismatch;
the prior job did not retain per-frame hashes that could prove cross-host
identity. No local run has occurred. The sportsuit and shoulder/full-motion
failures remain and this still has no garment-fit or visual-owner acceptance.

## Separate strict native entry (source-only on the owner's Mac)

The granted private presentation preflight was blocked by concurrent CPU work;
the previously reported Mac `NOT-RUN` remains. The original Linux visual
workflow, `73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3` source, all 46 accepted
receipt lines, numeric and display functions, physics pins, thresholds and
browser acceptance checks are immutable inputs to `native-entry.cjs`.

The new entry has explicit `--linux-hosted`, `--mac-hosted`, and
`--mac-private` modes. It verifies real clean checkout roots and exact Git
heads, and binds the physical replay's reported identity to the actual
frozen visual source rather than the wrapper job's commit. The private mode
requires native Darwin arm64, a separately granted slot and the reviewed
native-entry SHA; it refuses CI environment identity. The source and existing
long/proof/cloth/audit pins stay untouched. Only the host assertions, browser
path/temporary files and cleanup/timing instrumentation are adapted at exact
one-occurrence source seams. Native Chrome follows the prior S1008 Metal and
mock-keychain approach, with no replacement numerical reference or warm-up.

The original final 46-line comparison remains. The extra read-only observer
compares each accepted receipt in order to stop immediately at the earliest
native difference, and the four new exact identity gates pin the hosted
Float64 capture, Float32 displayed coordinates, body indices and cloth indices
from run 52026530775. All original display audits and browser checks must
also pass. There is no tolerance or fallback to a native reference. A
private output file is opened exclusively with no-follow and 0600 mode only
after all checks, in a real owner-only 0700 directory outside every checkout
with no symlink, alias, overwrite or pre-existing output. Its bytes are read
back and hashed. The input and entry checkouts are checked again after replay.
Native Chrome uses a task-owned temporary profile and offline CDP session;
process-group identities are checked before cleanup and cold Chrome startup
and navigation-to-ready times are measured separately. Hosted modes delete
their ephemeral pages and retain numerical text only.

One separate branch-only workflow runs the guard refusal cases and exact
hosted Linux entry on the standard Ubuntu runner, and one native arm64
rehearsal on the standard `macos-15` runner if the repository remains public.
There is no install, cache, artifact, upload, credentials or release action.
Any numerical discrepancy on native ends that lane with no baseline or retry.
No owner's Mac execution, page output or further viewing slot is granted by
this source candidate. A later private build requires clean exact inputs,
an explicit new idle/conflict-free slot and the reviewed entry SHA. The
historical garment, quiet and presentation-preflight failures remain.

## Strict native entry receipt (hosted only)

Entry source `fc2ccb0e40a506eb33dc9574d2703660e6430366`, hosted workflow
[52028925536](https://github.com/Derek-X-Wang/nvwa/actions/runs/52028925536),
both jobs successful. The original visual source remained
`73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3` and its Linux workflow was not
changed. Linux passed 14 expected guard refusals including wrong hash, wrong
platform/mode/slot, aliased or overlapping checkout, insecure output and
existing output; the small exclusive 0600 test passed. The deliberately
wrong synthetic hash refusal is the only `FIRST_DIVERGENCE` log in the run.

| Standard hosted lane | Linux x64 | macOS-15 arm64 |
| --- | --- | --- |
| Job id | 160870395910 | 160870396182 |
| Node / V8 | 22.23.5 / 12.4.254.21-node.57 | 22.24.0 / 12.4.254.21-node.57 |
| Entry wall time | 185.00 s | 210.18 s |
| Exact accepted receipts | 46 | 46 |
| Exact pinned hashes | 4/4 | 4/4 |
| Display pairs, crossings / self / inside | 102, 0 / 0 / 0 | 102, 0 / 0 / 0 |
| Actual position buffers | 204 | 204 |
| Five-second playback | 5.0143 s | 5.1441 s |
| External requests / page errors | 0 / 0 | 0 / 0 |
| Private file | none | none |

Both lanes matched the four hashes from run 52026530775 exactly, including
the new Float64 replay capture, displayed Float32 payload, body index and
cloth index hashes. All old physical and display decisions passed unchanged.
The native browser reported cold process startup 4.9384 s and navigation to
ready 2.1660 s, separately. It passed original pixel checks (initial paired
45°/side differences 13/44 pixels, within the existing 396-pixel gate;
initial body/cloth outline masks equal). Held side body/cloth-mask changes
were 1,417/775 pixels compared with Linux 1,418/791 pixels. Both shared the
same 379.377 px/metre scale and subtle maximum physical response of 8.77 mm.
The native Chrome group cleanup passed. Actual pixels differ slightly by
renderer despite exact mesh inputs. No team member judged a visible page.

No alternate native baseline, relaxed threshold, repeat native run,
artifact, exported page or local build was created. The separately approved
future private slot must use a clean checkout of the exact reviewed entry
and the five canonical source/pin roots, an existing real 0700 owner-only
output directory outside all checkouts, and an explicit `--mac-private` mode
with `NVWA_V15_PRESENTATION_SLOT=granted` and
`NVWA_V15_ENTRY_SHA=fc2ccb0e40a506eb33dc9574d2703660e6430366` supplied only
after a fresh idle/no-conflict authorization. The entry must reproduce all
46 receipts and all four hashes and pass its original display and isolated
Chrome checks before the exclusive 0600 page is published. The actual owner's
Mac remains NOT-RUN; hosted arm64 success does not guarantee its OS/Node/V8 or
raster results. This is a swatch diagnostic with no garment or fit claim.
