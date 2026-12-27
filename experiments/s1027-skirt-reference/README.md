# S1027 reference skirt diagnostic

A diagnostic of `helper-skirt`, a CC0 mapping helper already inside the public
V15 `base.obj`. It is not an approved garment. The sportsuit result
(`dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7`, run
[52030678601](https://github.com/Derek-X-Wang/nvwa/actions/runs/52030678601))
and all earlier failures stand. No source point, face or solver line changes.

## Stage 1: static reference gate, frozen before its run

Body: V15 at `c5b34ab`, fixed rest pose, zero parameters, growing by the same
frozen preset (waist 0.3, bust 0.2, hip depth 0.2). Skirt faces are the source
quads with their source fan split. Two inputs are kept separate:

- **mapped skirt**: moved by the skirt rows already in those V15 targets, at the
  same weight as the body;
- **raw skirt**: the default skirt left exactly where it is while the body grows.

Eleven evenly spaced weights are checked for crossings, self crossings and the
smallest triangle gap against the solver's 2.25 mm contact skin. The inside
test runs at weights 0, 0.5 and 1.

The gate clears only if all of these hold:

1. Points 18002-18721 and faces match the earlier run; two open rings of 36,
   consistent outward winding; hips and legs inside every ring, arms outside
   (1% of section points allowed because the rings are not flat).
2. The mapped skirt has no crossing, self crossing or inside point at any sample.
3. One throwaway step of the unedited pinned cloth solver, with the raw skirt
   as data and only the 36 top points held, stays finite, uncrossed, unflipped
   and under the 1.35 stretch limit. Contact pushes on that step are reported,
   not corrected.

A raw-skirt crossing with the grown body is a reported result, not a gate: it
says a motionless skirt would be overlapped, not that a moving one must fail.
If the gate clears, one dynamic trial is written down separately before it runs.

## Stage 1 receipt

Source `ed4f754db6bd3ecbd4a3ebd5e588bb3a3d0c8afd`, run
[52031349149](https://github.com/Derek-X-Wang/nvwa/actions/runs/52031349149), 46 s.
**Printed result: BLOCKED**, on the "dressed" rule only. Everything else cleared.

| Check | Mapped skirt | Raw skirt held still |
| --- | --- | --- |
| Crossings over 11 weights | 0 | first at 0.2 (26 pairs), 329 at 1 |
| Height of first / full crossing | none | 53.8-58.1% / 50.6-60.1% |
| Points inside at 0 / 0.5 / 1 | 0 / 0 / 0 | 0 / 37 / 60 |
| Self crossings | 0 | 0 |
| Smallest triangle gap | 0.989 mm | 0 |

- At rest the true triangle gap is **1.028 mm**, not 2.18 mm: the earlier number
  measured skirt points only. 27 faces in the top two bands start inside the
  2.25 mm contact skin. None penetrates.
- First unedited solver step: 31 contact corrections, 15 points pushed, one of
  them inward, largest summed push 4.271 mm in the first free ring. No flipped
  face or crossing, stretch 1.0316, gap 2.25 mm afterwards.
- The existing targets move the waist ring 2.99-13.41 mm (83.36 to 87.86 cm).

The dressed rule failed because the check was wrong for this shape. It compared
the body with each ring as if flat, allowing 1%, but the rings tilt by up to
51 mm (74.7% and 86.3% of section points counted inside). The replacement cuts
the skirt surface itself at 39 heights between the two openings and allows no
exception: every hip and leg point inside, every arm and hand point outside.

## Stage 2: one dynamic trial, frozen before its run

- **Start:** raw default skirt around the default body. Rest lengths are its own
  edge lengths, set once and never changed. Same pinned cotton step, unit point
  mass, edge rule and two-apart bend rule as the accepted long swatch, passed in
  as data. The mass is per point, not per area, and the material is not calibrated.
- **Support:** the 36 waist-ring points are held; no other point is. A motionless
  ring would be overlapped from weight 0.2, so during growth the ring follows the
  existing V15 target rows at the body's weight. Part of any response is
  therefore the waistband being carried, not contact alone.
- **Settle:** unchanged body until two consecutive half-second windows, ending
  after 2 s, each stay within 2.50 mm maximum drift with contact present.
  Limit 12 s, otherwise fail.
- **Fork:** the live state is copied exactly. One copy gets the frozen 3 s growth
  and a 2 s hold; the other keeps the unchanged body for the same 5 s.
- **Checks:** crossings and self crossings every 0.1 s, inside points at phase
  ends, stretch at most 1.35 every step, body and support exact every step, both
  final half-second windows quiet in both copies, exact dressed check at both
  ends, and the response minimums of the accepted V15 swatch: 3.0 mm maximum,
  0.5 mm RMS and 2.25 mm forward.
- **Speed only:** a tighter pair filter must reproduce the unedited solver bit for
  bit on this mesh over three moving-body steps before the trial starts.

The first failure ends the study. No retry, second candidate, tuning or view.
A pass is early numerical evidence, not a fit, a garment or a physical approval.

## Stage 2 receipt: early diagnostic pass

Source `0611e39cd5aa01df1e9a2dc9f96f7f6ceddb1891`, run
[52031699068](https://github.com/Derek-X-Wang/nvwa/actions/runs/52031699068),
97 s of computation on Ubuntu, first and only run of this trial, no artifact.

The exact dressed check passed before and after: at 39 heights every hip and leg
point was inside the skirt and all 156 arm and hand points outside. The faster
pair filter was bit-identical to the unedited solver over its three steps.

| | Settle | Growing body | Unchanged body |
| --- | ---: | ---: | ---: |
| Steps (120 per second) | 660 (5.5 s) | 600 | 600 |
| Sampled states: body / self crossings | 57: 0 / 0 | 50: 0 / 0 | 50: 0 / 0 |
| Points inside at 2 checks each | 0 | 0 | 0 |
| Smallest sampled gap | 2.25 mm | 2.25 mm | 2.25 mm |
| Largest stretch | 1.0316 | 1.1595 | 1.0291 |
| Body contact corrections | 84,871 | 109,220 | 81,626 |
| Last two half-second drifts | 2.084, 1.199 mm | 0.283, 0.189 mm | 0.157, 0.143 mm |

Settling was not smooth: half-second drifts were 18.54, 13.72, 13.02, 6.41,
4.17, 3.26, 3.13, 3.06, 4.87, 2.08 and 1.20 mm. The late 4.87 mm rise was at the
hem. The rule needed only the last two, so quiet has a small margin at 5.0 s.

Growing versus unchanged, same material points without the held ring: maximum
15.21 mm, RMS 6.01 mm, forward 11.19 mm after the hold. The largest change is
three rings below the waist; the hem changes by up to 10.4 mm. Contact during
growth was 61,560 corrections against 48,932 for the unchanged body.

**What this does not show.** The waist ring was moved 2.99-13.41 mm by the
existing targets, so contact and waistband motion are not separated. Checks are
samples 0.1 s apart, not continuous. One rest pose, one preset, one run, not
independently repeated. The skirt started from a hand-made dressed shape and was
not put on. Waistband hold, material, look and fit are untested; nobody has
viewed it. The sportsuit and all earlier failures are unchanged.

**Wording clarified after review; no limit, gate or receipt changed.** The
independent numeric review passed this trial on its own preregistered limits
listed in Stage 2. Those are not the older S1008 swatch limits, which this skirt
would not meet: a 25 mm maximum response (here 15.21 mm) and a 12.5 mm mean
forward hem response (here even the largest forward change is 11.19 mm). This
result must not be read as passing the older swatch test.
