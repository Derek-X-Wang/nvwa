# S1027 public V15 fixed-pose geometry gate

This is the prerequisite for one physical drape trial. The Mac does source and
Git-object inspection only. No assets are authored or exported. The hosted
job on the task branch emits numerical text, with no install, cache or upload.
The KB command and known local skill/wiki paths are absent. Reuse Nvwa's
public V15 source, existing accessory fit and triangle audit.

- Source: public `07becc97722c0d8b2e0d304cf88f8c10e7ebde93`, V15 tree
  `f38a27dc4dba0b92fddc025ade94f6f561f47362`, manifest
  `ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401`.
  All 60 manifest payloads match their CC0-1.0 records and the tracked bytes.
  The license directory retains the full CC0 text and MPFB graphical asset notice.
- V15 is the experimental belly-shape profile. The model rest pose is held
  throughout. The body surface is the OBJ `body` group in ascending original
  vertex order, with original polygon winding and fan triangulation. The
  19,158-point cage supplies 13,380 body points, 13,378 quads and 26,756 triangles.
  Every polygon edge has two incident faces with opposite winding.
- Use the existing V15 runtime test's three positive weights, waist 0.3,
  bust 0.2, hip depth 0.2, with all other parameters at their zero default.
  These weights are dimensionless. Read the source sparse deltas with the
  original loader's 0.1 factor exactly once. Report actual section perimeters
  in centimetres at fixed target-defined default heights, including percentage
  changes. The first diagnostic cap is 10% at each of the three stations.
- The public sportsuit has 1,797 source points and 3,436 triangles. Fit once to
  the default full cage using experiment 63's signed normalized helper mapping
  and existing scaled offsets in model metres. The whole body remains in the
  geometry check even where the visual garment mask hides it.
- The pinned experiment 97 mesh contact path appends zero-inverse-mass
  moving body surface triangles to the same cloth solver. The current gate
  uses the existing experiment 55 triangle audit, not a substitute collider.
  Report the first observed nonincident transverse or coplanar body/garment
  or self intersection, in that order of geometry prerequisites. A geometry
  failure stops before dynamic trial setup. Passing this first gate would
  still require a verified cloth material/rest initialization, contact and
  post-growth quiet checks before any visual slot.

Prior long swatch `3135512129589155e1fc211eb7ecec4f1529292c` / run
`52013472904` passed on its own synthetic body. The historical growth and
gesture check remains FIT FAIL for full motion. A first V15 check carries no
garment fit, styling, shoulder, full-motion or same-shirt acceptance claim.
