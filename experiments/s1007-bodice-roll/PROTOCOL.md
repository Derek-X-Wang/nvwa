# S1007 held-out bodice roll check (read-only)

Preregistered before hosted execution. One replay, one question, no second variant.

## Question

Can one shared frontal rigid motion of the bodice account for both the collar and the hem X shifts in the
recorded friction .30 path? This can reject the premise shared by several proposed pattern changes. It
cannot support a pattern change, and it says nothing about force, cause or mechanism.

## Pins

- Path: 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931, run 51990085324, FIT FAIL / HOLD. Friction .30, natural order.
- Capture: 2d5c19f686038124f1d8230f4ad84e4e3d2dca7d, run 51993100805. Its module runs unchanged except that its
  own state hashes and stored point copies are made readable.

Only the .30 half is replayed. Physics, schedule, observers and decisions are the original source text.

## Fidelity gate, before any reading

All 15 original output lines for this path, all 13 original observer lines, and the four hash chains over
3480 complete states must equal the recorded values. The original decision must again be FIT FAIL / HOLD.
Any difference stops the job with no verdict.

## Fixed sets, from connectivity alone

- Mask: bodice vertices on no open boundary (neckline, hem) and on no armhole seam. 210 bodice vertices
  minus 24 neckline, 24 hem and 40 armhole seam vertices leaves 122. No sleeve vertex. Equal weights.
  The row directly below the neckline stays in, which favors the roll explanation at the collar.
- Collar witnesses, the shoulder-side neckline points used before: 186, 187, 188, 208, 209 right;
  196, 197, 198, 199, 200 left.
- Hem center: mean of all 24 hem vertices, the original definition.

Neither the collar nor the hem enters the fit.

## Fit and prediction

Positions are in the body frame (body yaw removed). Three comparisons of the same vertices: 1620 against
1200, 2040 against 1200, 2940 against 300. For each, least squares gives one X/Y rotation and translation
from the mask. That motion predicts the signed X shift of every collar witness and hem vertex.
Error is predicted minus actual.

## Verdict

Six held-out means: collar and hem in three comparisons. If any absolute error is greater than .0054, the
shared rigid roll is **REJECTED** as a sufficient explanation. Otherwise the result is **CONSISTENT KINEMATICS
ONLY**, with zero fit credit. .0054 is the change threshold from earlier rounds, not a new acceptance gate.

Reported but not judged: each collar witness, fit angle, training residual, and a translation-only
comparator.

## Known beforehand

Earlier logs of this same path already showed the collar witness shifts for 2040 and 2940, and the mean
shift of all non-neckline bodice vertices. The mask, the limit and the comparisons were not chosen by trying
alternatives, and no fit has been computed. This is therefore a fixed test, not a blind one.

## Limits and scope

One path, one arm, one size, one mesh, frontal plane only. Rejection does not exclude some rotation, a bent
or depth motion, or a roll that explains part of the shift. One free standard hosted Linux job, log text only.
No Mac runtime, artifact, asset, cache, install, secret, merge or deployment. A green job means the replay
was exact and a verdict was printed; it does not mean the garment passes.
