# S974 round two selection

Physics source `e12d69dfe29604fc0399df6098939ccc5816bd43`, [hosted run 51948793351](https://github.com/Derek-X-Wang/nvwa/actions/runs/51948793351). Original controls passed. Round one was rejected and is retained in ROUND1.md. Round two accepted only the combination of the corrected armhole and knit preset. Rejection of isolated factors remains part of the final disposition check.

## Identical conditions

All four cases use the original body, 6 model-unit gravity, 1/120 s timestep, free unit-mass particles, the original collision solver and damping, no friction/pins, and the same stationary initial cloth release. At tick 300 (2.5 s) the 30° yaw begins, ending at 540 (4.5 s), then settles to 660 (5.5 s). The right arm moves from 32° to 75° over 2 s (660–900), with a 1.5 s hold through 1080. All cases lower to 32° over 1080–1320 and recover through 1500 (12.5 s). The left arm stays at 32°. Geometry audits include the 251 states every 6 ticks, with shared phase endpoints counted in both adjoining phases. Maximum extension includes **every** tick.

The candidate raises and curves the underarm seam by .13–.148, tapers inward by up to 6.8%, and raises the adjacent side seam by .07. The cuff is .58 along the arm with elliptical radii .24 across and .26 in depth. Neck, hem, topology, mass distribution, body proportions and baseline material are maintained. Knit changes stretch compliance from .015 to .075 and bend compliance from 5 to 12. The new comparison renderer has a subtle rest-coordinate stitch appearance for knit only, with the original color and fixed camera. Texture is purely visual. No physical parameters are changed for the rendering.

## Four-way outcome

| Case | 75° hem rise | Peak hem rise | Maximum extension | Static / turn / raise / return | Neck / recovery | Adopt |
|---|---:|---:|---:|---|---|---|
| baseline | 0.2461872 | 0.2677043 | 32.877% | P/P/P/P | F/P | NO |
| armhole | 0.1262860 | 0.1313848 | 21.473% | P/P/P/P | P/P | NO |
| knit | 0.2256131 | 0.2420003 | 37.236% | P/P/F/P | F/P | NO |
| combined | 0.1096671 | 0.1145949 | 23.692% | P/P/P/P | P/P | YES |

The combined case reduces settled rise by 55.45% and peak rise by 57.19%. Armhole-only misses the .1231 hold limit by .003186. Knit-only fails the 35% extension limit at tick 840 and misses the fit goals. All four settle in all four phases and have zero detected vertex/edge/face crossings and zero transverse, coplanar or boundary nonincident cloth crossings at their checked states.

## Clearance and settling by phase

Clearances in model units. Body entries are rigorous ellipsoid-affine lower bounds, capped at .025. Self clearance is the existing nonincident cloth test capped at .025. There is no claim of continuous-time collision absence.

| Case | Phase | Body vertex / edge / face clearance | Self clearance | Max extension (every tick) | Quiet COM drift | Quiet peak mean speed |
|---|---|---|---:|---:|---:|---:|
| baseline | static | 0.0090000 / 0.0089999 / 0.0089954 | 0.0090000 | 8.672% | 0.0001247 | 0.0030028 |
| baseline | turn | 0.0092384 / 0.0089999 / 0.0089980 | 0.0090000 | 5.492% | 0.0000629 | 0.0139790 |
| baseline | raise | 0.0090000 / 0.0089966 / 0.0089901 | 0.0081067 | 32.877% | 0.0012618 | 0.0125499 |
| baseline | return | 0.0090000 / 0.0089972 / 0.0089823 | 0.0086436 | 17.416% | 0.0007729 | 0.0070322 |
| armhole | static | 0.0090000 / 0.0089999 / 0.0089956 | 0.0085536 | 8.415% | 0.0007237 | 0.0053932 |
| armhole | turn | 0.0090000 / 0.0089999 / 0.0089975 | 0.0090000 | 6.797% | 0.0012410 | 0.0166527 |
| armhole | raise | 0.0090000 / 0.0089976 / 0.0089935 | 0.0085100 | 21.473% | 0.0008071 | 0.0076149 |
| armhole | return | 0.0090000 / 0.0089996 / 0.0089948 | 0.0085472 | 20.776% | 0.0000510 | 0.0032720 |
| knit | static | 0.0090000 / 0.0089999 / 0.0089968 | 0.0090000 | 9.118% | 0.0000517 | 0.0008546 |
| knit | turn | 0.0092066 / 0.0089999 / 0.0089986 | 0.0090000 | 5.801% | 0.0001879 | 0.0138693 |
| knit | raise | 0.0090000 / 0.0089928 / 0.0089888 | 0.0080577 | 37.236% | 0.0057009 | 0.0239262 |
| knit | return | 0.0090000 / 0.0089949 / 0.0089839 | 0.0083742 | 23.231% | 0.0006046 | 0.0156999 |
| combined | static | 0.0090000 / 0.0089999 / 0.0089970 | 0.0085536 | 8.877% | 0.0003677 | 0.0023844 |
| combined | turn | 0.0090000 / 0.0089999 / 0.0089968 | 0.0090000 | 7.668% | 0.0014247 | 0.0188616 |
| combined | raise | 0.0090000 / 0.0089992 / 0.0089970 | 0.0086280 | 23.692% | 0.0001683 | 0.0045172 |
| combined | return | 0.0090000 / 0.0089999 / 0.0089971 | 0.0088448 | 23.194% | 0.0000852 | 0.0024944 |

## Neckline per side and tilt

Each side uses the same fixed rest-boundary vertices, measured in the turning body frame about root Y=.94. Root proximity counts edges in the root band with neck or upper-chest conservative clearance <= .025. Peak norms and peak tilt changes cover all sampled lift/hold states. Signed tilt Y is right minus left.

| Case | Pre-lift relative root Y L/R | Hold root Y L/R | Hold displacement L/R (XYZ) | Near root edges L/R pre → hold | Hold tilt Y / degrees (pre → hold °) | Peak displacement norms L/R | Peak tilt change Y |
|---|---|---|---|---|---|---|---|
| baseline | -0.0172056 / -0.0171584 | 0.0994550 / 0.1557096 | (-0.0307492, 0.1166606, 0.0047356) / (-0.0881911, 0.1728680, 0.0022402) | 12/12 → 0/0 | 0.0562546 / 13.30° (0.01° → 13.30°) | 0.1638892 / 0.1974233 | 0.0861147 |
| armhole | -0.0310603 / -0.0133673 | 0.0084942 / 0.0915041 | (-0.0064331, 0.0395545, -0.0024551) / (-0.0437758, 0.1048714, 0.0033168) | 12/12 → 9/8 | 0.0830099 / 17.95° (3.45° → 17.95°) | 0.0469040 / 0.1157929 | 0.0668804 |
| knit | -0.0207259 / -0.0226221 | 0.0364486 / 0.0824973 | (-0.0253677, 0.0571745, 0.0309357) / (-0.0883145, 0.1051194, 0.0038834) | 12/12 → 7/12 | 0.0460487 / 11.10° (-0.37° → 11.10°) | 0.0878807 / 0.1848694 | 0.1000571 |
| combined | -0.0362438 / -0.0164011 | -0.0049431 / 0.0827785 | (-0.0221677, 0.0313007, -0.0008498) / (-0.0425598, 0.0991796, 0.0015124) | 12/12 → 9/8 | 0.0877216 / 17.75° (3.85° → 17.75°) | 0.0388856 / 0.1096272 | 0.0707284 |

The candidate's neckline meets the preregistered per-side displacement, root-contact and vertical tilt-change limits. It still tilts at the 75° hold (17.75° versus baseline 13.30°), with pre-lift lateral asymmetry. The original collar rises away from the root and loses the measured contact on both sides; the candidate preserves 9/8 qualifying edges, with .009/.009 lower-bound clearance. These are geometry proximity indicators, not direct friction or pressure measurements.

## Return and sliding

| Case | Hem | COM | Neck L/R | Cuff R/L |
|---|---:|---:|---|---|
| baseline | 0.0091175 | 0.0038124 | 0.0145115 / 0.0142093 | 0.0126333 / 0.0116711 |
| armhole | 0.0028322 | 0.0006215 | 0.0011079 / 0.0010275 | 0.0050315 / 0.0055691 |
| knit | 0.0264982 | 0.0095169 | 0.0408534 / 0.0410915 | 0.0325892 / 0.0349923 |
| combined | 0.0042428 | 0.0010376 | 0.0012796 / 0.0008224 | 0.0046482 / 0.0010891 |

The candidate improves all return displacements relative to the baseline. Cuff axial positions along each arm at pre-lift, lift end, hold end and return end are logged as part of RESULT; the combined right cuff shifts inward with lifting and returns to its pre-lift axial position after lowering. No retention/settling failures. No body changes, applied pins, friction or adhesives. Full per-side vectors, endpoint solid diagnostics and cuff centroids are in the hosted scalar logs. The check does not prove absence of binding under arbitrary motion or continuous-time collision freedom.

## Privacy and scope audit

Only procedural project source, experiment documentation, and a workflow limited to the exact isolated branch are included in the delta. Both hosted checks use ordinary GitHub-hosted Ubuntu and a preinstalled headless browser. Source SHA assertions and logs only; no uploaded screenshots, meshes, data, caches or artifacts. Browser pixels are examined in process memory; the self-contained HTML is created in an isolated temporary directory in hosted acceptance. The bundle has a network-denying CSP and no external dependencies. The original procedural cloth controls and original browser are retained. The public commit uses the repository's existing noreply identity. The local HTML is generated only after hosted verification. No default branch/production changes or body resizing.
