# Author a work through the offline CLI

The CLI edits portable work files through the same core commands as Studio.
It does not control a running Studio. Authored actions remain authored actions;
choosing and sequencing them does not generate motion.

Build with `cargo build --locked -p nvwa-cli`. Start a work with
`nvwa-cli new assets/character.profile.json work.nvwa.json`, or use an existing
work. Run `nvwa-cli describe-capabilities work.nvwa.json` before authoring.

Discovery preserves the character profile's existing top-level keys and
`editor_retention` response. It adds `document_revision`, `character_id`, and
`cli_contract` with its own `schema_version: 1`. Read profile `parameters` for
supported IDs and inclusive ranges, and `clips` for supported authored actions
and source durations. Read `cli_contract` for entrypoints, executable envelope
shapes, timeline constraints, file/session limits, error recovery, and output
conventions. These additions do not change the portable document schema.

Each `command_examples` entry is an independent shape for the loaded work.
Examples use that work's actual character ID, parameters, timeline and revision.
They are not a ready-made batch. Undo and redo require history created earlier
in the same `apply` invocation. Choose new command IDs and values that express
the requested work. `set_parameters` changes only named values; `set_timeline`
replaces the entire timeline. Timeline duration is wall time. Source pose time
advances at `speed`; profile source durations do not set the wall-time span.
Spans must not overlap. Adjacent spans and gaps are allowed.

### Editing time without changing the intended action

When shortening a span, decide whether later spans keep their absolute starts
or move earlier to stay adjacent. `set_timeline` does not shift them for you.
If the request is ambiguous, state the chosen interpretation. Preserve the
previous Work and save the revision to a new path.

For example, four five-second spans starting at `0, 5, 10, 15` end at 20 seconds.
Shortening the third to four seconds while retaining the last start at 15 leaves
a one-second gap. To make the sequence contiguous and 19 seconds long, change
the last start to 14 as well. In a gap, playback holds the preceding endpoint;
an adjacent timeline does not by itself guarantee a smooth pose transition.

Source coverage is separate from wall time: `duration_seconds * speed` is the
source time advanced during a span, subject to the source clip's endpoint.
For a four-second authored clip, five seconds at speed `0.8` plays it once in
full. After shortening the span to four seconds, speed `1.0` preserves a full
playthrough; retaining `0.8` advances only 3.2 source seconds. Read the actual
source duration from discovery instead of assuming every clip is four seconds.

