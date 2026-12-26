# Offline synthetic mannequin preview

This isolated entry depends on the body gate at
`0ffde4dcbb47644bc97bd3e99d279a60c054ae08` / [52017906965](https://github.com/Derek-X-Wang/nvwa/actions/runs/52017906965).
The hosted numeric result admitted eight points, 5040 trajectory ticks and
110 of 125 lattice points under its containment rule. The 15 outside points
failed separation. Its minimum sampled upper-arm gap was 0.018205342241404354
and minimum thigh margin was 0.021703392405702404 model units. The preview uses
a narrower ±15% range.

The builder uses the tested factory and its source substitutions, the original
central-section measurement, clearance sampling and analytic-only body boundary.
Its browser bundle contains no cloth solver or garment data. The renderer uses
the existing sphere tessellation, materials, illumination, projection scale and
center. Front and 45° cameras remain fixed and are identical between the current
and neutral bodies. It retains the WebGL drawing buffer for pixel readback.

The direct entry accepts an exact numeric percentage triplet; invalid input
returns a reason without changing the displayed state. Interactive input snaps
to tenths, rounding inward to respect the ratio limit, preserving the other two
values. The neutral reset normalizes negative zero.

Details display live samples from the same geometry, including circumference,
upper-arm gap (64/128 grids), forearm/hand gap (64 grid), hip-band thigh margin
(nine heights, 360 angles), positive-waist joint opening and connector onset.
Connector overlap above the armhole and visible ellipsoid joins are intentional
properties of the pinned construction. The evidence is synthetic, sampled and
has no garment-fit or continuous collision claim.

## Hosted acceptance

The branch-specific workflow checks out only procedural experiment source, pins
all three input commits, builds a temporary standalone HTML, verifies the
actual generated entry's numeric geometry, then uses the existing Chromium
executable if present. It disables network access for the page and checks
real WebGL upload hashes and pixel readback, input rejection, controls,
two-sided limiting, and exact reset. It reports first-visible time from
navigation after two animation frames, together with non-background pixels.
No files from the run are published.

## Later private offline slot

After hosted success and explicit slot approval, prepare clean local
checkouts for the gate, measurement and joint-policy pins and this preview SHA.
Use the already available Node executable to run
`node bundle.js GATE_CHECKOUT GRADE_CHECKOUT POLICY_CHECKOUT NEW_OUTPUT.html`
from this folder, selecting a new owner-only output outside the checkout.
Open that standalone file in the existing browser once, offline, and check
first-visible time, front/45° comparison, real sliders, limiting and reset on
the 2021 Mac. No hosted runner timing establishes Mac timing.
