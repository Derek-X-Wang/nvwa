# S992① bounded wall balance

This synthetic-only experiment starts from slider source
`44beb4b23568127c0550013433bdbe42cff70d7e` and the paired physics reference
`5093c044706b912992eeed5566264223441fa540`. The control files are unchanged
and their physics and slider blobs are checked before hosted execution.
The preceding physical [run 51965684695](https://github.com/Derek-X-Wang/nvwa/actions/runs/51965684695)
and slider [run 51968230153](https://github.com/Derek-X-Wang/nvwa/actions/runs/51968230153)
remain the control. A known-path search for the requested KB skill found no
installed copy; the owner authorized proceeding with these two references.

## Single candidate

The world X axis is upward, Y is lateral and Z is wall-normal/front.
The growth metric changes from (.44,.28,.28) to (.38,.28,.34), preserving
the exact volumetric target. The upper stays at target one. Its passive
backing spring changes from 5 to 7.5 per unit rest area and its shear
stiffness from 15 to 12, to increase compression at the interface while
retaining passive recovery. The lower shear stiffness, bulk stiffness,
geometry dimensions, fixed patch rule, zero-normal backing, contact solver,
integration, ramp, hold and release schedule remain as in the reference.
The mesh is generated procedurally at eight cells per cube axis versus six.
This increases actual physical surface resolution, with no visual-only change
to the silhouette. No alternate parameters or sweep are authorized.

Measure lower front increase as maximum Z minus its rest maximum Z; upward
increase as maximum X minus its rest maximum X. Divide the two by rest depth
(.85) and full rest height (2) respectively. Report both absolute changes,
both fractions, their ratios, and full height change. Prespecified
comparability requires positive gains, normalized front/up in [2/3,1.75],
and absolute front/up in [.5,2]. The old control had front .364093783
(42.8346%), up .770353705 (38.5177%), and full height increase 53.5644%.
The absolute front/up ratio was .473.

The same .002 near-gap material patch definition is used. Require projected
coverage at least 6% (old 3.4358%) and patch-plane sag reduction at least 60%
(old 57.5196%), together with the old bending/normal gates. The rest-defined
downward region (rest face outward normal X <= -.5) is evaluated on identical
material faces in the contact-on and contact-off endpoints. Report its plane
RMS, normal and dihedral dispersion and reductions, requiring positive plane
RMS and normal dispersion reductions. These measures are invariant to
translation. Report upper material centroid lift separately, retaining the
>=25% gate. Retain all old paired trajectory, contact-off null, gap, self
and body crossing, determinant, volume, settling and recovery gates.

## Hosted slider acceptance

Only after the paired candidate passes, use the existing nine-size
continuation, reverse/recovery, bounded clearance and midpoint refinement.
The triangles displayed by WebGL are the physical boundary triangles at
the finer resolution. Smooth shading changes normals only. Audit the actual
Float32 reconstructed nodes and mesh at 129 evenly spaced fractions per
interval, plus off-grid targets and reverse reconstruction. The continuous
tet determinant and volume bounds from S986 are retained. The crossing and
directional gap checks remain sampled. The padded displayed endpoint must
retain the new surface and balance gates and is logged separately. The
in-memory HTML embeds the exact shared interpolation source and track.
The package remains <=512 KiB, uses solid colors and both fixed views, and
checks first visible and reload within 3 seconds in preinstalled offline
Chromium. The browser verifies both colors at the endpoint in both views
and checksum equality for arbitrary stops and reversal. No pixels, artifacts,
packages, new dependencies, or external resources are exported.

The private package source is available for a later explicitly authorized
Mac presentation slot. No local generation or UI acceptance belongs to this
task. The hosted evidence alone cannot establish subjective visual quality
or Mac startup time.
