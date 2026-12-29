//! Numeric observation of authenticated B1 motion without a render app.
use bevy::{asset::AssetMetaCheck, prelude::*, time::TimeUpdateStrategy};
use nvwa_core::{CoreError, SceneDocument, appearance_sha256};
use nvwa_runtime::{
    B1ContactHand, EditorState, NvwaRuntimePlugin, Playback, RuntimeStatus, StartupDocumentPolicy,
    b1_foot_clearance, b1_running_index_position, b1_running_observation, register_b1_asset_source,
};
use serde_json::{Value, json};
use std::{
    path::Path,
    time::{Duration, Instant},
};

const MAX_SAMPLES: usize = 201;
const NEAR_CM: f64 = 0.5;
const BELOW_CM: f64 = -0.05;
const JUMP_CM: f64 = 0.5;

struct Frame {
    seconds: f32,
    clip: String,
    feet: [f64; 2],
    geometry: Value,
}

fn headless_app(root: &str, work: SceneDocument) -> Result<App, String> {
    let root = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    if !root.is_dir() {
        return Err("Asset root must be a directory".into());
    }
    open_headless_app(
        App::new(),
        AssetPlugin {
            file_path: root.to_str().ok_or("Asset root must be UTF-8")?.into(),
            meta_check: AssetMetaCheck::Never,
            ..default()
        },
        work,
    )
}

fn open_headless_app(
    mut app: App,
    assets: AssetPlugin,
    work: SceneDocument,
) -> Result<App, String> {
    register_b1_asset_source(&mut app);
    app.add_plugins((
        MinimalPlugins,
        assets,
        bevy::transform::TransformPlugin,
        bevy::world_serialization::WorldSerializationPlugin,
        bevy::scene::ScenePlugin,
        bevy::mesh::MeshPlugin,
        bevy::image::ImagePlugin::default(),
        bevy::animation::AnimationPlugin,
        bevy::gltf::GltfPlugin::default(),
    ))
    .init_asset::<StandardMaterial>()
    .insert_resource(StartupDocumentPolicy::WaitForOpen)
    .add_plugins(NvwaRuntimePlugin);
    if !work.profile.backend.is_b1_running() && !work.profile.backend.is_b1_shaped_motion() {
        // Saved clothing/hair presentation has no role in visible body-foot sampling.
        app.configure_sets(
            PostUpdate,
            nvwa_runtime::RuntimeSystems::Appearance.run_if(|| false),
        );
    }
    app.finish();
    app.cleanup();
    app.world_mut()
        .resource_mut::<EditorState>()
        .request_open(work)?;
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        app.update();
        let world = app.world();
        let status = world.resource::<RuntimeStatus>();
        let editor = world.resource::<EditorState>();
        if let Some(error) = editor.open_error.as_ref().or(status.error.as_ref()) {
            return Err(error.clone());
        }
        if editor.pending_open.is_none() && status.ready {
            break;
        }
        if Instant::now() >= deadline {
            return Err(format!("Timed out opening B1 Work: {}", status.phase));
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    app.insert_resource(TimeUpdateStrategy::ManualDuration(Duration::ZERO));
    Ok(app)
}

fn seek(app: &mut App, seconds: f32) -> Result<&World, String> {
    app.world_mut().resource_mut::<Playback>().seek_request = Some(seconds);
    app.update();
    let world = app.world();
    let playback = world.resource::<Playback>();
    if let Some(error) = &playback.error {
        return Err(error.clone());
    }
    if playback.position_seconds != seconds || playback.playing || playback.seek_request.is_some() {
        return Err(format!(
            "B1 did not publish the requested paused frame at {seconds}s"
        ));
    }
    Ok(world)
}

fn frame(app: &mut App, seconds: f32) -> Result<Frame, String> {
    let world = seek(app, seconds)?;
    let geometry = b1_foot_clearance(world)?;
    let clearance = |side| geometry[side].as_f64().ok_or("Clearance value absent");
    Ok(Frame {
        seconds,
        clip: world.resource::<Playback>().active_timeline_id.clone(),
        feet: [clearance("left_cm")?, clearance("right_cm")?],
        geometry,
    })
}

fn rounded(value: f64) -> f64 {
    (value * 100_000.0).round() / 100_000.0 + 0.0
}

fn intervals(frames: &[Frame], side: usize, matches: impl Fn(f64) -> bool) -> Vec<[f64; 2]> {
    let mut output = Vec::new();
    let mut first = None;
    for (i, frame) in frames.iter().enumerate() {
        if matches(frame.feet[side]) {
            first.get_or_insert(frame.seconds);
        } else if let Some(start) = first.take() {
            output.push([
                rounded(f64::from(start)),
                rounded(f64::from(frames[i - 1].seconds)),
            ]);
        }
    }
    if let Some(start) = first {
        output.push([
            rounded(f64::from(start)),
            rounded(f64::from(frames.last().unwrap().seconds)),
        ]);
    }
    output
}

fn sample_times(start: f64, end: f64, step: f64) -> Result<Vec<f32>, CoreError> {
    let endpoint = end as f32;
    let mut times = Vec::new();
    for index in 0..MAX_SAMPLES {
        let time = (start + index as f64 * step) as f32;
        if time >= endpoint {
            times.push(endpoint);
            return Ok(times);
        }
        if times.last() != Some(&time) {
            times.push(time);
        }
    }
    Err(CoreError::new(
        "motion_query_range",
        format!("At most {MAX_SAMPLES} regular samples per query"),
    ))
}

struct QueryRequest<'a> {
    path: &'a Path,
    assets: &'a str,
    start: f64,
    end: f64,
    step: f64,
    expand: bool,
}

