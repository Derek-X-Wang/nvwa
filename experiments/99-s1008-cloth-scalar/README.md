# S1008 scalar comparison of the wall run

Why does the private Mac rebuild of the cloth player differ from the hosted
one? The wall bodies already differ slightly, and the moving cloth makes that
grow. This compares only the plain numbers inside the wall run on hosted
Ubuntu x64 and hosted Mac arm64. It changes no solver, gate, limit or count,
and makes no page, picture or cloth.

## Fixed inputs

| Part | Commit / run |
| --- | --- |
| Accepted proof | `b577886d149ed8c20d54553e659b51af5bf28df8`, 51999424977 |
| Hosted player | `eb7616fc04dc150eedcfbc65f507f0df4a11149d`, 52001903126 |
| Refused Mac rehearsal | `1a9e3be5b6a65072d3013b88ca207b2e43e87a22`, 52004512687, written up in `e4a50e0d` |
| Wall run compared here | `4bbd5769fa4b6223fe72588575b2453b1732f18b`, shear 7 |

## Where rounding could enter

The wall step uses only + - * / and square root, which are exact by standard,
and three functions that are not:

1. **Growth schedule**: growth to the power of a fixed exponent. It depends on
   time only, so its values could be handed to the Mac.
2. **Velocity factor**: one `Math.exp` of a constant. Same.
3. **Solver power**: `Math.pow(J, -2/3)` for every element in every sweep. J
   comes from the current shape, so there is no fixed list to hand over.

Squares written as a power are checked against the plain product as well.

## Rule, fixed before the first run

- The recorder must be passive: a second run without it passes through the same
  states, and both systems reproduce their own six recorded wall values exactly.
- A schedule replay is tried **only if** the schedule or the velocity factor
  differs, the first differing solver call has a differing schedule value, and
  the solver power is identical everywhere it gets identical inputs: 131072
  fixed inputs that cover the real range, and the real calls.
- If the solver power differs too, or anything stays unproven, stop there. No
  replay and no other variant.
- A green run means the comparison finished. The answer is its `VERDICT` line.

Ubuntu hands the Mac one text as a job output: scalar values and checksums. No
positions, mesh, frames, artifact or cache. Values are named exactly by their
distance from a whole-number reference (`reference.cjs`) that both systems
compute identically; the solver never uses it.
