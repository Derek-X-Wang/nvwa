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

## Result: NOT localized to the schedule, no replay tried

Source `338ef23c69907c206e2346f0f559bdc7ff3699d4`,
[run 52006204676](https://github.com/Derek-X-Wang/nvwa/actions/runs/52006204676), first and only run, green.
Ubuntu x64 Node 22.23.5 and Mac arm64 Node 22.24.0 carry the same V8,
12.4.254.21-node.57. Both reproduced their own six recorded wall values
exactly, with and without the recorder. No artifact.

| Compared | Result |
| --- | --- |
| Starting bodies, growth inputs, exponents | identical |
| `Math.exp` velocity factor | identical, .8751733190429475 |
| Squares written as a power | identical, 0 of 131072 differ |
| Growth schedule values | 282 of 577017 differ, each by one last digit, at 162 of 301 growth values |
| First differing schedule value | step 51: 1.310675 ^ .49342236711134363 = 1.1428116757313287 (Ubuntu), 1.142811675731329 (Mac) |
| Solver power, 131072 identical fixed inputs | 24 differ; first at J 1.2938735947944224: .8421809885066492 (Ubuntu), .8421809885066494 (Mac) |
| Solver power in the real run while inputs were equal | steps 1 to 50, no difference |
| Wall states, both bodies | identical for steps 1 to 50, different from step 51 to the end |

The first state difference falls in the same step as the first schedule
difference, so the schedule is the likely starter. It is not the only source:
the solver's own `Math.pow(J, -2/3)`, called 23.6 million times on values that
come from the current shape, also gives different answers for the same input. A
replayed schedule would leave that open. By the rule above the work stops here.

Limits of this evidence:

- The call by call record covers only step 1, where nothing differed. Which
  call inside step 51 differs first is not known.
- Real J values ran from .330 to 2.006, wider than the fixed inputs (.65 to
  1.35). That does not change the verdict, because one difference is enough.
- No differing solver power was caught in the real run itself: its inputs stop
  being equal at step 51.
- Same V8 version but different results points to how `pow` was compiled for
  each processor. That is a guess, not tested.

The private Mac build stays refused, and the hosted player stays the only
accepted one.
