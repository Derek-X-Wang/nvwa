# A public CC0 drawing reference through the CLI

An external drawing assistant can request broader shoulders on the built-in
`nvwa-original-humanoid-v1` fixture, preserve the editable Work, and obtain a
neutral gray 3D reference. The request in this example is `shoulder_width=0.75`,
a unitless authored morph weight. The fixture has four discoverable controls
in the inclusive range 0–1.

From the repository root, using Python 3 on macOS or Linux and an existing
native CLI built with `cpu-render,motion-query`:

```sh
nice -n 19 python3 -B docs/examples/agent-reference/reference.py \
  /absolute/path/to/nvwa-cli /absolute/path/to/new-output-directory \
  --shoulder-width 0.75
```

The output directory must be new and its parent must exist. The example reads
only the repository's built-in fixture profile and GLB. All calls run locally
and serially. The CLI's stdout, stderr, exit status, process identity and timing
are retained separately for each call. On failure, inspect the evidence and
choose a new output directory for another run.

## What the assistant does

1. Create a Work with `new` and read `describe-capabilities`. Confirm the
   parameter ID, range, character ID, current revision and GLB support. A new
   Work has an authored timeline, so the fixture exporter initially refuses it.
2. Save a separate rest Work with `apply` and `set_timeline` (empty clips).
   Export a default reference for comparison. Apply the requested shoulder
   weight as a new revision using `set_parameters`.
3. Use `save`, then `inspect` in a fresh invocation and `validate` with the
   asset root. Check revision, saved weight and unchanged other controls.
4. Read discovery again, then use `export-fixture-glb` on the reopened Work.
   Check its receipt against the actual Work, asset and GLB hashes, and check
   that the GLB declares a neutral gray material. The example confirms a
   changed GLB relative to the default for a non-default morph weight.
5. Exercise actual refusals for an occupied output, a timeline-bearing Work,
   the unsupported `waist_width` control and fixture PNG rendering. Check
   protected input/output bytes and verify that refused new output paths
   remain absent.

## Outputs

- `saved.nvwa.json` is the reopened, asset-validated editable Work.
- `reference/character.glb` is the baked neutral gray reference (nine meshes,
  24,736 vertices, 48,020 triangles on the shipped fixture). A drawing tool
  with GLB support can choose its own viewpoint.
- `reference.stdout` is the CLI's original JSON response, including the
  receipt. `summary.json` collects the receipt and comparison hash. The
  receipt identifies revision, parameters, Work/asset/GLB hashes, world-metre
  coordinates and the static time of zero.

This fixture includes its authored clothing surfaces. The reference is a
static rest mesh with a plain gray material. It contains no rig, animation,
textures, normals or scene lighting. The separate `render --mode body-reference`
PNG command requires an admitted B1 profile; discovery and the real refusal
demonstrate that it is unavailable for this fixture. Import/viewing and
artistic suitability remain separate checks. See the
[CLI authoring guide](../../agents/cli-authoring.md) for the revision, response
and export contracts.
