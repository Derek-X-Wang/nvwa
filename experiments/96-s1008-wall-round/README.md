# S1008 bounded wall round

Three steps, in order, then stop. The source is the pinned stable graded
growth `361a25e64f0f89ae67369a6752a179f39d234362` / [51978712257](https://github.com/Derek-X-Wang/nvwa/actions/runs/51978712257).
Labeled references: the older control `5093c044706b912992eeed5566264223441fa540` / [51965684695](https://github.com/Derek-X-Wang/nvwa/actions/runs/51965684695)
and shading-only `852d68dcf57d9a8fa518b9b7ee2290eaeaf56724` / [51977878288](https://github.com/Derek-X-Wang/nvwa/actions/runs/51977878288).
Shading-only has the older control's exact geometry, so its outline is the
`old-c6` outline here by construction. The requested kb skill was not
installed at the known paths; the task allows proceeding without it.

Everything below was fixed before the first run of this task.

## Step 1: surface resolution only

The mesh goes from 6 to 12 cells per cube axis. 12 is an exact 2x nesting,
so every old node is also a node of the new mesh. The growth field, its
crown and attachment protection, material values, wall springs, sweeps,
contact and schedule are the pinned ones. The immobile wall region covers
the same lattice rectangle (6 nodes before, 15 now). The clamped area is
the matched quantity. The lumped node area of the fixed nodes, also
printed, necessarily shrinks toward the clamped area on a finer mesh.

Eight solver sweeps converge less on smaller cells. The constraint scale is
stiffness * h^2 / cell size^2, so halving both the cell and the time step
keeps it. Two fine runs are therefore declared: 1/60 s (mesh only) and
1/120 s (same constraint scale), plus a coarse 1/120 s run to separate the
time step from the mesh. No material value changes. The first of
1/60, 1/120 to pass all physical gates becomes the frozen geometry. If
neither passes, steps 2 and 3 use the original 6-cell mesh and say so.

This is a physical remesh, so the solved surface itself changes. No render
subdivision is used. Outlines come from the actual boundary triangles in
the player's side and 45-degree cameras. A corner is the turn over .05
units (below a facet length). The long window is .15 units. At the coarse
mesh's strongest front corner, a fine/coarse ratio <=.65 means a facet
corner was removed, >=.80 means the kink survives, and between is partly
reduced. The front middle line reports turning and curvature at identical
material points with the same material stencil, at rest and held.

## Step 2: one growth adjustment

On the frozen mesh, shift growth from vertical to front:

```
w = pinned crown factor * S((z-.125)/.375)
exponents = pinned graded exponents + (-.20 w, 0, +.20 w)
```

The crown (normalized height >=.65) and attachment tets keep exactly
(.44,.28,.28), and every local product still equals the volume target. The
target is an absolute front/up ratio in [.80,1.25]. Rest-normalized gains
and their ratio are printed next to it. A miss is reported as a miss, with
no second value. The field stays frozen for step 3 if it is physically safe
and closer to 1 than the graded field. Otherwise step 3 uses the graded one.

## Step 3: upper shear

Geometry and growth are frozen. Upper shear stiffness 15 (control) and 10.
A third value, 7, runs only if 10 passes every physical gate but does not
flatten enough. Bulk stiffness stays 6400 in every run. A value helps only
if it passes the physical gates and lowers both plane depth (RMS) and mean
curvature by at least 10% on the same rest-registered underside faces. The
smaller bottom cap and the control's own near-contact faces are printed too.

## Physical gates (all steps)

Paired contact on/off, every solver step: 3x lower volume within 5%, each
body's volume error <5%, no inversion or crossing, wall and attachment
exact, hold drift <=.001 and speed <=.003, recovery residual <.005, upper
material-centroid lift >=25% of its height, and contact-off upper residual
<=1e-6. The older visual gates (near patch >=6%, sag reduction >=60%) are
printed as `pinnedGates` and are not relaxed or claimed.

These are discrete sampled checks. They do not establish how it looks to a
person. The job is text only on a standard hosted runner. Only a change to
`stage.json` starts it. There is no private package in this task.

## Step 1 outcome and one added measurement

[Run 51986343149](https://github.com/Derek-X-Wang/nvwa/actions/runs/51986343149) on
`ae162b7e076945357af174b0da05087415cf536c` rejected both 12-cell runs. The
solver hit an inverted elastic cell inside a sweep: at tick 68 (1.48x) and
143.5 (1.94x) with contact, and at ticks 219 (2.49x) and 257 (2.68x) without
contact. No invalid state was output. The coarse 1/120 s run also missed the
hold speed limit in the upper body (.0353, limit .003). By the rule above,
steps 2 and 3 stay on the original 6-cell mesh at 1/60 s.

That run could not answer whether the kink survives a finer mesh, so
`step1-evidence` was added afterwards. It decides nothing:

- The same fine and coarse 1/120 s runs, compared at ticks both completed:
  1.8x with contact and 2.6x without. These are states on the ramp, not holds.
- A display-only subdivision of the held 3x coarse result, which the task
  allows if disclosed. Its added points are interpolated, not solved. The
  actual resulting triangles are audited, and failures are printed.

## Results

| Step | Source | Run | Time |
| --- | --- | --- | ---: |
| 1 mesh | `ae162b7e076945357af174b0da05087415cf536c` | [51986343149](https://github.com/Derek-X-Wang/nvwa/actions/runs/51986343149), no fine mesh passed | 7m11s |
| 1 evidence, 2 growth | `ce47bd52a8e431064824e307fad142db5773c696` | [51987438999](https://github.com/Derek-X-Wang/nvwa/actions/runs/51987438999) | 5m00s |
| 3 upper shear | `4bbd5769fa4b6223fe72588575b2453b1732f18b` | [51988109033](https://github.com/Derek-X-Wang/nvwa/actions/runs/51988109033) | 2m46s |

In run 51987438999 the step 2 outline label says "fine mesh". That is a
label error: step 2 ran on the 6-cell mesh. Both pinned 6-cell results
replayed to within 1e-10.

### Kink and resolution

| Lower side outline, same place | 6 cells | 12 cells solved | Ratio |
| --- | ---: | ---: | ---: |
| 1.8x, contact on (ramp) | 18.44 deg | 7.11 deg | .385 |
| 2.6x, contact off (ramp) | 21.10 deg | 7.90 deg | .374 |

At 45 degrees the ratios are .538 and .441. The corner is mostly a coarse
mesh effect. A mild bend survives: with the same material stencil at that
point, the fine mesh turns 13.7 and 15.0 deg, against 12.2 deg at rest and
18.5 and 21.7 deg on the coarse mesh. This is not shown at a 3x hold, which
no fine run reached. Subdividing the held 3x coarse result keeps 84%
(linear) or 64% (cubic) of the side corner and fails its audit: about .0098
overlap and 125 or 115 crossing pairs. It must not be used as is.

### Growth and upper shear, 6-cell mesh, 3x hold

| Measure | Old 5093c04 | Graded 361a25e | Balanced, 15 | Balanced, 10 | Balanced, 7 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Front gain | .3641 | .4440 | .5864 | .5862 | .5861 |
| Up gain | .7704 | .7839 | .7151 | .7203 | .7255 |
| Front/up absolute | .473 | .566 | .820 | .814 | .808 |
| Front/up rest-normalized | 1.112 | 1.333 | 1.929 | 1.915 | 1.901 |
| Lower side corner, deg | 20.13 | 21.44 | 26.28 | 26.12 | 25.96 |
| Upper centroid lift / height | .4596 | .4688 | .4232 | .4070 | .3909 |
| Upper height retained | .874 | .875 | .880 | .857 | .833 |
| Lower volume ratio | 2.986 | 2.988 | 2.984 | 2.984 | 2.984 |
| Upper peak volume error | .29% | .30% | .27% | .31% | .33% |
| Near patch within .002 | 3.44% | 3.07% | 2.44% | 3.08% | 3.55% |
| Near patch within .02 | | 23.2% | 22.1% | 23.0% | 23.6% |

Same underside faces, change from balanced 15:

| Measure | 10 | 7 |
| --- | ---: | ---: |
| Underside plane depth | -9.9% | -19.4% |
| Underside mean curvature | -8.3% | -16.7% |
| Bottom cap plane depth | -12.1% | -22.9% |
| Bottom cap mean curvature | -9.2% | -18.3% |
| Flat width within .02, side view | -1.0% | -1.0% |
| Flat width within .02, 45 deg | +4.5% | +9.8% |
| Upper 45 deg corner | +5.6% | +18.2% |

All three shear values passed every physical gate, contact-on and
contact-off. The contact-off upper residual stayed 7.4e-13. The first
failure in the whole round is the fine-mesh solver, not a material value.

7 meets the preregistered rule and 10 narrowly misses it. Limits: the
control's contact area goes from nearly flat (mean curvature +.05) to
slightly dished (-.31) at 7, so part of the change is the upper wrapping the
lower crown. The pinned per-patch sag reduction falls from .569 to .379. The
pinned visual gates (normalized front/up <=1.75, near patch >=6%, sag >=60%)
still fail for all balanced runs. The side corner is sharper than before.

### Recommendation

Partial, no visual adoption. Balanced growth with upper shear 7 is the
numerical winner and may be used as the next integration's physics input.
Keep the approved demo as the shown version. The evidence points to the
fine-mesh solver as the next blocker for the visible kink. No garment,
render, package or human visual check was made. The task stops here.
