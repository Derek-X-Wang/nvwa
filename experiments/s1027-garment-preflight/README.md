# S1027 static preflight: can the public V15 sportsuit start a cloth trial?

Follows `c5b34abee73f15d262b835686c26ee80575093ab` / run
[52023376357](https://github.com/Derek-X-Wang/nvwa/actions/runs/52023376357),
which stopped at its first sportsuit/body crossing. That red result stands.
This is one hosted, numbers-only enumeration of the same unchanged default.

## Inputs, all unchanged

- V15 tree `f38a27dc4dba0b92fddc025ade94f6f561f47362`, manifest
  `ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401`
  (60 files, all CC0-1.0), rest pose, every shape parameter zero.
- Geometry loader, fit, broad phase and first-hit scan come from the
  `c5b34ab` checkout itself. The strict triangle test is
  `6ea5ba96c9600b7af8ddc610040915a1d09c6411`; the closed-surface inside test is
  `b577886d149ed8c20d54553e659b51af5bf28df8`.
- Hidden skin is a display rule only: the runtime skips a skin quad when all
  four corners are in the garment's `delete_verts`. Here hidden skin is
  labelled and still counted as real geometry. There is no collision proxy.

## Rules fixed before the run

1. The old witness (954 tests, garment 2924 / body 22152) must replay exactly.
2. Any sportsuit crossing, garment point inside the body, or nonincident
   garment self crossing means BLOCKED as a cloth start, hidden or not.
3. A region is a set of crossing garment triangles joined by shared garment
   points. Report height as percent of body height above the sole, body part
   by largest source skin weight, and facing by body normal (`side` includes
   up and down).
4. `helper-tights` and `helper-skirt` already ship in the same CC0
   `base.obj`. They get the same static test as reference surfaces. A clean
   result is evidence for a next step, not a garment, fit or simulation.
