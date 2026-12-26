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
