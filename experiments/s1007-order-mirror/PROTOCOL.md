# S1007 traversal order and mirror check of the collar residual

Preregistered before hosted execution. One bounded diagnostic, not a candidate.
Reference: 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931 / https://github.com/Derek-X-Wang/nvwa/actions/runs/51990085324
at friction .30, disposition FIT FAIL / HOLD, retained. State hashes and offsets come from
2d5c19f686038124f1d8230f4ad84e4e3d2dca7d / https://github.com/Derek-X-Wang/nvwa/actions/runs/51993100805.

## Question

Ticks 1200 and 2040 have the identical body, pose and rest targets, but the collar ends about .054
to the body's left. Does that depend on the order in which the solver visits its constraints, and
does it follow the lifted arm when the whole problem is mirrored?

## Branches

All six start from the one exact tick-1200 state (friction .30, grown +15.624794269166285%), or its
mirror image, and run to tick 2040 through the frozen raise and lower phases.

| Branch | Start | Arm | Traversal |
| --- | --- | --- | --- |
| lift-natural | original | right lift | natural (exact control) |
| lift-reversed | original | right lift | reversed |
| hold-natural | original | none | natural |
| hold-reversed | original | none | reversed |
| mirror-lift-natural | mirrored | left lift | natural |
| mirror-lift-reversed | mirrored | left lift | reversed |

`hold-reversed` is included because the start state was settled under natural order. Changing order at
tick 1200 can move the cloth without any lift, so the reversed lift needs its own no-lift baseline.
There is no mirrored no-lift branch; that limit is stated below.

*Reversed* means the exact reverse sequence inside the stretch, bend and body-contact passes (face and
body-part loops both reversed). Stage order, eight iterations, self-collision, vertex order inside a
face, material, friction, body, pose timing, rest targets and every metric are unchanged.

*Mirrored* is a full reflection x -> -x: positions, previous positions, velocity (so every initial
asymmetry), torso yaw (+30 to -30 degrees), body parts, and the arm roles. Each vertex goes to its
material mirror partner. The mesh and its constraint lists stay as they are. This is not an arm swap.

## What the mirror can and cannot show

If the guards pass, the mirrored problem is an exact reflection, so physics alone predicts exact sign
inversion. Relative to the original, only traversal order, the self-contact sweep direction and
roundoff differ. Therefore a failed inversion points to numerical sensitivity, not to one-sided physics.
A successful inversion says the displacement follows the lifted side and the mirrored start state; it
does not rule out an order effect common to both.

## Guards

- Full-state SHA-256 equal to the recorded run at ticks 1, 300, 660, 840, 841, 1200, and in the control
  at 1335, 1440, 1620, 1645, 2040. Recorded offsets and frozen gate values also equal. Otherwise stop.
- The order-aware step is text-equal to the pinned step apart from its loop sources, and state-equal in
  natural order at five ticks. Its recorded visit sequence is checked for both traversals.
- Mirror partner map: involution; rest positions, edges, compliance, bends, faces, seams, neck, hem,
  cuffs, mass and current rest targets all correspond. Every body part mirrors at every tick.
- Equivariance: at five ticks, one complete step of the mirrored state under the correspondingly
  relabelled traversal equals the mirror of the original step within 1e-9.
- Every branch has the same body at 1200 and 2040 and passes through the frozen geometry audits.

## Measurements

Body-frame offset, 2040 minus 1200: mean of the ten fixed side-collar vertices, points 186, 188, 198,
the torso panel of the garment, and the torso collider itself (must be zero). In mirrored branches the
partner vertices are read, and values are given both raw and reflected back.

## Preregistered reading

Detectable difference D = .0054 (a tenth of the residual). At rest means the collar mean moved at most
.00054 over the last 60 ticks. Only the signed collar mean x decides; fixed points are reported.

- *Comparable*: all branches complete, geometry audits pass, at rest, and both no-lift branches moved at
  most D (collar mean and points 186, 188, 198). Otherwise the affected reading is **inconclusive**.
- Corrected offset C = lift minus no-lift under the same traversal. **Order material** if the reversed C
  has lost at least half of the natural C or reversed its sign. If not: *no detectable order effect* when
  they differ by at most D, else *detectable, below the material bar*.
- **Mirror material** if, for a traversal, the mirrored raw offset from its own tick-1200 baseline does
  not have the opposite sign and equal size within D of the original lift. Otherwise *approximately
  inverts*. The mirrored offset cannot be corrected by a mirrored no-lift run; the reading relies on the
  two original no-lift branches being stable.

No reading here is an absolute causal claim, and none is a FIT PASS. A green job means that the control
and guards held. The garment stays FIT FAIL / HOLD.

## Scope

One free standard hosted Linux job, synthetic data, numeric log lines only. No parameter values beyond
these, artifacts, assets, installs, cache, secrets, Mac runtime, merge or deployment. The `kb` skill is
absent on this machine; the wiki pages by known path had no other project with a matching solver check.