fn query_request<'a>(
    args: &'a [String],
    usage: &str,
    range_code: &str,
) -> Result<QueryRequest<'a>, CoreError> {
    let [path, assets, start, end, step, rest @ ..] = args else {
        return Err(CoreError::new("usage", usage));
    };
    let expand = match rest {
        [] => false,
        [flag] if flag == "--samples" => true,
        _ => return Err(CoreError::new("usage", usage)),
    };
    let number = |text: &str| {
        text.parse::<f64>()
            .ok()
            .filter(|value| value.is_finite())
            .ok_or_else(|| CoreError::new(range_code, "Times must be finite numbers"))
    };
    Ok(QueryRequest {
        path: Path::new(path),
        assets,
        start: number(start)?,
        end: number(end)?,
        step: number(step)?,
        expand,
    })
}

impl QueryRequest<'_> {
    fn times(
        &self,
        range_end: f64,
        duration: f64,
        range_code: &str,
    ) -> Result<Vec<f32>, CoreError> {
        let Self {
            start, end, step, ..
        } = *self;
        if start < 0.0 || end < start || range_end > duration || step < 0.001 {
            return Err(CoreError::new(
                range_code,
                format!("Require 0 <= start <= end <= {duration}s and step >= 0.001s"),
            ));
        }
        sample_times(start, end, step).map_err(|error| CoreError::new(range_code, error.message))
    }
}

pub(super) fn run(args: &[String]) -> Result<Value, CoreError> {
    let request = query_request(args, super::MOTION_QUERY_USAGE, "motion_query_range")?;
    let raw = super::read(request.path)?;
    let work = SceneDocument::from_json(&raw)?;
    if !super::supports_motion_query(&work) {
        return Err(CoreError::new(
            "motion_query_unsupported_work",
            "Motion query supports finite B1 rehearsal timelines",
        ));
    }
    let sha256 = appearance_sha256(raw.as_bytes());
    let duration = f64::from(work.timeline_duration_seconds());
    let times = request.times(
        f64::from(request.end as f32),
        duration,
        "motion_query_range",
    )?;
    let QueryRequest {
        assets,
        start,
        end,
        step,
        expand,
        ..
    } = request;
    let revision = work.revision;
    let mut boundaries: Vec<f32> = work
        .timeline
        .iter()
        .map(|clip| clip.start_seconds)
        .filter(|time| *time > start as f32 && *time <= end as f32)
        .collect();
    boundaries.sort_by(f32::total_cmp);
    let failure = |message| CoreError::new("motion_query_failed", message);
    let mut app = headless_app(assets, work).map_err(failure)?;
    let mut frames = Vec::with_capacity(times.len());
    for seconds in times {
        frames.push(frame(&mut app, seconds).map_err(failure)?);
    }
    let mut anomalies = Vec::new();
    let mut feet = serde_json::Map::new();
    for (side, name) in ["left", "right"].into_iter().enumerate() {
        for [first, last] in intervals(&frames, side, |cm| cm < BELOW_CM) {
            anomalies.push(json!({"kind":"below_floor","foot":name,"start_s":first,"end_s":last}));
        }
        let min = frames
            .iter()
            .map(|row| row.feet[side])
            .fold(f64::INFINITY, f64::min);
        let max = frames
            .iter()
            .map(|row| row.feet[side])
            .fold(f64::NEG_INFINITY, f64::max);
        feet.insert(
            name.into(),
            json!({
                "min_cm":rounded(min),"max_cm":rounded(max),
                "near_floor_s":intervals(&frames, side, |cm| (BELOW_CM..=NEAR_CM).contains(&cm))
            }),
        );
    }
    let mut boundary_rows = Vec::new();
    for seconds in boundaries {
        let before = frame(&mut app, seconds.next_down()).map_err(failure)?;
        let after = frame(&mut app, seconds).map_err(failure)?;
        let delta = [
            after.feet[0] - before.feet[0],
            after.feet[1] - before.feet[1],
        ];
        for (side, name) in ["left", "right"].into_iter().enumerate() {
            if delta[side].abs() > JUMP_CM {
                anomalies.push(json!({"kind":"boundary_clearance_jump","foot":name,
                    "start_s":rounded(f64::from(seconds)),"end_s":rounded(f64::from(seconds)),
                    "delta_cm":rounded(delta[side])}));
            }
        }
        boundary_rows.push(
            json!({"at_s":rounded(f64::from(seconds)), "from":before.clip,
            "to":after.clip,"delta_cm":{"left":rounded(delta[0]),"right":rounded(delta[1])}}),
        );
    }
    let mut result = json!({
        "schema_version":1,"work":{"revision":revision,"sha256":sha256},
        "sampling":{"start_s":start,"end_s":end,"step_s":step,"count":frames.len(),
            "boundary_count":boundary_rows.len(),"boundary_method":"previous_representable_f32_second_and_exact_start"},
        "method":"visible_b1_body_foot_min_stage_y","floor_y_m":0,
        "thresholds_cm":{"near_floor_max":NEAR_CM,"below_floor":BELOW_CM,"boundary_jump_abs":JUMP_CM},
        "feet":feet,"boundaries":boundary_rows,"anomalies":anomalies,
        "scope":"sampled geometry; no force, shoe or visual judgement",
    });
    if expand {
        result["samples"] = json!(
            frames
                .iter()
                .map(|row| json!({
                    "t_s":row.seconds,"timeline_id":row.clip,"geometry":row.geometry,
                }))
                .collect::<Vec<_>>()
        );
    }
    Ok(result)
}

