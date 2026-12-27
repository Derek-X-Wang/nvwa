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

## Receipt

Source `dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7`, hosted run
[52030678601](https://github.com/Derek-X-Wang/nvwa/actions/runs/52030678601),
55 s on Ubuntu, one run, no artifact. A green job means the count completed.
The old witness replayed exactly and all source trees stayed clean.

**Sportsuit: BLOCKED as a cloth start.** 1,860 crossing pairs, 682 of 3,436
garment triangles, 25 regions; 226 of 1,797 garment points are inside the body
(median 1.85 mm, 66 over 3 mm, max 13.62 mm). The set is identical at four times
the scale. The top also has 8 self-crossing pairs. The first witness is one
hidden back-of-calf pair.

| Garment piece and area | Height % | Regions | Triangles | Pairs | On displayed skin | Max depth mm |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Top: both sleeve openings, all around | 73-77 | 2 | 66 | 135 | 135 | 10.16 |
| Top: back and sides of neck opening | 83-84 | 1 | 22 | 68 | 68 | 13.04 |
| Top: upper arm and shoulder | 77-84 | 5 | 73 | 209 | 35 | 2.42 |
| Top: chest, back and sides | 70-82 | 10 | 87 | 239 | 53 | 2.29 |
| Leggings: front below the waistband | 46-55 | 2 | 31 | 84 | 21 | 1.62 |
| Leggings: legs and seat, front and back | 8-51 | 5 | 403 | 1,125 | 0 | 6.17 |

Depth is the distance from an inside garment point to the nearest skin, for
points on that region's triangles. The 13.62 mm point touches no crossing
triangle. Hidden skin accounts for 1,548 pairs and displayed skin for 312, so
the display mask hides most, not all, of a real geometric overlap.

**Why the documented fit does not solve it.** The only fitting operation in the
source is the mapping already used. All 1,797 rows attach to `helper-tights`
and none to body skin. The fit has no clearance term. Its three reference
spans are 4.1 to 5.9 percent larger here than the garment records, so this is
not shown to be the body it was authored on (author recipe still UNKNOWN).

**Surfaces already in the same CC0 `base.obj`, same default and tests:**

| Surface | Points / triangles | Body crossings | Points inside | Self crossings | Closest point to skin |
| --- | --- | ---: | ---: | ---: | ---: |
| `helper-tights` | 2,674 / 5,300 | 96 | 2 | 0 | 0.19 mm |
| `helper-skirt` | 720 / 1,368 | **0** | **0** | **0** | 2.18 mm |

`helper-skirt` is one open tube, 36 points around and two open loops, from
60.1 to 5.3 percent of body height. The waist target moves 135 of its points
and the hip target 394. No other garment exists in the repository.

## Limits and next step

Rest pose and zero parameters only. The skirt is a mapping helper, not an
admitted garment; its fuller-shape result, waistband hold, material and look
are untested. Its 2.18 mm is point-to-skin, not a full triangle gap, and is
just under the 2.25 mm contact skin used by the accepted swatch solver at its
four-units-per-metre scale, so step one would already touch the contact band.
The swatch evidence and earlier failures are unchanged.

Recommendation: stop on the sportsuit. If approved, try one rough long skirt
from the unchanged `helper-skirt`, with its waist ring held the way the swatch
top row was, after the same static test passes on the fuller preset.
