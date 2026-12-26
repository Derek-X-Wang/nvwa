# S992 — independent chest / waist / hip controls, body only

Synthetic analytic mannequin only. No garment is constructed, simulated or judged. No fit, visual, product or rollout claim. All prior garment results keep their recorded status (FIT FAIL / HOLD), including the shoulder candidates and the rejected roll check `4c7dec1` / 52016332455.

## Pins

| Role | Source | Run |
| --- | --- | --- |
| Body-only anatomy preflight | `b2b97a0e6d7e164c42ea1b000e6bc204a96f2087` | 51977282616 |
| Joint policy, arm input, `inspect` clearance | `5bd590edc5f60d742788e247836d4148d56fbbd3` | 51978575614 (red for garment FIT FAIL; body inputs exact) |
| Body, reference spec, `measureBody`, renderer | `6ea5ba96c9600b7af8ddc610040915a1d09c6411` | used by both |

KB: the `kb` skill is absent at its known install paths and the previously known plan/index paths are not on this Mac. No wider search; NvWa sources reused.

## Controls

Three signed requests: percent change of the pinned central-section circumference at chest Y=.64, waist Y=.16, hip Y=-.51. Each scales only X and Z radii of the one solid that forms that section: chest = `upper chest`, waist = `torso`, hip = `pelvis`. Heights, centers, axes and vertical radii are never changed. No bone or edge edits.

- The pinned body hardcodes the pelvis, so the pinned measurement cannot see a hip change. One asserted source substitution exposes the pelvis radii; the pinned `measureBody` text is then evaluated on that body. Comparability is admitted only if body and measurements are deep-equal to the pins for every tested body without a hip change. Otherwise the run stops as a blocker.
- Arm policy: the pinned law, 5 degrees x growth/30%, applied to positive waist only. The pinned clearance witness is upper arm against `torso`, which is the waist solid. Chest and hip never move a joint. This is a declared coupling: larger waist opens both arms. It is reported, not called independence.
- Units: control `u` = change / 30%, as pinned, so chest = waist = the pinned fraction reproduces the pinned grown body bit for bit.

## Points fixed before the run

- Neutral.
- Each control alone at +/-15.624794269166285% (the pinned last useful point; opening 2.604132378194381 degrees for waist up).
- Mixed: chest -5%, waist +10%, hip +8% (opening 1.6667 degrees).
- Bridge: chest = waist = +15.6248%, hip 0: must equal the pinned grown body and its gap .018205342241404354.
- Trajectory: 360-tick quintic legs, neutral to each of the seven points and back, 5040 ticks.
- Corner map: 5 x 5 x 5 lattice at 0, +/-half, +/-full. Diagnostic; failing corners are reported as unsupported, never averaged into the verdict.

## Limits fixed before the run

| Check | Limit |
| --- | --- |
| Neutral against pin: parts, measurements, render vertices, normals, indices, joints | exact |
| Reference circumferences against run 51977282616 | 1e-12 |
| Requested minus measured, changed and unchanged controls, at the three planes | .10 percentage point |
| Same, at nine heights within +/-.04 of every plane | .10 percentage point |
| Polygon circumference against closed-form ellipse, when one ellipse forms the section | 1e-5 model unit |
| Upper-arm gap below Y=.18 (pinned `inspect`, grids 64 and 128) | >= .018 |
| Forearm and hand against torso, chest, pelvis, thighs, shins | >= .018 |
| Thigh inside the trunk outline in the hip band | > 0 |
| Joint opening | <= 5 degrees; every other joint exact |
| Render indices and vertex count in every state; render data of every solid not named above | exact |
| Per tick: circumference step / second difference / opening step | .10 pp / .001 pp / .02 degree |
| Every return to neutral | exact |

Cross-talk above .10 pp is material: that point is not separated. Verdict `SEPARATE_WITHIN_ENVELOPE` needs every row at every primary point and tick. Otherwise `NOT_SEPARATE`.

## Predictions and what this can prove

Hand calculation from source, no run: one solid forms each plane at the primary points, so plane results there are expected essentially by construction. The informative parts are the hook, neighbouring heights, clearance, the arm coupling and where the construction stops working. The chest section is about 1.24 times the torso section in depth at Y=.64 and 1.20 times at Y=.60. Expected unsupported region: (1 + waist)/(1 + chest) above the band ratio, meaning a larger waist with a smaller chest. Expected 15 of 125 lattice points outside that rule. The rule is computed in the run and must not admit any failing point.

Reported without a limit: the full trunk height profile (each control also changes heights between planes), and the height where arm and trunk solids start to overlap inside the pre-existing shoulder connector zone, which overlaps at neutral. The circumference excludes arms and legs. The mannequin is a union of ellipsoids with visible joins, not a realistic body.

## Execution

Mac: source and syntax only. One standard GitHub-hosted Ubuntu job, numeric logs only: no install, cache, artifact, asset or credential. No limits are tuned after the run.
