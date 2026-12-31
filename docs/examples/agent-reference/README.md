# A clothing-free drawing reference through the CLI

An external drawing assistant can request a fuller waist on the public CC0 B1
static waist profile and obtain an editable Work and a body-only PNG.
The request in this example is `waist_circumference=0.75` on
`nvwa-mpfb-b1-waist-v1`. The actual discovered range is −1 to 1, default 0.
This is a unitless authored shape displacement. Adjacent surfaces may change.
See the [waist profile](../../agents/waist-profile.md) for its meaning and CC0
source provenance.

From the repository root, using Python 3 on macOS or Linux and an existing
native CLI with the `cpu-render` feature:

```sh
nice -n 19 python3 -B docs/examples/agent-reference/reference.py \
  /absolute/path/to/nvwa-cli /absolute/path/to/new-output-directory \
  --waist-circumference 0.75
```

The output directory must be new and its parent must exist. The example reads
the repository's admitted V5 asset manifest and its 31 CC0 payloads only. All
calls run locally and serially. Each call retains its stdout, stderr, exit
status, process identity and timing. On failure, inspect the evidence and
choose a new output directory. For this visible comparison, choose a waist
weight at least 0.01 from zero within the discovered range.

## What the assistant does

1. Create a static Work with `new-character-waist` and discover the actual
   parameter ID, range, character ID, revision, appearance and `cpu_render`
   support. The Work starts with appearance `none`, an empty timeline and
   the neutral diagnostic pose.
2. Use the normal `set_stage` command to save a fixed front view (azimuth 0°,
   elevation 0°, distance 4.2 m, target height 0.95 m, FOV 36°), following the
   [CPU body-reference guide](../../agents/cpu-render.md). Save a separate
   waist edit through `set_parameters` using the discovered revision.
3. Use `save`, then `inspect` in a fresh invocation and `validate` with the
   asset root. Check that the reopened Work differs from the neutral Work only
   in the requested waist value and revision.
4. Render the neutral and reopened Works with the normal `render --mode
   body-reference` at 512 × 512. Check both receipts against the actual Work,
   assets, executable and PNG hashes. Require a single complete body part,
   matching cameras and projection, and changed geometry and pixels. This is a
   single-view application of the existing
   [body-reference matrix script](../../../scripts/render-body-reference.py)
   camera and receipt contract.
5. Exercise a genuine unsupported `waist_width` parameter request using the
   reopened Work and an existing output. Verify the refusal and unchanged
   Work and reference files.

## Outputs

- `saved.nvwa.json` is the reopened, asset-validated editable Work.
- `reference/actual.png` is the final clothing-free, hair-free 2D drawing
  reference. `neutral/actual.png` is the default-waist control at the same view.
- `reference/receipt.json` is the CLI's original completion marker, including
  revision, parameters, fixed camera, geometry, pixel and PNG hashes, and
  executable and source-asset identity. `summary.json` contains both receipts.

The body-reference mode restores clothing-hidden body triangles and excludes
the sportsuit, hair, skin textures and eyes from the image. Its neutral flat
shading is intended for static form review. It does not certify anatomy,
clothing fit, animation, artistic suitability or viewer parity. Keep generated
references local unless their owner chooses to publish them. For more views or
static poses of a saved Work, use the existing body-reference matrix script.
