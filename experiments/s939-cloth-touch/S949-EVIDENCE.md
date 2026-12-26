# S949 synthetic cloth follow-up

Prototype base: `b4ddbfe2d6c40bb71447e931cc7daafe63a4fddc`. The original
sample and its branch remain the baseline. This prototype has its own exact
push-only workflow on standard Ubuntu. All measurements below are assetless
CPU/geometry diagnostics, not screen captures or display frame measurements.

## Matched input

The deterministic witness uses the existing orthographic camera basis, 60
settling ticks, then a center grab displaced 1.35 units right and 1.35 units
down over 48 ticks, held until tick 120, followed by 120 released ticks.
The simulation step is 1/120 s. This is a reproducible approximation of the
reported pointer gesture; the original owner's exact pointer trace is not
available in the repository. The original 11 controls retain their assertions.

## 1. Finite cylinder geometry and opaque depth ordering

The baseline diagnostic commit changes only the diagnostic and scoped CI
trigger. Baseline source: `e87f7e40fd656c9d951056c526e392e6b2a1aad7`.
[Baseline hosted run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51939324189).

* At tick 120, zero vertices, 3 edges, and 6 triangles intersected the actual
  solid cylinder, with 0.006083 units deepest penetration. At tick 121,
  the same counts had 0.007640 units deepest penetration. The finite-cylinder
  test clips to both end planes and minimizes radial distance over the
  resulting continuous segment/triangle, including interior points.
* At the settled tick 60, zero vertices, edges or triangles crossed, but
  centroid depth sorting hid 2,163 of 18,602 overlapping surface samples.
  On the separated, opaque control, all triangles were strictly outside
  the analytic cylinder, yet the original painter hid 16,896 of 33,953
  overlap samples. The two mechanisms are therefore independently present:
  ordering alone can hide whole strips, and physical chord penetration can
  create local gaps at stretched faces. The control cannot identify the
  exact proportions of the originally reported screen gaps.

Candidate `a123a6fcdfa0429104ce48efd6ed1e714f50d249`.
[Stage 1 hosted run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51939566810)
passed 13/13 controls.

* Every one of 240 ticks measured zero intersecting vertices, edges and
  triangles. The solver projects the closest barycentric material point,
  including edge/interior extrema, with finite surface clearance.
* Opaque clipping uses the plane depth of each visible cylinder facet at
  the actual projected position, including thread segments. The same
  separated control measured 0 incorrect visibility samples of 33,953.
  The five sampled problem frames likewise measured zero clipping errors.
  No geometry was hidden by a depth bias.
* This is a mathematical draw audit. Canvas rasterization, actual frame
  cadence and the owner's observed screen remain pending.

## 2. Hanging release

The baseline had 29 strict transverse nonincident triangle-pair crossings at
tick 108, 22 at release and 28 at tick 121. By tick 128 sampled crossings were
zero. At tick 240 the freely moving lower-left corner was at
(-1.494, -0.184, 0.079), speed 1.637 units/s, and had traveled 1.836 units
from release. The test does not reproduce a stationary locked corner.
There is no surviving grab, release contact, or fixed corner mass at one
second. It does reproduce self-intersection and prolonged swing. Strict
transverse intersection excludes shared topology, coplanar overlaps and
mere touching.

The first vertex/face attempt, `1d9346ec82515775247b32e69e9985766370a7b1`,
failed the new crossing criterion, with 48 crossings at tick 108 and 15 at
tick 240. The original 11 and cylinder controls passed.
[Failed hosted run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51939746569).
The attempt is retained in branch history for review; the next commit
replaces the contact method.

The second contact method uses separating axes between nearby nonincident
triangles, including edge/edge axes. Candidate
`80e64ba82f68765852471caeadfe33592d75b5aa`.
[Stage 2 hosted run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51940247068)
passed 13/13. Peak sampled crossings fell from 29 to 10; sampled counts at
ticks 120, 121, 128, 150, 180, 210 and 240 were all zero. At one second the
corner traveled 2.299 units, speed 1.140 units/s, and was 1.221 units from
the matched idle corner. Its inverse mass was 1, with no grips or release
contacts. Visual settling remains PARTIAL; the trace does not show a pinned
tail, and it has not settled to the idle shape in one second. The large
manual-gesture whole-step peak was 0.328 units; the original small-replay
continuity thresholds passed unchanged. Owner recheck is required.

The stage-2 triangle solver took 1,841 ms for 240 hanging steps on this
hosted run, compared with 102 ms on the original hosted run (different runner
conditions). This is a CPU cost warning, not a browser cadence measurement.

## 3. Qualitative Cotton preset

Candidate `3f10d55f35a6de47d0d2a5b6a2956431e7b22fcc`.
[Stage 3 hosted run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51940499213)
passed 14/14 controls. Both modes receive the identical speed-limited target.
Cotton uses a stiffer distance constraint and a compliant grab; it can lag
rather than extending arbitrarily to meet an unreachable target. Each
material retains its own slider setting. Peak ratios: Stretch Fabric 3.854×,
Cotton 1.178× at 45%. At hold, Cotton had 55 compressed edges (<0.98×),
nonzero mean tensile strain 0.00845, and 0.265 units out-of-plane extent.
Grip error was 1.773 units, an important consequence of the extreme command
against the held square. The firm/soft cotton held mean tensile strains
were 0.00851/0.00900 under that same command. These are qualitative solver
properties, not calibrated cotton data. All faces were intact in both
disarmed modes; original topology-cut and release checks passed.

## 4. Density

The prototype increases the square from 15×15 (225 vertices, 392 faces,
616 edges) to 21×21 (441 vertices, 800 faces, 1,240 edges), 2.04× the
face count. Both resolutions use the same implementation and scripted
input in the same hosted process, measured in pairs of consecutive 120 Hz
steps. No render, scheduler or input-display time is included.

The initial mesh-factory candidate failed to load due to strict-mode JS
parameter syntax ([run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51940794364)).
The corrected factory ran 14/15 controls ([run](https://github.com/Derek-X-Wang/nvwa/actions/runs/51941027965)).
Its sole failed original control used a hard-coded center index which
became off-center; the next candidate restores the original center location
without changing any assertion. Dense sampled hanging crossings were zero,
and all 240 ticks of each cylinder resolution/material had zero continuous
mesh crossings. Dense Cotton peak ratio was 1.208× vs Stretch 4.538×.
The largest-manual-pull tail was still moving at one second, 0.465 units
from idle, a closer position than the coarse stage-2 candidate. Hosted
CPU-only pair p95 was 12.79 ms for dense hanging Stretch and 13.97 ms
for dense hanging Cotton. Cotton had 3 of 120 pairs exceeding 16.67 ms
before any drawing. Actual skipped steps and 60 Hz frame pacing are
unverified and must be checked with the exact local candidate.
