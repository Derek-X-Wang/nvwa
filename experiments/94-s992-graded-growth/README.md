# S992 isolated graded lower growth

One candidate on a separate branch from the exact accepted physics
`5093c044706b912992eeed5566264223441fa540`. Its control is the
[paired run 51965684695](https://github.com/Derek-X-Wang/nvwa/actions/runs/51965684695).
The failed S992 remesh/spring/shear candidate
`63f22a719f99bd34718a99f3d8913df5283c1e22` / [51976474172](https://github.com/Derek-X-Wang/nvwa/actions/runs/51976474172)
remains NO-ADOPT, and the independently passing shading-only
`852d68d` / [51977878288](https://github.com/Derek-X-Wang/nvwa/actions/runs/51977878288)
remains unchanged. Neither is a source of new physics parameters.

## Preregistered field

Keep the exact six-cell half-domes, lower fixed patch, wall-normal backing,
upper passive tangent spring 5, shear stiffness lower 200/upper 15,
bulk stiffness 6400, integration, eight sweeps, contact projection,
schedule, hold/recovery and acceptance gates of the 5093c04 control.
The only change inside the step is the lower tet's target elastic growth
metric. Source-pin checks restore this one change and the relative geometry
import to verify the rest of the step byte for byte.

Let x_i be normalized vertical rest coordinate of each of the four tet
nodes, and z be their mean normalized rest depth. Define
S(t) = u²(3−2u), where u is t clamped to [0,1].
The single, fixed amplitude is .18 and the weight is

```
w = S((z - .20) / .50) * product_i S((.65 - x_i) / .55)
delta = .18 * w
growth exponents = (.44, .28 - delta, .28 + delta)
```

The smooth material taper is prescribed before the run, with no adaptive
selection. It directs lateral expansion toward the free front. The
vertical target exponent is unchanged everywhere; every tet with a vertex
in the rest contact crown (x_i >= .65) and every tet touching the fixed
attachment has exactly the reference exponents. Upper target remains one.
Every local product of growth factors equals the same volumetric target,
so the integrated target volume is comparable. The preflight reports the
modified and protected volume fractions, weighted and maximum depth
exponents and determinant error. No other profile or amplitude is evaluated.

## Metrics and acceptance

Use the same balance definitions and gates as the previous bounded S992
trial: lower absolute gains in maximum Z (front) and maximum X (crown)
normalized by rest depth .85 and height 2, plus full height expansion.
Prespecified comparable gains are positive with normalized front/up in
[2/3,1.75] and absolute front/up in [.5,2]. The historical control is
front .364093783023725 (42.8346%) and upward .7703537050694328 (38.5177%).
The near-contact band is .002, with required projected coverage >=6%
(old 3.4358%) and matched material patch sag reduction >=60%
(old 57.5196%). Retain original local bending/normal dispersion gates.
Also report broad rest-defined underside patch shape compared with the
same material region in the contact-off endpoint to separate shape from
translation, requiring positive plane sag and normal dispersion reductions.
Report upper free cap, displacement, lift, contact-off null, actual lower
volume, hold drift and speed, sampled crossing, determinants, wall and
anchor, volume error and recovery. All physical gates must pass before
a subsequent renderer task is warranted. A failed gate terminates this
bounded comparison with its numeric result.

Only one branch-scoped standard Ubuntu job with preinstalled Node executes
the paired procedural scenes and original negative controls. No package,
installation, asset, artifact, Mac compute or parameter sweep.
