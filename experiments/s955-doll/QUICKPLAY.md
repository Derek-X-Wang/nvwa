# S974 precomputed replay

Baseline is the public S955 source
`19209eb573d3b7310a378a69af053bd15bcf6aaa`. The original `replay.html`,
`bundle.py`, solver and staged audit remain available. The shared viewer uses
the original incremental replay on that page. The quick bundle supplies a
validated complete replay to the same viewer and uses the exact analytic
body-pose formulas, without loading the cloth physics or staged audit scripts.

## Generate the presentation

After hosted validation and assignment of the local presentation slot, run
from the exact clean accepted checkout, with the output path outside the
repository and currently absent.

```sh
python3 -B experiments/s955-doll/quick_bundle.py /absolute/path/s974-quickplay.html "$(git rev-parse HEAD)"
```

The command verifies the SHA and committed bytes of every replay input,
runs the existing staged audit once, and writes a single complete HTML file
only after all three stages pass. It also checks the JSON representation
against the original solver samples. The command reports generation time,
payload/file byte counts, stage completion and coordinate errors as scalar
metrics. Open the file directly in Chrome at a `file://` URL, with no local
server or internet. Play, pause, scrub, and replay the nine-second trajectory.
The original live-generation entry remains `bundle.py OUTPUT SOURCE_SHA`.

## Representation and failure behavior

Schema 1 is a deterministic, UTF-8 JSON payload. It contains the source
commit SHA, a SHA-256 fingerprint of named exact source inputs, seconds per
tick, sample interval, ordered stages, display topology (faces, seam edges,
neck/hem/cuff rings), every sampled binary64 cloth position array and audit
metric, and each original stage summary. It contains no timestamps from the
generation machine. The envelope records those source identities and the
SHA-256 of the exact payload bytes. Identical source and deterministic physics
on the same JS engine produce identical bytes.

The baseline uses 120 physics ticks/second, a sample every 6 ticks, and
181 frames including tick zero. Static ends at tick 300 (2.50 s), turn at
660 (5.50 s), arm raise and end hold at 1080 (9.00 s). The body remains
analytic at fractional ticks, exactly as in the original viewer, with the
same camera, normals, colors, topology and piecewise-linear cloth
interpolation. No additional interpolation or quantization is introduced.
JSON decimal conversion retains binary64 numerical values (signed zero has
no numerical difference). The bake checks every coordinate and 25%, 50% and
75% of every interval, with zero maximum absolute error required. Those
checks do not measure the original simulation between its sampled frames.

The payload is text, so size depends on the garment and coordinate values.
For this baseline it holds 181 position arrays and their associated audit
records, plus one shared topology. `dataBytes` and `QUICK_FILE_BYTES` in the
hosted run are the actual uncompressed byte counts, without transferring
the file. No generated file belongs in git.

Playback verifies the envelope, checksum, schema version, matching source
identity, topology bounds, ordered samples/time base, and complete passing
stage summaries before enabling Play. Missing, corrupt, stale or unsupported
data stops with a visible rejection and disabled transport. Regenerate from
the matching accepted source. The envelope protects against corruption and
accidental mismatches. It is not a signature for an untrusted file.
No automatic solver fallback exists in the quick file. A failed physical
stage prevents file generation.

## Hosted acceptance

The isolated quickplay branch check uses a standard Linux hosted runner and
preinstalled Chrome/ChromeDriver with a fresh profile. It builds the local
file in temporary storage, opens the actual file URL, and checks first
nonblank canvas and enabled Play within three seconds from navigation.
It verifies real Play through the static, turn, arm raise and end hold
windows separately from the cold-open measurement. The original baseline
reference comes from the exact public commit. Comparison is in memory;
only numerical receipt metrics and stage/status results are emitted.
No generated replay, image, profile, cache or other artifact is uploaded.

The same schema and generation entry can be used for a later accepted
garment using the same staged audit interface. Changes to the underlying
body kinematics or stages must retain the matching source binding and pass
a new baseline comparison. A changed capture format requires a schema
version change.
