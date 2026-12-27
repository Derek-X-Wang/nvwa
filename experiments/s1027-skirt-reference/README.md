# S1027 reference skirt diagnostic

A diagnostic of `helper-skirt`, a CC0 mapping helper already inside the public
V15 `base.obj`. It is not an approved garment. The sportsuit result
(`dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7`, run
[52030678601](https://github.com/Derek-X-Wang/nvwa/actions/runs/52030678601))
and all earlier failures stand. No source point, face or solver line changes.

## Stage 1: static reference gate, frozen before its run

Body: V15 at `c5b34ab`, fixed rest pose, zero parameters, growing by the same
frozen preset (waist 0.3, bust 0.2, hip depth 0.2). Skirt faces are the source
quads with their source fan split. Two inputs are kept separate:

- **mapped skirt**: moved by the skirt rows already in those V15 targets, at the
  same weight as the body;
- **raw skirt**: the default skirt left exactly where it is while the body grows.

Eleven evenly spaced weights are checked for crossings, self crossings and the
smallest triangle gap against the solver's 2.25 mm contact skin. The inside
test runs at weights 0, 0.5 and 1.

The gate clears only if all of these hold:

1. Points 18002-18721 and faces match the earlier run; two open rings of 36,
   consistent outward winding; hips and legs inside every ring, arms outside
   (1% of section points allowed because the rings are not flat).
2. The mapped skirt has no crossing, self crossing or inside point at any sample.
3. One throwaway step of the unedited pinned cloth solver, with the raw skirt
   as data and only the 36 top points held, stays finite, uncrossed, unflipped
   and under the 1.35 stretch limit. Contact pushes on that step are reported,
   not corrected.

A raw-skirt crossing with the grown body is a reported result, not a gate: it
says a motionless skirt would be overlapped, not that a moving one must fail.
If the gate clears, one dynamic trial is written down separately before it runs.
