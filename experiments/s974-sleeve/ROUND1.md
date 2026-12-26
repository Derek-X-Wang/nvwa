# First hosted comparison — rejected pattern iteration

Exact commit `4128ff340acc89b4799488de4e47c9c84b967c6b`, [hosted run 51948516939](https://github.com/Derek-X-Wang/nvwa/actions/runs/51948516939).

| Condition | Hem rise | Peak hem rise | Peak edge extension | Static / turn / lift / return | Neck / recovery |
|---|---:|---:|---:|---|---|
| Baseline | .2461872 | .2677043 | 32.87741% | P/P/P/P | F/P |
| Armhole | .1060144 | .1084809 | 86.45618% | F/P/P/P | P/P |
| Knit | .2256131 | .2420003 | 37.23636% | P/P/F/P | F/P |
| Combined | .1005766 | .1035947 | 101.86370% | F/P/P/P | P/P |

Original controls passed. The first armhole geometry lifted the bottom of each cutout and moved the cuff to .54 along the initial arm, with .255/.26 cuff radii. It intersected the upper arm at release (2 vertices, 8 edges, 8 faces, signed clearance -.003963) and crossed itself (8 pairs at release). Static-phase self-crossing maxima: 12 armhole, 8 combined. The candidate therefore failed even though the steady fit improved. Knit exceeded the 35% extension limit at tick 840. All four recovered to the stated displacement limits.

The second pattern keeps the raised underarm, curves it inward up to 6.8% at the center to clear the arm, lowers the central apex by .017, moves the cuff outward along the arm to .58, and reduces its across-arm radius to .24. It preserves the complete topology and free particles. Keep the same knit preset and all measurement limits for the next independent comparison.
