# S1007 second lift on the other side

Preregistered before hosted execution. One bounded direction diagnostic, not a treatment or candidate.
Pins: 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931 (friction .30, FIT FAIL / HOLD, retained) and
a23260e226a12a28724429a45fa2e1709a3a2fc6 / https://github.com/Derek-X-Wang/nvwa/actions/runs/51996342049.

## Question

After the right-arm lift the collar rests .0544 toward the body's left, although the body, pose and rest
targets are the same as before the lift. Does a left-arm lift, started from that exact displaced state,
bring the collar to about +.05 on the other side, while the same state without a second lift stays put?

## Branches

The exact natural-order right lift is rebuilt first (ticks 1200 to 2040). Both branches are complete
copies of its tick-2040 state, not mirrored or reset, and run to tick 2880 in the ordinary solver order.

| Branch | Ticks 2040 to 2880 |
| --- | --- |
| no-lift | holds the tick-2040 input |
| left-lift | left arm follows the original right-arm raise/hold/lower track; right arm stays down |

Grown size (+15.624794269166285%), yaw (+30 degrees), rest targets, garment and neck pattern, friction,
armhole, thresholds and every metric are unchanged. Both branches end with the identical body.

## Guards

- Full-state SHA-256 equal to the recorded run at all eleven marks from tick 1 to 2040; recorded offsets,
  collar track and right-lift gate values are also equal. Otherwise nothing further runs.
- Both branches start from the recorded tick-2040 state hash.
- Every tick: rest targets and body size equal to tick 2040, yaw equal, right arm equal. The left-arm body
  is the exact reflection of the original right-arm body at the same phase tick, with yaw removed.
- The frozen geometry, shoulder, retention and interpolation audits run unchanged on both branches.

## Measurements

Body-frame collar-side mean (ten fixed vertices), points 186, 188, 198 and the torso panel, relative to
tick 1200 and to tick 2040. Shoulder envelope and support margins on every tick and at fixed marks, the
nearest support part and gap, active collar contacts, stretch, area and six-tick crossing audits.

## Preregistered reading

D = .0054, as in the previous check. N and L are the final collar mean x relative to tick 1200, for
no-lift and left-lift. *Usable* needs both branches complete, geometry audits clean, the collar mean moved
at most .00054 in the last 60 ticks, and no-lift within D of its tick-2040 value (mean and three points).
Otherwise the reading is **inconclusive**.

| Reading | Condition | Meaning |
| --- | --- | --- |
| sign flips | L within D of +.054375 | consistent with a side-dependent range of rest positions |
| partial opposite shift | L - N > D, but not the above | qualified: direction as predicted, size not |
| no shift | abs(L - N) <= D | inconclusive for that range; the prediction failed |
| further same-side shift | L - N < -D | the prediction failed |

*Sign flips* would show two resting positions for the same final body, chosen by the last lift. It would
not prove a mechanism: no restoring-force or energy curvature is measured, only two end points are
sampled, and friction may still hold either one. Shoulder margins are reported, not used for the reading;
they were already sensitive to solver order at .30, so a pass here is not robustness evidence.

No reading is a FIT PASS. A green job means only that the control and guards held.

## Scope

One free standard hosted Linux job, synthetic data, numeric log lines only. No extra case, extended
waiting, parameter change, artifact, asset, install, cache, secret, Mac runtime, merge or deployment.
The portfolio wiki (read-only lookup, last changed 2026-12-10) has no other project with a matching
solver check; its prototype pattern (state a falsifiable claim first) is followed here.
