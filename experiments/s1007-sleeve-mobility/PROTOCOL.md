# S1007 one sleeve panel stretch value

Preregistered before hosted execution. One candidate, one value, no fallback.

## Control

Source-off is the friction .30 condition of 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931 /
https://github.com/Derek-X-Wang/nvwa/actions/runs/51990085324. It is the latest state every later check
used (a23260e226a12a28724429a45fa2e1709a3a2fc6 / 51996342049, 9a72ea1dc20f9aca8e5be0f7174b24d2adfdb045 /
51997846959). Its disposition is FIT FAIL / HOLD and stays so: return neck .0553462/.0548527 against .05,
shape RMS .0401843 against .04. Friction .30 is therefore part of the control, not part of this change.
The friction 0 baseline (bac21cef927f6141d8d86a4e0f52b45a7a45d685 / 51985523097) and the rejected seam bend
value (ab2dc29238b9c016b82bc86b0163bdcd68fdf617 / 51986499137) are cited, not rerun.

## Is there an isolated adjustment?

Yes. The frozen integration already reads `edge.compliance ?? material.stretch` for every stretch
constraint; the neck edging uses it. Each sleeve panel is two rows of triangles: armhole seam ring, middle
ring, cuff ring. The constraints that run between rings carry load along the sleeve. Per side there are 40
straight ones (stretch along the sleeve) and 40 diagonal ones (stretch on the bias, the only in-panel shear
resistance this solver has). Every triangle touching them is a sleeve triangle.

Changed: those 160 constraints, 80 per side, mirror symmetric. Not changed: the 40 seam edges, the middle
and cuff rings, all bodice and neck edges, all 700 bends including the seam hinges, rest lengths, start
pose, mass, friction, collar, armhole, support, topology, motion, timing, eight sweeps, visit order, gates,
and the +15.624794269166285% body maximum. The row next to the armhole ends on seam vertices, as sleeve
cloth does; it is still inside the panel.

## The one value

Stretch compliance **.075 to .15**, twice the knit value. Rationale: plain jersey commonly gives about twice
as much across the grain as along it, so this stands for a sleeve cut with its stretchier direction along
the arm. It is a plausible, uncalibrated choice and the same factor as the earlier single seam bend test.
It softens tension and compression alike, because this solver has one stiffness per constraint.

## Hypothesis, and evidence against it

If lengthwise sleeve tension is what drags the collar sideways, a softer panel should show more sleeve
stretch and less collar travel. The earlier passive trace (2d5c19f686038124f1d8230f4ad84e4e3d2dca7d / 51993100805) did
not support this: the sleeve pushed the bodice toward the lifted side while the collar moved away from it.
Peak live stretch in the control is already 1.2832 against the 1.35 limit, so the candidate can also fail
there. No outcome below is assumed.

## Order of work and stopping

1. Source-off, natural visit order, tick 0 to 2940 with both return paths. All 11 phase records and the
   condition record must equal the recorded log lines by SHA-256, and 11 complete states must equal their
   recorded hashes. Explicitly writing .075 on the 160 constraints must leave complete steps bit-equal.
   Otherwise stop with no candidate.
2. Candidate, natural order, from the same paper at tick 0, with its own settled reference at tick 300.
   A path stops at the first phase that fails geometry (sampled body or self crossing, fold, area loss,
   stretch, nonfinite) or does not complete; growth must also settle before branching. A shoulder or
   recovery failure already decides FAIL, but the natural path is finished so both returns can be compared.
3. Only if every natural gate passes: the same candidate with stretch, bend and body-contact visits
   exactly reversed from tick 0, using the step from a23260e. It must pass the same gates.

Any failure ends the round. No other value, subset or schedule is run.

## Gates (unchanged)

Frozen phase gates, plus the every-tick shoulder envelope, exact return of body and rest targets, and
recovery against the settled start: com, hem, neck .05; cuff .08; vertex RMS .05, max .12; shape RMS .04, max
.10. Crossing and fold checks are sampled every six ticks and at three points between; this is not
continuous collision proof. Passing means *numeric pass, visible check pending*: a side and 45 degree
aligned overlay is required before anyone calls this a fit.

## Comparison

- Collar travel x in the body frame from tick 1200, at the hold end (1620) and after lowering (2040).
  Control -.061762723 and -.054375323. *Reduced* or *increased* if the size changes by more than .0054, the
  threshold used before; otherwise *no detectable change*. This reading never changes the disposition.
- Stretch by constraint group and side: mean and extreme at fixed ticks, peak over every tick, and
  multiplier RMS (a within-tick solver quantity, not a force).
- Sleeve coverage: cuff distance from the shoulder pivot along the arm. Hem height, shoulder margins,
  settled growth, plain shrink return and gesture return.

## Limits and scope

One friction value, one grade, one mesh, right arm only. The mesh and targets are mirror symmetric, so a
left lift would mainly be another order test. One free standard hosted Linux job, procedural source, log
text only. No artifacts, assets, installs, cache, secrets, Mac runtime, browser, merge or deployment.
