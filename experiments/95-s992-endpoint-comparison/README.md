# S992 partial endpoint comparison

This source-only comparison presents the shared 1× starting shape,
the accepted held ~3× slider state, and the stable held ~3× graded-growth
state in one fixed side view and at a shared scale. The old accepted
physics (`5093c04`) and slider (`44beb4b`) remain the control.
The standalone slider source is available in the prior experiment and
the shading-only branch `852d68d` / [51977878288](https://github.com/Derek-X-Wang/nvwa/actions/runs/51977878288).
Use the previously saved accepted private slider for interactive playback
when available; there is no assumed output path.

The graded physics is exactly `361a25e64f0f89ae67369a6752a179f39d234362`
/ [51978712257](https://github.com/Derek-X-Wang/nvwa/actions/runs/51978712257).
Its copied check module has only an appended export to call the original
trajectory and capture its held states in memory. All copied candidate
physics and metric sources are hash-pinned and the original step source
contract runs. It replays the same paired trajectories and checks stability,
recovery, matched null and exact recorded held metrics to 1e-10 units.
The baseline track is regenerated through the original settled-size and
interpolation gates and must match the accepted SHA-256 exactly, including
the accepted display clearance. The smooth-shaded player hash must also
match the passing shading-only version. The prior remesh rejection
`63f22a` / [51976474172](https://github.com/Derek-X-Wang/nvwa/actions/runs/51976474172)
is preserved separately.

For the static graded panel, use the held nodes directly, rounded to
Float32. If needed for the existing sampled gap guard, apply the smallest
measured lower free-node clearance, capped at .00002 world units, leaving
the upper and fixed nodes exact. Each displayed panel undergoes the same
sampled directional gap, self/body crossing, wall and anchor, determinant
and volume checks as the accepted slider, using its actual surface
triangles and actual Float32 input. Log physical and rendered measures
separately. The single rest frame is used for both because the source
rest nodes and topology match exactly. There is no intermediate motion.

The new static template reuses the exact accepted shader, mesh upload,
solid colors, wall and smoothed body normals (facet weight zero), with a
fixed pure side camera. It annotates actual rendered front/up increases
and their rest-normalized fractions, near-patch coverage and same-region
sag reduction. It explicitly retains the combined physical NO-ADOPT:
the graded free front gain improves by 21.95%, while the upper near
patch is only 3.07% vs 3.44% and sag reduction is 57.19% vs 57.52%.
The browser uses the same audited expanded vertex buffers at desktop
and mobile viewport sizes and returns only numeric pixel/color counts,
position checksums and equal camera/scale measurements. No package,
images, or artifacts are generated on Mac or exported from the hosted job.
The in-memory bundle entry point is available for later private packaging
only after the authorized presentation slot (③ first).

For a later independent design direction, keep the successful graded
free-front field fixed and examine a single rest-defined contact-crown
support-shape change on the lower body, keeping mesh resolution,
backing attachment, upper shear/springs and solver fixed. Its question
would be whether a wider supporting crown increases the upper near
patch while preserving the graded case's steady hold. This is a
hypothesis only; no additional physics variation belongs to this comparison.