For finite B1 rehearsal motion, start with the
[headless motion query](../CLI-SUPPORT.md#headless-motion-observation).
Build the CLI with `--features motion-query`. Choose the relevant time window,
read the summary first, and use `--samples` if an interval or boundary needs
more detail. Use `apply` to save a local edit into a new Work, then repeat the
same query. Compare results and check starts, durations, speeds and the final
end time. Validate the saved Work with its assets. After the numbers meet the
motion objective, use [normal playback and visual preview](visual-preview.md)
to judge rhythm, poses and framing.

Save an envelope or array in a JSON file. Run
`nvwa-cli apply input.nvwa.json commands.json output.nvwa.json`.
Each successful nonduplicate command advances revision by one. A later envelope
in a batch must use the revision after preceding envelopes. The full batch must
succeed before the output is saved. Input, command, validation and persistence
failures before successful save leave the input and existing output unchanged
and do not create an absent output. Success emits JSON on stdout with exit
code 0. Handled errors exit with code 1 and emit
`{ "code": "...", "message": "..." }` if stderr is writable. Help emits text.

Saving a file and delivering its response are separate operations. A closed
stdout consumer or another response write error produces `stdout_write` rather
than a panic. A mutating command may already have saved its output, and stdout
may contain a partial response. Inspect the actual output work before retrying
the mutation. Do not infer that exit code 1 means no file was saved. Errors
before response delivery have empty stdout; unavailable stderr cannot carry a
diagnostic. The CLI does not roll back a saved work after transport failure.

After `revision_conflict`, run `inspect` on the actual input file. Reconsider
the intended edit against that state, then build a corrected request. A failed
batch does not persist its earlier commands, even if an error message refers
to a revision reached temporarily within the batch.

Revision checks compare against the document loaded by that invocation. There
is no filesystem compare-and-swap or cross-process lock. Two processes can read
the same revision and overwrite the same output. The CLI does not provide
persistent idempotency. Undo, redo and remembered successful command IDs belong
only to one `apply` invocation; opening a saved work starts a fresh session.
The discovered retention policy describes the bounded editor session.

Run `nvwa-cli validate output.nvwa.json assets` to check the actual referenced
asset's hash and structure. For the original GLB backend, omitting the asset root checks the Work document
only. B1 validation requires the explicit root and authenticates the selected
base descriptor and every raw payload; omitting it returns `asset_root_required`.
`save` validates and reserializes a work without changing its revision. Import the exact saved file into native Studio or Web Studio for
separate rendering and continuing-edit proof.

The [M1.2 adaptive agent evidence](../../experiments/38-agent-cli/REPORT.md)
records a real LLM authoring run. Its raw calls and input/output snapshots are
separate from the synthetic integration tests. `record.py` records one chosen
call at a time and contains no preset or authoring sequence.

## B1 character Work

Create the admitted body and sportsuit without opening a window. Choose a new output path for each Work:

```sh
nvwa-cli new-b1 assets my-character.nvwa.json
nvwa-cli describe-capabilities my-character.nvwa.json
nvwa-cli validate my-character.nvwa.json assets

# Continuous authored rehearsal; same raw assets, distinct backend/profile.
nvwa-cli new-b1-motion assets my-motion.nvwa.json
nvwa-cli describe-capabilities my-motion.nvwa.json
nvwa-cli validate my-motion.nvwa.json assets
```

B1 creation authenticates the exact shipped descriptor and thirteen raw files
before saving. Its two signed appearance values and five fixed diagnostic poses
use the same atomic commands and history rules. Read discovery for command IDs
and examples, including `set_diagnostic_pose`. Static version1 has no timeline.
Motion version2 provides `b1_arm_rehearsal_v1` and `b1_knee_flex_v1`, each four
seconds, through the shared `set_timeline` command. They are authored actions,
not AI-generated actions. A nonempty timeline owns the skeleton even when
paused. `set_diagnostic_pose` atomically clears the timeline; Undo restores it
and the previous diagnostic pose. Old static B1 Works are not upgraded. Apply/save edit the portable Work only; they do not inspect
assets or claim that a renderer has opened it. Native/Web rendering is a
separate check. Schema1/2 GLB Works and schema3 Works upgrade to schema4 when saved; old readers
will reject schema4. Schemas1/2/3 require appearance to be absent and migrate it
to `{"type":"none"}`. Schema4 requires explicit non-null appearance.

## Portable B1 appearance

Use `set_appearance` with the loaded character ID and revision to save the
selection. `none` has exactly `{"type":"none"}`. B1 accepts `b1_cc0` with
the exact schema version, asset set ID and SHA-256 returned by discovery,
and all three required booleans `skin`, `eyes`, `hair`. V1 uses appearance
schema1. The eight-parameter V2 base uses appearance schema2. Work schema4
keeps the original seven required appearance fields. Select any independent
combination with at least one true, or select eyebrows alone on the standard V4
lower-contour appearance. Use `none` for no roles. GLB supports `none`.
The command uses the existing atomic transaction, retry, Undo and Redo rules.
Unknown fields, missing/null values, duplicate keys, changed identities and
unsupported backends reject without saving the batch.

For a V4 lower-contour Work (backend schema 5), either shipped V4 set
(short01 or short04) accepts the optional `iris_srgb` field with `eyes: true`.
Supply exactly three integers from 0 to 255 in red, green, blue order, for
example `"iris_srgb":[36,124,88]`. Omit the field in a replacement appearance
to restore the original brown texture. Explicit `null` is invalid. The V4
running backend (schema 6) uses the same sets and rejects iris color.
Older strict readers can open the original seven-field appearance. They
reject a Work that contains `iris_srgb`. Studio preserves the color on skin
or hairstyle edits and clears it when eyes are disabled.

Read `set_appearance.iris_srgb.compatible_asset_set_ids` in discovery for the
eligible sets on the loaded backend. An empty list means iris color is
unavailable. Read `set_appearance.current` for the saved selection and color.

The standard V4 lower-contour appearance (short04, backend schema 5) also
supports the fixed bilateral `eyebrow001` mesh. Add the `eyebrows` field
to that appearance in a `set_appearance` command.

```json
{"eyebrows": {"shape": 100, "tone": 100}}
```

Both fields require integers from 0 through 100. Shape goes from the original
fitted outline to a straighter outline. Tone goes from the original texture
to cool gray. The controls are independent. Values of zero still select
visible brows. Omit `eyebrows` in a replacement appearance to remove them.
When all three boolean roles are off, use `{"type":"none"}` to clear the final
role. You can combine brows with `iris_srgb` when eyes are on.

Discovery lists supported sets in
`cli_contract.set_appearance.eyebrows.compatible_asset_set_ids`. An empty
list means this backend has no eyebrow fitting. Short01 and the running
backend reject this field. Older strict readers reject Works containing it.

`apply` and `save` edit portable metadata. `validate work.json asset_root`
authenticates the fixed body asset and, when appearance is selected, its
descriptor and every appearance payload, including unselected roles. Legacy
sets have thirteen payloads; short01 has fourteen, including full original
package metadata. With eyebrows selected, validation also authenticates all
four fixed eyebrow files under the same appearance size limits.
These commands do not establish rendered appearance readiness.

`set_appearance.compatible_sets` contains complete, typed appearance objects
that can be copied into a `set_appearance` envelope. Its role flags are all
true as selectable defaults; they do not describe the current Work. Read
`current` for the actual selection. V1 lists its existing short04 set. V2 lists
its existing short04 set and `mpfb-b1-cc0-appearance-v2-short01-v1`. Unsupported
backends list no sets. The existing `schema_version`, `asset_set_id` and
`asset_set_sha256` fields keep their base-default meaning, so old examples
continue to select short04. Selecting short01 is explicit; saving old Works
does not upgrade their appearance. `works/b1-short01.nvwa.json` in the standalone
package (or `examples/b1-short01.nvwa.json` in the checkout) demonstrates the
V2 selection with the existing authored timeline and stage.

For use outside the source checkout, the complete standalone package provides
an `assets/` root with all three admitted B1 bases and all five appearance sets. Set an
absolute root explicitly; do not substitute Studio's or the Web export's
rendering asset directory, which omits filesystem appearance payloads.
See `README.md` in the extracted standalone package for offline usage and
distribution limits, or `docs/CLI-STANDALONE.md` in the source checkout.


### Explicit cheek fullness character

`nvwa-cli new-character-contour <asset-root> contour.nvwa.json` creates the versioned nine-parameter character. `cheek_fullness` ranges from `-1`
(less full cheeks) to `1` (fuller cheeks), with default `0`. It changes both cheeks
using the original left and right MPFB cheek-volume endpoints. Nearby surfaces
can change. This control does not promise mouth or nose isolation.

The new Work uses backend version4, profile `nvwa-mpfb-b1-motion-v3`, and the V3
base. Both short04 and short01 remain explicit compatible appearance choices.
Read discovery for their exact V3 identities. `new-character` still creates the
previous eight-parameter Work. Opening or saving an old Work never adds the new
control. Creation retains the four-second looping rehearsal and no appearance;
use shared commands to author a finite sequence and select appearance.

`examples/b1-contour.nvwa.json` has a finite eight-second authored sequence,
short01, and cheek fullness `0.35`. It is an authoring example, not motion-quality
acceptance. This control does not generate or validate motion. Existing clothing, motion,
and hair quality limits remain.

## 下半脸轮廓方正度（显式十参数人物）

用 `nvwa-cli new-character-lower-contour <asset-root> lower.nvwa.json` 创建新版本。
它保留已有九个参数，并增加 `lower_face_squareness`，合法范围为有限的
`[0,1]`，默认0。普通 `new-character` 仍创建八参数人物，
`new-character-contour` 仍创建九参数脸颊人物。打开旧 Work 不会自动升级。

这个参数的目标是让下半脸轮廓更方正、下颌转角更明显。0不增加此形变，1使用
完整的原始 `chin-bones-incr` 源端点，分数值按比例混合该位移。它不是下颌骨
横向宽度或方正度测量，也不保证相等数值间隔有相等视觉效果。邻近的高度、
深度和下颌到颈部过渡可以变化。不能承诺嘴、鼻或其他区域完全不动。

先运行 `describe-capabilities lower.nvwa.json` 查看实际版本、范围、默认值和
外观选项，再用共享 `set_parameters` 命令编辑。负值和大于1的值会拒绝；不会
夹到合法范围，也不会反向使用正端点。保留的 `chin-bones-decr` 数据只用于既有
成对加载和认证，不是可用的负向创作能力，其源参考 HOLD 保留。

每次创作都要查看普通画面，检查嘴、鼻、中央下巴、下脸颊、下颌转角和颈部过渡。
源参考不代替实际产品的插值、附件、动作或质量验收。保持同一相机、姿态、时间、
灯光和外观后比较。出现新增折痕、夹点、跳变或与目标不符的整体变化时停止，
不要调整镜头、越界放大、改端点或自动缩小公开范围来寻找通过。

此版本仍使用 Work schema4，支持既有撤销／重做、Open／Save 和 Web→CLI→Web
交换，两个既有发型采用新的精确素材绑定。保存后用 `validate <work> <asset-root>`
和重新加载核对身份与参数。CLI 编辑和保存元数据本身不证明实际画面或拟合通过。


## Optional CPU silhouette export

The opt-in `cpu-render` CLI feature exports a static eight-parameter Work using
the production CPU body/garment meshes and saved perspective camera, without a
browser or GPU adapter. Read [the supported scope, command and output contract](cpu-render.md).

On macOS, ordinary PNG export writes and syncs the receipt in a private staging
directory before publication by an exclusive rename or hard link. If both
operations explicitly report that they are unsupported (including the previously
observed macOS exFAT case), the exporter retains the original exclusive-create
receipt writer. That compatibility path and other operating systems may leave
an incomplete final receipt after a write failure. Collisions and other
publication errors do not select the compatibility path. An interrupted or
uncertain publication may leave the private staging directory behind; future
exports do not reclaim it. This concerns complete-file visibility, not
power-loss durability.
This is a silhouette reference mode, not appearance/PBR or motion acceptance.

For an already-valid built-in B1 V2 (`nvwa-mpfb-b1-motion-v2`) Work with a saved
`reference_motion` and `appearance: none`, opt-in `--mode body-reference --seconds <t>`
samples one exact paused frame through the production rig and skin evaluator without
clamping. Omitting `--seconds` retains the existing static diagnostic-pose contract and
refuses non-empty timelines. `--seconds` requires `--mode body-reference`, a finite time
within `0..=duration_seconds`, and rejects before output creation on static, authored-clip,
non-V2, or appearance-bearing Works. Both `describe-capabilities`
(`cpu_render.reference_motion_seconds.duration_seconds`) and CLI boundary checks derive
one authoritative public decimal endpoint from the saved Work JSON (`SceneDocument::to_json`),
comparing parsed CLI `f64` against that saved endpoint (so saved endpoints such as `3.1`,
`3.2`, or `3.0039062` round-trip while `f64`-distinguishable overshoots such as `3.10000001`,
`3.20000001`, `3.200000047683716`, or `3.0039063` reject without clamping), then parse
effective `f32` time directly from the CLI string to match `reference-pose`. The opted-in
receipt records `pose_source: "sampled_reference_motion"`, `requested_seconds` (exact CLI
`f64`), `seconds`/`effective_seconds` and `evaluated_reference_pose` (same typed `f32` JSON
representation as `reference-pose`), and `clip_id`, with no chair/contact or motion-quality
claim.

For gray body-reference exports with no deliberately chosen camera, use the
distinguishable `render-body-reference <work.json> --assets <root> --output <new-directory>`
route (advertised under `describe-capabilities.cpu_render.body_reference_framing`), which
defaults to generic perspective framing (`--framing fit-body`, also opt-in on
`render --mode body-reference --framing fit-body`). It reuses the posed body geometry and
saved viewing orientation/FOV to target ~85% projected body height with horizontal
centering, edge margins, and complete head/feet; wide limb spans in narrow aspect ratios
reduce height first to remain uncropped and report `framing.achieved_height_fraction` and
`framing.width_limited` in the receipt. Because Work schema 4 `stage.camera` has no
explicit-vs-default provenance bit, framing is selected strictly by CLI route/flag
provenance (never by `StageCamera::full_body()` value equality): bare
`render --mode body-reference` preserves the saved camera and old receipts, and passing
`--framing saved` on either route matches it identically while keeping the input Work
immutable. `--framing fit-body` is rejected on silhouette mode.

### Optional authored fixture GLB export

Build the CLI with both `cpu-render,motion-query` features to enable
`export-fixture-glb <work.json> --assets <root> --output <new-directory>`.
Discovery reports `static_fixture_glb.current_work_supported` for the saved
Work metadata. Export also verifies the asset bytes and evaluated geometry.
The only admitted character is the original built-in CC0 authored humanoid
(`assets/character.profile.json`), with the exact profile and GLB hash.
The four saved morph parameters are baked into its rest geometry. Use unit
scale, appearance none, no reference motion or diagnostic pose, and an empty
timeline. A new fixture Work has an authored timeline. To export rest,
explicitly apply `{"type":"set_timeline","clips":[]}` to a separate saved Work
using the ordinary command envelope. A nonempty timeline is refused.

The new directory contains `character.glb`, and the CLI responds with a receipt
including the Work, asset and GLB hashes. It exports nine indexed character
meshes in evaluated world metres with identity nodes, a single opaque rough
nonmetallic double-sided neutral gray material, and POSITION plus triangle
indices. The stage, normals, UVs, textures, original materials, rig, morph
streams and animations are excluded. Existing output directories are refused.
On macOS and Linux, the exporter writes the complete bundle in a private
sibling staging directory before publishing it with a no-replace directory
rename. If interrupted before publication, the requested destination remains
available for retry. An interrupted process can leave its private staging
directory behind; later exports do not reclaim it. A filesystem without the
no-replace operation returns an error. Other source build targets retain the
prior publication protocol and remain unverified.
