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

## Result

Source `3135512129589155e1fc211eb7ecec4f1529292c`,
[run 52013472904](https://github.com/Derek-X-Wang/nvwa/actions/runs/52013472904), 26 min, the first and only
computed run. `short`, `long` and `soft` each pass the 13 frozen gates, and both long
swatches pass `coverage`. All 38 lines of `short` equal the accepted output.

| Held state unless noted | short | long | soft |
| --- | ---: | ---: | ---: |
| Whole hem below the section, settled (needs .36) | -.698 | .760 | .762 |
| Whole hem below the section, held (needs .36) | -.873 | .536 | .542 |
| Mean hem height / section height | -.232 / -1.021 | -1.640 / -1.021 | -1.642 / -1.021 |
| Lower body front area with cloth in front | 23% | 69% | 69% |
| Largest edge stretch, whole run | 3.6% | 5.3% | 5.3% |
| Crossings, points inside, self crossings | 0 | 0 | 0 |
| Largest hold drift (limit .01) | .0047 | .0006 | .0011 |
| Return difference, largest (limit .05) | .0170 | .0000009 | .0347 |
| Bending across the width, RMS gross / local, degrees | 4.7 / 10.1 | 4.8 / 13.0 | 4.9 / 15.0 |
| Bending along the length, RMS gross / local, degrees | 2.8 / 5.6 | 2.2 / 4.6 | 2.1 / 4.7 |
| Below the section, RMS local / strongest local, degrees | none there | 15.1 / 36.5 | 18.6 / 46.8 |

- One way holds in all runs: recorded body frames unchanged, and every body
  point exactly at its recorded place after every cloth step.
- Most of the bending is narrow up-and-down pleats across the width, not one broad
  bend. The hem middle hangs .14 farther out than the section; the hem
  sides hang .42 to .44 less far out than the section.
- The softer bend setting barely moves the cloth as a whole (mean .0075 held)
  and does not change coverage. It moves the hem up to .092 and makes the
  hanging pleats sharper (local RMS 15.1 to 18.6). It also returns to a
  slightly different pleat position. With one run each, part of the difference
  may be which pleat pattern the cloth fell into, not the setting itself.
- Straight pull stiffness changed by -.085%.

Limits of the readout:

- The `noise` label is too broad. It holds 153 of 278 folds in `long` and 200
  of 299 in `soft`, but no point's local bend moved more than .75 degrees in
  the held window. So these are not shaking. They are neighbours turning
  opposite ways: pleats only one or two points wide, too narrow for this
  mesh to draw well. Treat pleat sharpness and count as mesh limited, not as
  real fabric creases.
- Point loading is flagged: 5 points carry 38% of the contact push in the
  hold, strongest at rows 5 and 6 near the middle column. It is 37% with still
  bodies, so growth does not cause it. Edge loading is not flagged: both sides
  together carry .4 to .6%, the hem none. The short run was left untouched, so
  it has no such record to compare with.
- The cloth never came within .025 of itself or reached the wall clearance.
  Those zeros do not test folding onto itself or wall contact.

Sample only: one synthetic swatch, narrower than the grown lower body. It says
nothing about how it looks to a person, about clothing or about fit.