struct TravelFrame {
    seconds: f32,
    source_seconds: f64,
    timeline_id: String,
    origins: [[f64; 3]; 2],
}

// Use the Work's serialized precision for public timestamps, including query bounds.
fn work_seconds(seconds: f32) -> f64 {
    serde_json::to_string(&seconds)
        .expect("serializable Work timestamp")
        .parse()
        .expect("finite Work timestamp")
}

impl TravelFrame {
    fn value(&self) -> Value {
        json!({
            "t_s": work_seconds(self.seconds),
            "source_t_s": self.source_seconds,
            "timeline_id": self.timeline_id,
            "positions_metres": {"body": self.origins[0], "garment": self.origins[1]},
        })
    }
}

fn travel_frame(app: &mut App, seconds: f32) -> Result<TravelFrame, String> {
    let world = seek(app, seconds)?;
    let publication = b1_running_observation(world)?;
    // The running publication validates the actual matrices in body, garment order.
    // These are column-major stage transforms. The final column contains xyz.
    let matrices: [[f64; 16]; 2] =
        serde_json::from_value(publication["display_transforms"].clone())
            .map_err(|error| error.to_string())?;
    let source_seconds = publication["resolved"]["source_seconds"]
        .as_f64()
        .ok_or("Running publication missing source time")?;
    Ok(TravelFrame {
        seconds,
        source_seconds,
        timeline_id: world.resource::<Playback>().active_timeline_id.clone(),
        origins: matrices.map(|matrix| [matrix[12], matrix[13], matrix[14]]),
    })
}

