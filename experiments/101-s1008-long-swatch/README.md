# S1008 longer hanging swatch

One question: does the same hanging swatch still behave when it is long enough
to pass the place where the lower body sticks out most? It is one synthetic
swatch, driven one way by recorded bodies. It is not a garment, not a fit
claim, and nobody has judged how it looks. No playback and no Mac build is
made. The short verified page and its sources are untouched. Shoulder work
comes first.

Everything here was fixed before the first run.

## Frozen

| Part | Commit |
| --- | --- |
| Proof: arm runner, schedule, controls, all 13 gates | `b577886d149ed8c20d54553e659b51af5bf28df8`, [run 51999424977](https://github.com/Derek-X-Wang/nvwa/actions/runs/51999424977) |
| Wall bodies, upper shear 7 | `4bbd5769fa4b6223fe72588575b2453b1732f18b` |
| Cloth step, Cotton preset | `49cb68572cadce25e15f17f3c31306a0f33c85d4` |
| Triangle audit | `6ea5ba96c9600b7af8ddc610040915a1d09c6411` |
| Accepted Ubuntu output lines | `eb7616fc04dc150eedcfbc65f507f0df4a11149d` |
| Mac reference, for the record only, not used | `d2d4d9d8e84dd6d84b5542b6326a3ba7570d7adc` (code `0700e2d`) |

`check.cjs` loads the frozen proof by commit and runs its own `main()` once per
swatch. Its text is edited in memory only to return its results, to share one
wall recording, and to use the longer cloth. Gates and limits are not edited.

## The three swatches, in order

1. `short`: the original, unchanged. Every printed line except durations must
   equal the accepted output.
2. `long`: 12 rows added below the hem, 21 to 33 rows, 2.4 to 3.84 long. Same
   width, rest spacing .12, mass per point, weave pattern, constraint order,
   fixed top row and 30 degree start. It is not a stretched short cloth.
3. `soft`: the long swatch with one bend setting changed. The bend springs join
   points two apart. Their compliance goes from 10.7 to 21.4, so they are half
   as stiff. Edge compliance (.0090875), mass, damping, contact and gravity do
   not change. Those springs also pull a little when cloth is stretched
   straight, so straight pull stiffness drops by under .1%; the exact figure
   is printed.

Each has the proof's own `moving`, `static` and `off` arms, so each length and
each bend setting has its own matched controls. The first failure ends the
task: later swatches do not run, and no other length or value is tried.

## The section and why 12 rows

The section is the height of the lower body's surface point farthest from the
wall, which is where it sticks out most in side view. It is measured on the
recorded body, never on cloth. The earlier wall run 51988109033 puts it at
-1.021 at 3x (body -2.278 to .696), and the rest shape puts it at -1.03.

The short hem ends at -.232 in the hold. Following the recorded front line from
there to the section takes about .94 of cloth, or 8 rows. The other 4 rows
should hang about .5 below it.

`coverage` is one added gate after the frozen 13: the highest point of the
whole hem must be at least .36 (3 rest spacings) below the section, both
settled and held. A miss is reported as a miss.

## Readouts, no gate

- Hem heights and distance from the wall, and the share of each body's
  front-facing area with cloth in front, when settled, held and returned.
- Bending out of the cloth plane at every inner point, along the length and
  across the width. `turn = gross + local`. `gross` is the mean over up to 7
  neighbours on that line (.72 long). `local` is what one point has beyond it.
  A smooth bend is all gross; a one-point crease is 6/7 local. Bends that are
  much wider than one point count as gross.
- A fold is |local| of at least 10 degrees. Each gets the first label that fits:
  `noise` (it moves by over half its size within the last .5 s, or a neighbour
  turns the other way at least half as much), `edge` (within one point of a free
  edge or the fixed row), `onBody` (touching a body, so body facets may shape
  it), `free`. Only `free` is a fold the cloth made on its own. The settled
  state has no time window, so only the neighbour test applies there.
- Where the largest hold drift and the largest return difference are.
- Contact push per point over the hold window, long swatches only. Edge loading
  is flagged when the two sides together, or the hem, carry 25% (even spread
  over the sides is 9.5%). Point loading is flagged when 5 points carry 25%.
- Same material points compared: long minus short, soft minus long. A
  difference no larger than the hold drift is not a real difference.

The first job step tests the added code on made-up inputs. Only that step may
be repaired and run again. Checks are at the end of each cloth step and prove
nothing between steps. The job is text only on a free standard hosted runner.
On the Mac only syntax was checked. The kb skill was not at the known paths.

Repaired once: `b0dcdf1` ([run 52013349422](https://github.com/Derek-X-Wang/nvwa/actions/runs/52013349422))
stopped in the made-up test, which expected a short sheet to touch a ball below
its hem. Only the made-up test changed. Nothing had been computed.