pub(super) fn run_travel(args: &[String]) -> Result<Value, CoreError> {
    let request = query_request(args, super::TRAVEL_QUERY_USAGE, "travel_query_range")?;
    let raw = super::read(request.path)?;
    let work = SceneDocument::from_json(&raw)?;
    if !super::supports_travel_query(&work) {
        return Err(CoreError::new(
            "travel_query_unsupported_work",
            "Travel query requires a finite B1 running timeline at a stage presentation scale of 0.001 through 100",
        ));
    }
    // Validate the requested time against the public decimal endpoint. The
    // runtime still seeks at f32 precision after the request passes that check.
    let duration = work_seconds(work.timeline_duration_seconds());
    let times = request.times(request.end, duration, "travel_query_range")?;
    let revision = work.revision;
    let failure = |message| CoreError::new("travel_query_failed", message);
    let mut app = headless_app(request.assets, work).map_err(failure)?;
    let frames = times
        .into_iter()
        .map(|seconds| travel_frame(&mut app, seconds).map_err(failure))
        .collect::<Result<Vec<_>, _>>()?;
    let first = frames.first().expect("at least one sample");
    let last = frames.last().expect("at least one sample");
    let displacement = |part: usize| {
        std::array::from_fn::<_, 3, _>(|axis| last.origins[part][axis] - first.origins[part][axis])
    };
    let mut result = json!({
        "schema_version": 1,
        "work": {"revision": revision, "sha256": appearance_sha256(raw.as_bytes())},
        "sampling": {"start_s": request.start, "end_s": request.end, "step_s": request.step,
                     "count": frames.len()},
        "method": "production_b1_body_and_garment_display_origins",
        "space": "stage_world_xyz",
        "axes": {"up": "+Y", "forward": "+Z"},
        "start": first.value(),
        "end": last.value(),
        "displacement_metres": {"body": displacement(0), "garment": displacement(1)},
    });
    if request.expand {
        result["samples"] = json!(frames.iter().map(TravelFrame::value).collect::<Vec<_>>());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_decimal_endpoint_fits_the_sample_cap() {
        let times = sample_times(0.141, 0.341, 0.001).unwrap();
        assert_eq!(times.len(), MAX_SAMPLES);
        assert_eq!(times.first().copied(), Some(0.141));
        assert_eq!(times.last().copied(), Some(0.341));
        assert!(sample_times(0.141, 0.3415, 0.001).is_err());
    }
}

fn finite_time(text: &str, code: &str) -> Result<f64, CoreError> {
    text.parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
        .ok_or_else(|| CoreError::new(code, "Times must be finite numbers"))
}

mod contact_fit;
mod contact_recheck;
mod door_query;

pub(super) use contact_recheck::run as run_contact_recheck;
pub(super) use door_query::run as run_door;

pub(super) fn run_contact_fit(args: &[String]) -> Result<Value, CoreError> {
    let [work, assets, reference, start, end, step, flag, hand] = args else {
        return Err(CoreError::new("usage", super::CONTACT_FIT_USAGE));
    };
    if flag != "--hand" || !matches!(hand.as_str(), "left" | "right") {
        return Err(CoreError::new("usage", super::CONTACT_FIT_USAGE));
    }
    contact_fit::fit(
        Path::new(work),
        assets,
        Path::new(reference),
        finite_time(start, "contact_fit_range")?,
        finite_time(end, "contact_fit_range")?,
        finite_time(step, "contact_fit_range")?,
        hand,
    )
}

struct ContactSample {
    seconds: f32,
    position: [f32; 3],
    distance: f64,
    inside: bool,
}

impl ContactSample {
    fn value(&self) -> Value {
        json!({"t_s": work_seconds(self.seconds), "position_metres": self.position,
            "distance_to_center_metres": self.distance, "inside": self.inside})
    }
}

fn sample_contact(
    app: &mut App,
    seconds: f32,
    hand: B1ContactHand,
    target: &nvwa_core::StageContactTarget,
) -> Result<ContactSample, CoreError> {
    let world =
        seek(app, seconds).map_err(|message| CoreError::new("contact_query_failed", message))?;
    let position = b1_running_index_position(world, hand)?;
    let distance = position
        .iter()
        .zip(target.position_metres)
        .map(|(&a, b)| (f64::from(a) - f64::from(b)).powi(2))
        .sum::<f64>()
        .sqrt();
    Ok(ContactSample {
        seconds,
        position,
        distance,
        inside: distance <= f64::from(target.radius_metres),
    })
}

pub(super) fn run_contact(args: &[String]) -> Result<Value, CoreError> {
    let request = query_request(args, super::CONTACT_QUERY_USAGE, "contact_query_range")?;
    let raw = super::read(request.path)?;
    let work = SceneDocument::from_json(&raw)?;
    if !super::supports_travel_query(&work) {
        return Err(CoreError::new(
            "contact_query_unsupported_work",
            "Contact query requires an admitted running timeline with presentation scale 0.001 through 100",
        ));
    }
    let target = work.stage.contact_target.clone().ok_or_else(|| {
        CoreError::new(
            "contact_target_absent",
            "Save stage.contact_target using set_stage first",
        )
    })?;
    let times = request.times(
        request.end,
        work_seconds(work.timeline_duration_seconds()),
        "contact_query_range",
    )?;
    let revision = work.revision;
    let failure = |message| CoreError::new("contact_query_failed", message);
    let mut app = headless_app(request.assets, work).map_err(failure)?;
    let mut samples = Vec::with_capacity(times.len());
    for seconds in times {
        samples.push(sample_contact(
            &mut app,
            seconds,
            B1ContactHand::Left,
            &target,
        )?);
    }
    let first = samples.first().expect("at least one sample");
    let last = samples.last().expect("at least one sample");
    let nearest = samples
        .iter()
        .min_by(|a, b| a.distance.total_cmp(&b.distance))
        .unwrap();
    let changes = samples
        .windows(2)
        .filter(|w| w[0].inside != w[1].inside)
        .map(|w| {
            json!({"event": if w[1].inside {"enter"} else {"exit"},
             "bracket_s":[work_seconds(w[0].seconds),work_seconds(w[1].seconds)]})
        })
        .collect::<Vec<_>>();
    // Match the canonical f32 decimals reported by inspect and persisted by save.
    let target: Value =
        serde_json::from_str(&serde_json::to_string(&target).expect("validated target"))
            .expect("serialized target JSON");
    let mut result = json!({
        "schema_version": 1, "work":{"revision":revision, "sha256":appearance_sha256(raw.as_bytes())},
        "landmark":"left_index_distal_surface", "space":"stage_world_xyz", "axes":{"up":"+Y","forward":"+Z"},
        "target":target, "sampling":{"start_s":request.start, "end_s":request.end, "step_s":request.step, "count":samples.len()},
        "start":first.value(), "end":last.value(), "nearest":nearest.value(), "changes":changes
    });
    if request.expand {
        result["samples"] = json!(samples.iter().map(ContactSample::value).collect::<Vec<_>>());
    }
    Ok(result)
}

#[cfg(feature = "cpu-render")]
pub(super) mod fixture_static {
    use super::{open_headless_app, seek};
    use bevy::asset::io::{
        AssetSourceBuilder, AssetSourceId,
        memory::{Dir, MemoryAssetReader},
    };
    use bevy::{
        gltf::{GltfMaterialName, GltfMeshName},
        mesh::{
            VertexAttributeValues,
            morph::{MeshMorphWeights, MorphWeights},
            skinning::{SkinnedMesh, SkinnedMeshInverseBindposes},
        },
        prelude::*,
        render::RenderApp,
    };
    use nvwa_core::{CharacterAppearance, CharacterProfile, CoreError, SceneDocument};
    use nvwa_runtime::{EditorState, Playback, RuntimeStatus};
    use std::{collections::BTreeSet, path::Path};

    const PARAMS: [&str; 4] = ["jaw_width", "nose_width", "smile", "shoulder_width"];
    const HOMOGENEOUS_ABS: f32 = 1.0e-5;
    const WEIGHT_SUM_ABS: f64 = 1.0e-5;

    // Complete pinned GLTF primitive identity and authored index counts. The
    // independent runtime query below must discover exactly this set.
    struct ExpectedPrimitive {
        name: &'static str,
        vertices: usize,
        indices: usize,
        morph: bool,
        raw_nonzero: [usize; 4],
    }
    const EXPECTED: &[ExpectedPrimitive] = &[
        ExpectedPrimitive {
            name: "Sphere.023.Eye whites",
            vertices: 423,
            indices: 2160,
            morph: false,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.024.Eyes — dark brown",
            vertices: 423,
            indices: 2160,
            morph: false,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.025.Eye whites",
            vertices: 423,
            indices: 2160,
            morph: false,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.026.Eyes — dark brown",
            vertices: 423,
            indices: 2160,
            morph: false,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.Charcoal shoes",
            vertices: 2018,
            indices: 11820,
            morph: true,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.Facial features",
            vertices: 84,
            indices: 264,
            morph: true,
            raw_nonzero: [48, 32, 48, 10],
        },
        ExpectedPrimitive {
            name: "Sphere.Opaque indigo trousers",
            vertices: 5994,
            indices: 35358,
            morph: true,
            raw_nonzero: [0, 0, 0, 0],
        },
        ExpectedPrimitive {
            name: "Sphere.Opaque teal tunic",
            vertices: 9652,
            indices: 57006,
            morph: true,
            raw_nonzero: [766, 0, 0, 7558],
        },
        ExpectedPrimitive {
            name: "Sphere.Skin — warm clay",
            vertices: 5296,
            indices: 30972,
            morph: true,
            raw_nonzero: [1906, 264, 632, 1824],
        },
    ];

    const JOINT_NAMES: [&str; 18] = [
        "root",
        "pelvis",
        "spine",
        "chest",
        "neck",
        "head",
        "upper_arm.L",
        "forearm.L",
        "hand.L",
        "upper_arm.R",
        "forearm.R",
        "hand.R",
        "thigh.L",
        "shin.L",
        "foot.L",
        "thigh.R",
        "shin.R",
        "foot.R",
    ];

    const AUTHORED: [&str; 9] = [
        "3d6cf1bc3b035251f94bdd4a2945da69ec4dfc475a314fdf3a869a202cc64a88",
        "3d6cf1bc3b035251f94bdd4a2945da69ec4dfc475a314fdf3a869a202cc64a88",
        "cce8f48d7e9fc1514c0987958710de819c7f32e2546edda6483017f00bd72ab8",
        "3d6cf1bc3b035251f94bdd4a2945da69ec4dfc475a314fdf3a869a202cc64a88",
        "c3289bacc4a242abbc06fd9e4e54b628cc641fddb1c627898a3d761a67526cb5",
        "1f9dbd0ccd76bd3f1a3a02e3c6b2598f4d22e29dbcb34aaea83695c8aec0da3f",
        "1a9bcd3e228b2aa0399bd5515c59d9c9d040d4f9b5adbab9f76cc30f2c6ee220",
        "51d40897159df8eefbf1c7adf6ca014ccaa7c81c943829e5558885822108e1c4",
        "50990007545a5760f7b12ec17d49e20eadf0502a4947774be9d6d68b6f444169",
    ];

    /// Main-world inputs to Bevy's vertex shader, in primitive and buffer order.
    #[derive(Clone, PartialEq)]
    struct PrimitiveInputs {
        name: String,
        positions: Vec<[f32; 3]>,
        indices: Vec<usize>,
        joint_indices: VertexAttributeValues,
        joint_weights: VertexAttributeValues,
        morph_deltas: Vec<Vec<Vec3>>,
        transform: Mat4,
        joint_transforms: Vec<Mat4>,
        joint_names: Vec<String>,
        inverse_bindposes: Vec<Mat4>,
    }

    fn authored_input_digest(input: &PrimitiveInputs) -> Result<String, &'static str> {
        let index = EXPECTED
            .iter()
            .position(|p| p.name == input.name)
            .ok_or("unknown primitive")?;
        let VertexAttributeValues::Uint16x4(joints) = &input.joint_indices else {
            return Err("unsupported joint index shape");
        };
        let VertexAttributeValues::Float32x4(weights) = &input.joint_weights else {
            return Err("unsupported joint weight shape");
        };
        if joints.len() != input.positions.len() || weights.len() != input.positions.len() {
            return Err("invalid fixture skin lengths");
        }
        let mut authored = Vec::new();
        for (joints, weights) in joints.iter().zip(weights) {
            authored.extend(joints.iter().flat_map(|j| j.to_le_bytes()));
            authored.extend(weights.iter().flat_map(|w| w.to_le_bytes()));
        }
        for &i in &input.indices {
            authored.extend(
                u32::try_from(i)
                    .map_err(|_| "invalid triangle index")?
                    .to_le_bytes(),
            );
        }
        let digest = nvwa_core::appearance_sha256(&authored);
        if digest != AUTHORED[index] {
            return Err("original skin/triangle accessor mismatch");
        }
        Ok(digest)
    }

    fn collect_inputs(
        world: &mut World,
        expected_weights: [f32; 4],
    ) -> Result<Vec<(PrimitiveInputs, Option<[f32; 4]>)>, &'static str> {
        // The stage contains a floor mesh. Select only the loaded GLTF
        // primitives; the runtime count and exact identity set enforce coverage.
        let mut primitives = world.query::<(
            &Mesh3d,
            Option<&Name>,
            &GltfMeshName,
            Option<&GltfMaterialName>,
            Option<&GlobalTransform>,
            Option<&SkinnedMesh>,
            Option<&MeshMorphWeights>,
        )>();
        let meshes = world.resource::<Assets<Mesh>>();
        let bindposes = world.resource::<Assets<SkinnedMeshInverseBindposes>>();
        let mut inputs = Vec::new();
        for (handle, name, gltf_mesh, gltf_material, transform, skin, morph) in
            primitives.iter(world)
        {
            let (Some(name), Some(gltf_material), Some(transform), Some(skin)) =
                (name, gltf_material, transform, skin)
            else {
                return Err("missing fixture primitive identity, transform or skin");
            };
            let expected = EXPECTED
                .iter()
                .find(|p| p.name == name.as_str())
                .ok_or("unknown fixture primitive")?;
            if name.as_str() != format!("{}.{}", gltf_mesh.0, gltf_material.0) {
                return Err("fixture primitive identity mismatch");
            }
            let mesh = meshes.get(&handle.0).ok_or("missing fixture mesh")?;
            let Some(VertexAttributeValues::Float32x3(positions)) =
                mesh.attribute(Mesh::ATTRIBUTE_POSITION)
            else {
                return Err("missing fixture positions");
            };
            if mesh.primitive_topology() != bevy::mesh::PrimitiveTopology::TriangleList
                || positions.len() != expected.vertices
                || mesh.has_morph_targets() != expected.morph
            {
                return Err("invalid fixture primitive shape");
            }
            let (morph_deltas, applied) = match morph {
                Some(MeshMorphWeights::Reference(source)) if expected.morph => {
                    let weights = world
                        .get::<MorphWeights>(*source)
                        .ok_or("missing applied weights")?;
                    if weights.weights() != expected_weights {
                        return Err("applied morph weights differ from saved Work");
                    }
                    if mesh.morph_target_names().ok_or("missing morph names")? != &PARAMS {
                        return Err("unexpected fixture morph target names");
                    }
                    let deltas = mesh.morph_targets().ok_or("missing morph deltas")?;
                    if deltas.len() != PARAMS.len() * positions.len() {
                        return Err("invalid morph target shape");
                    }
                    (
                        deltas
                            .chunks_exact(positions.len())
                            .map(|target| target.iter().map(|delta| delta.position).collect())
                            .collect(),
                        Some(expected_weights),
                    )
                }
                None if !expected.morph => (Vec::new(), None),
                _ => return Err("unsupported fixture morph binding"),
            };
            let joint_names = skin
                .joints
                .iter()
                .map(|&joint| {
                    world
                        .get::<Name>(joint)
                        .map(Name::to_string)
                        .ok_or("missing joint name")
                })
                .collect::<Result<Vec<_>, _>>()?;
            if joint_names != JOINT_NAMES {
                return Err("unexpected fixture joint mapping");
            }
            let inverse_bindposes = bindposes
                .get(&skin.inverse_bindposes)
                .ok_or("missing inverse binds")?
                .to_vec();
            let input = PrimitiveInputs {
                name: name.to_string(),
                positions: positions.clone(),
                indices: mesh
                    .indices()
                    .ok_or("missing fixture indices")?
                    .iter()
                    .collect(),
                joint_indices: mesh
                    .attribute(Mesh::ATTRIBUTE_JOINT_INDEX)
                    .ok_or("missing joint indices")?
                    .clone(),
                joint_weights: mesh
                    .attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT)
                    .ok_or("missing joint weights")?
                    .clone(),
                morph_deltas,
                transform: transform.to_matrix(),
                joint_transforms: skin
                    .joints
                    .iter()
                    .map(|&joint| {
                        world
                            .get::<GlobalTransform>(joint)
                            .map(GlobalTransform::to_matrix)
                            .ok_or("missing joint transform")
                    })
                    .collect::<Result<Vec<_>, _>>()?,
                joint_names,
                inverse_bindposes,
            };
            authored_input_digest(&input)?;
            inputs.push((input, applied));
        }
        inputs.sort_by(|a, b| a.0.name.cmp(&b.0.name));
        if !inputs
            .iter()
            .map(|(p, _)| p.name.as_str())
            .eq(EXPECTED.iter().map(|p| p.name))
        {
            return Err("unexpected or duplicate fixture primitive set");
        }
        Ok(inputs)
    }

    fn finite_affine(matrix: Mat4) -> bool {
        matrix.is_finite()
            && matrix.x_axis.w == 0.0
            && matrix.y_axis.w == 0.0
            && matrix.z_axis.w == 0.0
            && matrix.w_axis.w == 1.0
    }

    /// Fixture-only reference: Bevy skin extraction composes global joint and
    /// inverse bind matrices; mesh.wgsl morphs the local position before skinning.
    /// skinning.wgsl blends four matrices and the vertex shader multiplies the
    /// homogeneous morphed position. The result is already world space.
    fn evaluate_primitive(
        input: &PrimitiveInputs,
        applied: Option<[f32; 4]>,
    ) -> Result<Vec<[f32; 4]>, &'static str> {
        let expected = EXPECTED
            .iter()
            .find(|p| p.name == input.name)
            .ok_or("unsupported primitive")?;
        let n = expected.vertices;
        if input.positions.len() != n
            || input.indices.len() != expected.indices
            || input.indices.len() % 3 != 0
            || !input
                .indices
                .iter()
                .copied()
                .collect::<BTreeSet<_>>()
                .into_iter()
                .eq(0..n)
            || input.positions.iter().flatten().any(|v| !v.is_finite())
        {
            return Err("invalid positions or original triangle indices");
        }
        let morph_weights = match applied {
            Some(weights) if expected.morph && weights.iter().all(|w| (0.0..=1.0).contains(w)) => {
                weights
            }
            None if !expected.morph => [0.0; 4],
            _ => return Err("unsupported morph weights"),
        };
        if input.morph_deltas.len() != if expected.morph { 4 } else { 0 }
            || input
                .morph_deltas
                .iter()
                .zip(expected.raw_nonzero)
                .any(|(target, nonzero)| {
                    target.len() != n
                        || target.iter().any(|d| !d.is_finite())
                        || target.iter().filter(|d| **d != Vec3::ZERO).count() != nonzero
                })
        {
            return Err("invalid fixture morph deltas");
        }
        let VertexAttributeValues::Uint16x4(joints) = &input.joint_indices else {
            return Err("unsupported joint index shape");
        };
        let VertexAttributeValues::Float32x4(weights) = &input.joint_weights else {
            return Err("unsupported joint weight shape");
        };
        if joints.len() != n
            || weights.len() != n
            || input.joint_transforms.len() != 18
            || input.inverse_bindposes.len() != 18
            || !finite_affine(input.transform)
            || input
                .joint_transforms
                .iter()
                .chain(&input.inverse_bindposes)
                .any(|&m| !finite_affine(m))
        {
            return Err("invalid fixture skin shape or transform");
        }
        let matrices: Vec<_> = input
            .joint_transforms
            .iter()
            .zip(&input.inverse_bindposes)
            .map(|(&joint, &bind)| joint * bind)
            .collect();
        if matrices.iter().any(|&m| !finite_affine(m)) {
            return Err("nonfinite joint matrix");
        }
        let mut output = Vec::with_capacity(n);
        for (vertex, (indices, weights)) in joints.iter().zip(weights).enumerate() {
            if indices.iter().any(|&i| i as usize >= matrices.len())
                || weights.iter().any(|&w| !(0.0..=1.0).contains(&w))
                || (weights.iter().map(|&w| f64::from(w)).sum::<f64>() - 1.0).abs() > WEIGHT_SUM_ABS
            {
                return Err("invalid joint indices or weights");
            }
            let mut position = Vec3::from_array(input.positions[vertex]);
            // The shipped vertex shader adds nonzero targets in authored order.
            for (target, weight) in input.morph_deltas.iter().zip(morph_weights) {
                if weight != 0.0 {
                    position += target[vertex] * weight;
                }
            }
            let [a, b, c, d] = indices.map(|i| matrices[i as usize]);
            let [wa, wb, wc, wd] = *weights;
            let world = (a * wa + b * wb + c * wc + d * wd) * position.extend(1.0);
            if !world.is_finite() || (world.w - 1.0).abs() > HOMOGENEOUS_ABS {
                return Err("invalid evaluated world position");
            }
            output.push(world.to_array());
        }
        Ok(output)
    }

    /// Ordered original primitive IDs and triangle indices with evaluated world
    /// xyz positions for the fixed-rest character export.
    #[derive(Debug, PartialEq)]
    pub(crate) struct StaticPrimitive {
        pub(crate) name: String,
        pub(crate) positions: Vec<[f32; 3]>,
        pub(crate) indices: Vec<usize>,
    }

    fn fixture_geometry_error(message: impl Into<String>) -> CoreError {
        CoreError::new("invalid_fixture_geometry", message)
    }

    /// Only the authored fixture with an empty timeline and unit character scale.
    /// A safe relative relocation under the explicit caller root is permitted if
    /// the byte hash and every other profile field match the checked-in profile.
    pub(crate) fn admit(work: &SceneDocument) -> Result<[f32; 4], CoreError> {
        work.validate()?;
        let mut profile =
            CharacterProfile::from_json(include_str!("../../../assets/character.profile.json"))?;
        profile.asset_path.clone_from(&work.profile.asset_path);
        if work.profile != profile
            || !work.timeline.is_empty()
            || work.reference_motion.is_some()
            || work.character.scale != 1.0
            || work.character.diagnostic_pose.is_some()
            || work.character.appearance != CharacterAppearance::None
        {
            return Err(CoreError::new(
                "unsupported_fixture_work",
                "Export requires the exact authored CC0 fixture, unit scale, appearance none, no reference motion or diagnostic pose, and an empty timeline. To export rest, explicitly save a separate Work using set_timeline with clips: []",
            ));
        }
        // Core Work validation checks exact supported parameters, finite values
        // and each profile range. The exact profile fixes the four target slots.
        Ok(PARAMS.map(|id| work.character.parameters[id]))
    }

    pub(crate) fn static_geometry(
        work: &SceneDocument,
        bytes: Vec<u8>,
    ) -> Result<Vec<StaticPrimitive>, CoreError> {
        let weights = admit(work)?;
        work.profile.validate_asset_bytes(&bytes)?;
        // Both validation and the Bevy loader consume the same immutable bytes.
        // No other asset is available through this reader.
        let dir = Dir::default();
        dir.insert_asset(Path::new(&work.profile.asset_path), bytes);
        let mut app = App::new();
        app.register_asset_source(
            AssetSourceId::Default,
            AssetSourceBuilder::new(move || Box::new(MemoryAssetReader { root: dir.clone() })),
        );
        let mut app = open_headless_app(
            app,
            AssetPlugin {
                meta_check: bevy::asset::AssetMetaCheck::Never,
                ..default()
            },
            work.clone(),
        )
        .map_err(fixture_geometry_error)?;
        if app.get_sub_app(RenderApp).is_some() {
            return Err(fixture_geometry_error("Unexpected render app"));
        }
        app.world_mut().resource_mut::<Playback>().playing = false;
        seek(&mut app, 0.0).map_err(fixture_geometry_error)?;
        let world = app.world_mut();
        let playback = world.resource::<Playback>();
        let status = world.resource::<RuntimeStatus>();
        if world.resource::<EditorState>().document() != Some(work)
            || !status.ready
            || status.error.is_some()
            || (status.meshes, status.skins, status.joints) != (9, 9, 18)
            || status.active_animations != 0
            || status.paused_animations != 0
            || !playback.active_timeline_id.is_empty()
            || !playback.clip_id.is_empty()
        {
            return Err(fixture_geometry_error(
                "Fixture rest frame was not published",
            ));
        }
        collect_inputs(world, weights)
            .map_err(fixture_geometry_error)?
            .into_iter()
            .map(|(input, applied)| {
                let positions = evaluate_primitive(&input, applied)
                    .map_err(fixture_geometry_error)?
                    .into_iter()
                    .map(|p| [p[0], p[1], p[2]])
                    .collect();
                Ok(StaticPrimitive {
                    name: input.name,
                    positions,
                    indices: input.indices,
                })
            })
            .collect()
    }
}
