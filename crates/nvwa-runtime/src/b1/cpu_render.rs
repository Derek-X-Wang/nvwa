//! Bounded, windowless export of the actual published B1 body and garment.
//! No RenderPlugin, WindowPlugin, GPU adapter, experimental oracle or alternate
//! morph/rig/garment implementation is installed here.
use super::level1_geometry::Level1Plan;
use super::*;
use bevy::asset::{AssetMetaCheck, io::memory::Dir};
use std::time::{Duration, Instant};

/// Explicit provenance for gray body-reference camera framing.
/// Never inferred from `StageCamera` default-value equality.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BodyReferenceFraming {
    /// Use the Work's saved perspective camera verbatim.
    SavedCamera,
    /// Fit the posed body geometry under the saved viewing orientation and FOV:
    /// ~85% full projected body height, horizontal centering, edge margins,
    /// and complete head/feet; wide cases reduce height first to stay uncropped.
    #[default]
    FitBody,
}

/// Default target projected height fraction for auto-framed body references.
pub const BODY_REFERENCE_TARGET_HEIGHT_FRACTION: f32 = 0.85;
/// Default maximum projected width fraction for auto-framed body references.
pub const BODY_REFERENCE_MAX_WIDTH_FRACTION: f32 = 0.85;

/// Measured perspective framing diagnostics for a fitted body-reference export.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BodyReferenceFramingReport {
    pub target_height_fraction: f32,
    pub max_width_fraction: f32,
    pub achieved_height_fraction: f32,
    pub achieved_width_fraction: f32,
    pub horizontal_center_ndc: f32,
    pub vertical_center_ndc: f32,
    pub min_ndc_x: f32,
    pub max_ndc_x: f32,
    pub min_ndc_y: f32,
    pub max_ndc_y: f32,
    pub top_margin_fraction: f32,
    pub bottom_margin_fraction: f32,
    pub left_margin_fraction: f32,
    pub right_margin_fraction: f32,
    pub width_limited: bool,
    pub camera_translation: [f32; 3],
    pub target_point: [f32; 3],
    pub distance: f32,
}

pub struct CpuImage {
    pub pixels: Vec<u8>,
    /// Canonical little-endian production mesh buffers and stage transforms.
    pub geometry_bytes: Vec<u8>,
    pub parts: Vec<(String, usize, usize)>,
    pub covered_pixels: usize,
    pub view: [f32; 16],
    pub projection: [f32; 16],
    pub near: f32,
    pub far: f32,
    /// True only when the complete fitted body is rendered without garments.
    pub body_reference: bool,
    /// Present only when `BodyReferenceFraming::FitBody` was explicitly selected.
    pub framing: Option<BodyReferenceFramingReport>,
}

pub fn validate_export_work(doc: &SceneDocument) -> Result<(), String> {
    doc.validate().map_err(|e| e.to_string())?;
    if (doc.profile != nvwa_core::CharacterProfile::b1_character()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_waist()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_legs()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_upper_body()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_hip_contour()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_arm_proportions()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_chest_placement()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_hand_size()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_shoulder_form()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_forearm_form()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_upper_arm_muscle()
        && doc.profile != nvwa_core::CharacterProfile::b1_character_belly_shape())
        || !doc.timeline.is_empty()
        || doc.character.appearance != nvwa_core::CharacterAppearance::None
    {
        return Err("CPU export requires a supported B1 motion or static body profile, an empty timeline and appearance none; use set_diagnostic_pose to select a saved static pose".into());
    }
    crate::stage::camera_geometry(&doc.stage.camera, doc.character.scale)?;
    Ok(())
}

/// Narrow opt-in admission for exact-time body-reference rendering on an
/// already-valid built-in B1 V2 reference-motion Work. Never clamps time.
pub fn validate_reference_motion_body_reference_work(
    doc: &SceneDocument,
    seconds: f32,
) -> Result<(), String> {
    doc.validate().map_err(|e| e.to_string())?;
    if doc.profile != nvwa_core::CharacterProfile::b1_character()
        || doc.reference_motion.is_none()
        || doc.character.appearance != nvwa_core::CharacterAppearance::None
    {
        return Err("Sampled CPU body-reference export requires the built-in B1 V2 profile with a saved reference motion and appearance none".into());
    }
    if !seconds.is_finite() {
        return Err("Sample time must be finite".into());
    }
    let motion = doc
        .reference_motion
        .as_ref()
        .expect("checked reference motion");
    if !(0.0..=motion.duration_seconds).contains(&seconds) {
        return Err(format!(
            "Sample time must be within 0..={} seconds",
            motion.duration_seconds
        ));
    }
    doc.reference_pose_at(seconds).map_err(|e| e.to_string())?;
    crate::stage::camera_geometry(&doc.stage.camera, doc.character.scale)?;
    Ok(())
}

fn headless_app(bytes: BTreeMap<String, Vec<u8>>) -> App {
    let dir = Dir::default();
    for (path, bytes) in bytes {
        dir.insert_asset(Path::new(&path), bytes);
    }
    let mut app = App::new();
    register_b1_asset_source(&mut app);
    app.register_asset_source(
        AssetSourceId::Default,
        AssetSourceBuilder::new(move || Box::new(MemoryAssetReader { root: dir.clone() })),
    )
    .add_plugins((
        MinimalPlugins,
        AssetPlugin {
            meta_check: AssetMetaCheck::Never,
            ..default()
        },
        bevy::transform::TransformPlugin,
        bevy::world_serialization::WorldSerializationPlugin,
        bevy::scene::ScenePlugin,
        bevy::mesh::MeshPlugin,
        bevy::image::ImagePlugin::default(),
        AnimationPlugin,
    ))
    .init_asset::<StandardMaterial>()
    .init_resource::<EditorState>()
    .init_resource::<CharacterAsset>()
    .init_resource::<RuntimeStatus>()
    .init_resource::<Playback>();
    install(&mut app);
    app.finish();
    app.cleanup();
    app
}

/// The caller supplies its bounded asset snapshot. The production runtime
/// authenticates those immutable bytes again before fitting or publishing.
pub fn render_silhouette(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        false,
        false,
        None,
        BodyReferenceFraming::SavedCamera,
    )
}

/// Opt-in Level 1 surface for the static CPU silhouette. The fitted and
/// skinned source frame remains authoritative and the garment is unchanged.
pub fn render_silhouette_level1(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        false,
        true,
        None,
        BodyReferenceFraming::SavedCamera,
    )
}

/// Render the same fitted and posed B1 body as the published frame, restoring
/// triangles hidden by both upper and lower garments. This is a static image
/// reference, not a mesh/rig export or continuous-animation claim.
pub fn render_body_reference(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        true,
        false,
        None,
        BodyReferenceFraming::SavedCamera,
    )
}

/// Opt-in Level 1 static full-body reference image; no mesh export.
pub fn render_body_reference_level1(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        true,
        true,
        None,
        BodyReferenceFraming::SavedCamera,
    )
}

/// Render one exact paused sample of an already-valid built-in B1 V2
/// reference-motion Work through the existing production rig/skin evaluator.
pub fn render_body_reference_at(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
    seconds: f32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        true,
        false,
        Some(seconds),
        BodyReferenceFraming::SavedCamera,
    )
}

/// Opt-in Level 1 body-reference render at one exact B1 V2 reference-motion time.
pub fn render_body_reference_level1_at(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
    seconds: f32,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        true,
        true,
        Some(seconds),
        BodyReferenceFraming::SavedCamera,
    )
}

/// Render a gray body-reference image with explicit framing provenance
/// (`SavedCamera` or `FitBody`), optionally at one exact B1 V2 reference-motion
/// sample time and/or Level 1 surface subdivision.
pub fn render_body_reference_with_framing(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
    level1: bool,
    sample_seconds: Option<f32>,
    framing: BodyReferenceFraming,
) -> Result<CpuImage, String> {
    render_inner(
        doc,
        bytes,
        width,
        height,
        true,
        level1,
        sample_seconds,
        framing,
    )
}

fn level1_body(
    part: &PublishedCpuPart,
    full_body: bool,
) -> Result<(Vec<[f32; 3]>, Vec<usize>), String> {
    let complete = part
        .full_body_indices
        .as_ref()
        .ok_or("complete fitted body topology absent")?;
    if complete.len() % 6 != 0 || part.indices.len() % 6 != 0 {
        return Err("B1 Level 1 source quad fan absent".into());
    }
    let source = &part.source_ids;
    let mut faces = Vec::new();
    let mut selected = Vec::new();
    let visible: BTreeSet<[usize; 6]> = part
        .indices
        .chunks_exact(6)
        .map(|q| q.try_into().expect("six indices"))
        .collect();
    for quad in complete.chunks_exact(6) {
        if quad[0] != quad[3] || quad[2] != quad[4] {
            return Err("B1 Level 1 source quad order changed".into());
        }
        let mut face = [0; 4];
        for (slot, &index) in [quad[0], quad[1], quad[2], quad[5]].iter().enumerate() {
            face[slot] = *source.get(index).ok_or("B1 Level 1 source ID absent")? as usize;
        }
        if face.iter().any(|&v| v >= 13_380) {
            return Err("B1 Level 1 source ID outside cage".into());
        }
        selected.push(full_body || visible.contains(quad));
        faces.push(face);
    }
    let plan = Level1Plan::new(13_380, faces)?;
    let mut cage = vec![Vec3::ZERO; 13_380];
    let mut seen = vec![false; 13_380];
    for (&id, &position) in source.iter().zip(&part.frame.positions) {
        let id = id as usize;
        if id >= cage.len() {
            continue;
        }
        let position = Vec3::from_array(position);
        if seen[id] && (cage[id] - position).length() > 1e-6 {
            return Err("B1 Level 1 UV-seam source positions diverged".into());
        }
        cage[id] = position;
        seen[id] = true;
    }
    if seen.iter().any(|&v| !v) {
        return Err("B1 Level 1 source cage ID missing".into());
    }
    let mut work = plan.workspace();
    plan.update(&cage, &mut work)?;
    let indices = selected
        .iter()
        .enumerate()
        .flat_map(|(fi, &show)| {
            if show {
                plan.triangles[fi * 24..(fi + 1) * 24]
                    .iter()
                    .map(|&v| v as usize)
                    .collect::<Vec<_>>()
            } else {
                Vec::new()
            }
        })
        .collect();
    Ok((
        work.positions.into_iter().map(|p| p.to_array()).collect(),
        indices,
    ))
}

// Shared preparation for the existing rasterizer and the static mesh handoff.
fn prepare_static_app(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
) -> Result<App, String> {
    let mut app = headless_app(bytes);
    app.world_mut()
        .resource_mut::<EditorState>()
        .request_open(doc.clone())?;
    let started = Instant::now();
    loop {
        app.update();
        let editor = app.world().resource::<EditorState>();
        if let Some(error) = &editor.open_error {
            return Err(error.clone());
        }
        let status = app.world().resource::<RuntimeStatus>();
        if let Some(error) = &status.error {
            return Err(error.clone());
        }
        if status.ready && editor.pending_open.is_none() && published_cpu_frame(app.world()).is_ok()
        {
            break;
        }
        if started.elapsed() >= Duration::from_secs(30) {
            return Err(format!(
                "CPU frame preparation timed out; phase={}",
                status.phase
            ));
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    Ok(app)
}

fn static_frame<'a>(
    app: &'a App,
    doc: &SceneDocument,
    full_body: bool,
) -> Result<PublishedCpuFrame<'a>, String> {
    let frame = published_cpu_frame_with_body_topology(app.world(), full_body)?;
    if frame.doc != doc || frame.sample.position != 0.0 || !frame.sample.clip_id.is_empty() {
        return Err("Published CPU frame differs from requested Work/static pose".into());
    }
    Ok(frame)
}

fn sampled_reference_frame<'a>(
    app: &'a App,
    doc: &SceneDocument,
    seconds: f32,
    full_body: bool,
) -> Result<PublishedCpuFrame<'a>, String> {
    let playback = app.world().resource::<Playback>();
    if let Some(error) = &playback.error {
        return Err(error.clone());
    }
    if playback.playing || playback.seek_request.is_some() || playback.position_seconds != seconds {
        return Err(format!(
            "Published CPU frame did not reach paused sample time {seconds}s"
        ));
    }
    let expected_pose = doc.reference_pose_at(seconds).map_err(|e| e.to_string())?;
    let frame = published_cpu_frame_with_body_topology(app.world(), full_body)?;
    if frame.doc != doc
        || frame.sample.clip_id != nvwa_core::reference_motion::REFERENCE_CLIP_ID
        || frame.sample.position != seconds
        || frame.sample.source != seconds
        || !frame.sample.diagnostic.is_empty()
        || frame.sample.reference_pose.as_ref() != Some(&expected_pose)
    {
        return Err("Published CPU frame differs from requested reference-motion sample".into());
    }
    Ok(frame)
}

/// Exact admitted waist profile only. The existing CPU render admission remains
/// the authority for document validation, including static pose and appearance.
pub fn validate_static_body_work(doc: &SceneDocument) -> Result<(), String> {
    validate_export_work(doc)?;
    if doc.profile != nvwa_core::CharacterProfile::b1_character_waist() {
        return Err("Static GLB export requires the canonical B1 waist profile".into());
    }
    Ok(())
}

/// Original indexed body in model metres, with duplicate render slots retained
/// at seams. `stage_transform` maps model positions into the saved rehearsal
/// stage, including orientation, rest grounding and character scale.
pub struct StaticBodySnapshot {
    pub positions: Vec<[f32; 3]>,
    pub texcoords: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
    pub source_ids: Vec<u16>,
    pub render_slots: Vec<usize>,
    pub stage_transform: [f32; 16],
}

pub fn evaluate_static_body(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
) -> Result<StaticBodySnapshot, String> {
    use bevy::mesh::VertexAttributeValues;
    validate_static_body_work(doc)?;
    let app = prepare_static_app(doc, bytes)?;
    let frame = static_frame(&app, doc, true)?;
    if frame.sample.diagnostic != doc.character.diagnostic_pose.as_deref().unwrap_or_default()
        || frame.sample.source != 0.0
        || app.world().resource::<Playback>().playing
    {
        return Err("Published CPU frame differs from saved diagnostic pose".into());
    }
    let part = frame
        .parts
        .iter()
        .find(|part| part.name == "body")
        .ok_or("Published body absent")?;
    let source = frame
        .active
        .parts
        .first()
        .filter(|part| part.name == "body")
        .ok_or("Fitted body absent")?;
    let meshes = app.world().resource::<Assets<Mesh>>();
    let raw = meshes
        .get(&source.source_mesh)
        .ok_or("Original body mesh absent")?;
    let fitted = meshes.get(&source.mesh).ok_or("Fitted body mesh absent")?;
    let uv = match raw.attribute(Mesh::ATTRIBUTE_UV_0) {
        Some(VertexAttributeValues::Float32x2(uv))
            if uv.iter().flatten().all(|v| v.is_finite()) =>
        {
            uv
        }
        _ => return Err("Original body UVs absent or nonfinite".into()),
    };
    let raw_positions = match raw.attribute(Mesh::ATTRIBUTE_POSITION) {
        Some(VertexAttributeValues::Float32x3(positions)) => positions,
        _ => return Err("Original body positions absent".into()),
    };
    let source_vertices = &app
        .world()
        .resource::<Assets<ObjVertsAsset>>()
        .get(&source.source_vertices)
        .ok_or("Original body source vertices absent")?
        .vertices;
    let full = part
        .full_body_indices
        .as_ref()
        .ok_or("Complete body topology absent")?;
    if fitted.attribute(Mesh::ATTRIBUTE_UV_0) != raw.attribute(Mesh::ATTRIBUTE_UV_0)
        || !raw
            .indices()
            .zip(fitted.indices())
            .is_some_and(|(a, b)| a.iter().eq(b.iter()))
        || part.source_ids.len() != part.frame.positions.len()
        || uv.len() != part.source_ids.len()
        || raw_positions.len() != part.source_ids.len()
        || full.len() != 26_756 * 3
        || !part.transform.iter().all(|v| v.is_finite())
    {
        return Err("Original/fitted/published body correspondence mismatch".into());
    }
    // The original full body selection already excludes helper geometry. Keep
    // every used render slot, even if another slot has identical coordinates.
    let slots: BTreeSet<_> = full.iter().copied().collect();
    let mut remap = vec![None; part.source_ids.len()];
    let mut snapshot = StaticBodySnapshot {
        positions: Vec::with_capacity(slots.len()),
        texcoords: Vec::with_capacity(slots.len()),
        indices: Vec::with_capacity(full.len()),
        source_ids: Vec::with_capacity(slots.len()),
        render_slots: Vec::with_capacity(slots.len()),
        stage_transform: part.transform,
    };
    let mut source_positions = vec![None; 13_380];
    for slot in slots {
        let id = *part
            .source_ids
            .get(slot)
            .ok_or("Body render slot outside source binding")?;
        let id_index = usize::from(id);
        let position = part.frame.positions[slot];
        if id_index >= source_positions.len()
            || source_vertices.get(id_index).map(|v| v.to_array()) != Some(raw_positions[slot])
            || !position.iter().all(|v| v.is_finite())
            || source_positions[id_index].is_some_and(|p| p != position)
        {
            return Err("Body source correspondence or evaluated seam positions differ".into());
        }
        source_positions[id_index] = Some(position);
        remap[slot] = Some(snapshot.positions.len() as u32);
        snapshot.positions.push(position);
        // The existing OBJ loader already flips V into glTF's UV convention.
        snapshot.texcoords.push(uv[slot]);
        snapshot.source_ids.push(id);
        snapshot.render_slots.push(slot);
    }
    if source_positions.iter().any(Option::is_none) {
        return Err("Original body source vertex coverage incomplete".into());
    }
    for &slot in full {
        snapshot
            .indices
            .push(remap[slot].ok_or("Body triangle slot absent")?);
    }
    Ok(snapshot)
}

struct FittedCamera {
    view: Mat4,
    projection: Mat4,
    near: f32,
    far: f32,
    report: BodyReferenceFramingReport,
}

fn center_projected_axis(
    cam_points: &[[f64; 3]],
    axis: usize,
    c_z: f64,
    lo_init: f64,
    hi_init: f64,
) -> f64 {
    if (hi_init - lo_init).abs() <= 1e-12 {
        return 0.5 * (lo_init + hi_init);
    }
    let mut lo = lo_init;
    let mut hi = hi_init;
    for _ in 0..64 {
        let mid = 0.5 * (lo + hi);
        let mut min_q = f64::INFINITY;
        let mut max_q = f64::NEG_INFINITY;
        for p in cam_points {
            let q = (p[axis] - mid) / (c_z - p[2]);
            min_q = min_q.min(q);
            max_q = max_q.max(q);
        }
        // `min_q + max_q` strictly decreases as `mid` increases.
        if min_q + max_q > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

#[allow(clippy::too_many_arguments)]
fn fit_body_reference_camera(
    world_points: &[Vec3],
    base_rotation: Quat,
    fov_degrees: f32,
    aspect: f32,
    base_near: f32,
    base_far: f32,
    target_height_fraction: f32,
    max_width_fraction: f32,
) -> Result<FittedCamera, String> {
    if world_points.is_empty() {
        return Err("Body-reference auto-framing requires non-empty body geometry".into());
    }
    if !base_rotation.is_finite() || base_rotation.length_squared() <= 0.0 {
        return Err("Body-reference auto-framing requires a finite camera orientation".into());
    }
    if !fov_degrees.is_finite() || !(1.0..179.0).contains(&fov_degrees) {
        return Err("Body-reference auto-framing requires a valid finite FOV".into());
    }
    if !aspect.is_finite() || aspect <= 0.0 {
        return Err("Body-reference auto-framing requires a positive finite aspect ratio".into());
    }
    if !base_near.is_finite() || !base_far.is_finite() || base_near <= 0.0 || base_far <= base_near
    {
        return Err("Body-reference auto-framing requires valid finite near/far bounds".into());
    }
    if !target_height_fraction.is_finite()
        || !(0.05..1.0).contains(&target_height_fraction)
        || !max_width_fraction.is_finite()
        || !(0.05..1.0).contains(&max_width_fraction)
    {
        return Err(
            "Body-reference auto-framing requires target fractions strictly within 0.05..1.0"
                .into(),
        );
    }

    let rotation = base_rotation.normalize();
    let right = rotation * Vec3::X;
    let up = rotation * Vec3::Y;
    let back = rotation * Vec3::Z;
    let (rx, ry, rz) = (f64::from(right.x), f64::from(right.y), f64::from(right.z));
    let (ux, uy, uz) = (f64::from(up.x), f64::from(up.y), f64::from(up.z));
    let (bx, by, bz) = (f64::from(back.x), f64::from(back.y), f64::from(back.z));

    let mut cam_points = Vec::with_capacity(world_points.len());
    let (mut min_x, mut max_x) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut min_y, mut max_y) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut min_z, mut max_z) = (f64::INFINITY, f64::NEG_INFINITY);
    for &point in world_points {
        if !point.is_finite() {
            return Err("Body-reference auto-framing encountered nonfinite body geometry".into());
        }
        let (px, py, pz) = (f64::from(point.x), f64::from(point.y), f64::from(point.z));
        let x = px * rx + py * ry + pz * rz;
        let y = px * ux + py * uy + pz * uz;
        let z = px * bx + py * by + pz * bz;
        if !x.is_finite() || !y.is_finite() || !z.is_finite() {
            return Err("Body-reference auto-framing produced nonfinite camera coordinates".into());
        }
        min_x = min_x.min(x);
        max_x = max_x.max(x);
        min_y = min_y.min(y);
        max_y = max_y.max(y);
        min_z = min_z.min(z);
        max_z = max_z.max(z);
        cam_points.push([x, y, z]);
    }

    let x_span = max_x - min_x;
    let y_span = max_y - min_y;
    if !x_span.is_finite() || !y_span.is_finite() || (x_span <= 1e-6 && y_span <= 1e-6) {
        return Err("Body-reference auto-framing requires non-degenerate projected extent".into());
    }

    let h = f64::from(target_height_fraction);
    let w = f64::from(max_width_fraction);
    let fov_rad = f64::from(fov_degrees).to_radians();
    let tan_y = (fov_rad * 0.5).tan();
    let tan_x = tan_y * f64::from(aspect);
    if !tan_y.is_finite() || !tan_x.is_finite() || tan_y <= 0.0 || tan_x <= 0.0 {
        return Err(
            "Body-reference auto-framing requires positive finite projection slopes".into(),
        );
    }
    let hy = h * tan_y;
    let wx = w * tan_x;

    let mut a_y = f64::NEG_INFINITY;
    let mut b_y = f64::NEG_INFINITY;
    let mut a_x = f64::NEG_INFINITY;
    let mut b_x = f64::NEG_INFINITY;
    for &[x, y, z] in &cam_points {
        a_y = a_y.max(y + hy * z);
        b_y = b_y.max(-y + hy * z);
        a_x = a_x.max(x + wx * z);
        b_x = b_x.max(-x + wx * z);
    }

    // Closed-form exact minimum camera depth along `+back` for perspective
    // bounds `|ndc_y| <= h` and `|ndc_x| <= w`. Wide cases pull back to `c_z_x`,
    // reducing height first while keeping the full body uncropped.
    let c_z_y = (a_y + b_y) / (2.0 * hy);
    let c_z_x = (a_x + b_x) / (2.0 * wx);
    let depth_span = (max_z - min_z).max(0.0);
    let extent = x_span.max(y_span).max(depth_span);
    let min_clearance = (f64::from(base_near) * 2.0).max(extent * 1e-3).max(1e-4);
    let c_z = c_z_y.max(c_z_x).max(max_z + min_clearance);
    if !c_z.is_finite() || c_z <= max_z {
        return Err("Body-reference auto-framing produced invalid camera depth".into());
    }
    let width_limited = c_z_x > c_z_y + 1e-9 && c_z_x >= max_z + min_clearance;

    let c_x = center_projected_axis(&cam_points, 0, c_z, min_x, max_x);
    let c_y = center_projected_axis(&cam_points, 1, c_z, min_y, max_y);

    let min_depth = (c_z - max_z) as f32;
    let max_depth = (c_z - min_z) as f32;
    if !min_depth.is_finite() || !max_depth.is_finite() || min_depth <= 0.0 || max_depth < min_depth
    {
        return Err("Body-reference auto-framing produced nonfinite depth bounds".into());
    }
    let near = base_near.min(min_depth * 0.5).max(1e-5);
    let far = base_far.max(max_depth * 1.5 + 1.0);
    if !near.is_finite() || !far.is_finite() || near <= 0.0 || near >= min_depth || far <= max_depth
    {
        return Err("Body-reference auto-framing produced invalid near/far bounds".into());
    }

    let eye = Vec3::new(
        (c_x * rx + c_y * ux + c_z * bx) as f32,
        (c_x * ry + c_y * uy + c_z * by) as f32,
        (c_x * rz + c_y * uz + c_z * bz) as f32,
    );
    let z_mid = 0.5 * (min_z + max_z);
    let target = Vec3::new(
        (c_x * rx + c_y * ux + z_mid * bx) as f32,
        (c_x * ry + c_y * uy + z_mid * by) as f32,
        (c_x * rz + c_y * uz + z_mid * bz) as f32,
    );
    let distance = (c_z - z_mid) as f32;
    if !eye.is_finite() || !target.is_finite() || !distance.is_finite() || distance <= 0.0 {
        return Err("Body-reference auto-framing produced nonfinite camera transform".into());
    }

    let camera = Transform {
        translation: eye,
        rotation,
        scale: Vec3::ONE,
    };
    let view = camera.to_matrix().inverse();
    let projection = Mat4::perspective_infinite_reverse_rh(fov_degrees.to_radians(), aspect, near);
    let view_proj = projection * view;
    if !view.is_finite() || !projection.is_finite() || !view_proj.is_finite() {
        return Err("Body-reference auto-framing produced nonfinite projection matrices".into());
    }

    // Measure actual projected NDC bounds through the exact rasterization matrix.
    let (mut min_ndc_x, mut max_ndc_x) = (f32::INFINITY, f32::NEG_INFINITY);
    let (mut min_ndc_y, mut max_ndc_y) = (f32::INFINITY, f32::NEG_INFINITY);
    for &point in world_points {
        let clip = view_proj * point.extend(1.0);
        if !clip.is_finite() || clip.w <= near || clip.w >= far {
            return Err(
                "Body-reference auto-framing failed to place geometry inside perspective frustum"
                    .into(),
            );
        }
        let ndc_x = clip.x / clip.w;
        let ndc_y = clip.y / clip.w;
        if !ndc_x.is_finite() || !ndc_y.is_finite() {
            return Err("Body-reference auto-framing produced nonfinite NDC coordinates".into());
        }
        min_ndc_x = min_ndc_x.min(ndc_x);
        max_ndc_x = max_ndc_x.max(ndc_x);
        min_ndc_y = min_ndc_y.min(ndc_y);
        max_ndc_y = max_ndc_y.max(ndc_y);
    }

    let report = BodyReferenceFramingReport {
        target_height_fraction,
        max_width_fraction,
        achieved_height_fraction: 0.5 * (max_ndc_y - min_ndc_y),
        achieved_width_fraction: 0.5 * (max_ndc_x - min_ndc_x),
        horizontal_center_ndc: 0.5 * (min_ndc_x + max_ndc_x),
        vertical_center_ndc: 0.5 * (min_ndc_y + max_ndc_y),
        min_ndc_x,
        max_ndc_x,
        min_ndc_y,
        max_ndc_y,
        top_margin_fraction: 0.5 * (1.0 - max_ndc_y),
        bottom_margin_fraction: 0.5 * (min_ndc_y + 1.0),
        left_margin_fraction: 0.5 * (min_ndc_x + 1.0),
        right_margin_fraction: 0.5 * (1.0 - max_ndc_x),
        width_limited,
        camera_translation: eye.to_array(),
        target_point: target.to_array(),
        distance,
    };
    Ok(FittedCamera {
        view,
        projection,
        near,
        far,
        report,
    })
}

struct PreparedPart {
    name: &'static str,
    transform: [f32; 16],
    positions: Vec<[f32; 3]>,
    indices: Vec<usize>,
}

fn collect_body_world_points(prepared: &[PreparedPart]) -> Result<Vec<Vec3>, String> {
    let mut world_points = Vec::new();
    for part in prepared {
        if part.name != "body" {
            continue;
        }
        if !part.transform.iter().all(|v| v.is_finite()) {
            return Err("Nonfinite published stage transform".into());
        }
        let transform = Mat4::from_cols_array(&part.transform);
        let mut seen = vec![false; part.positions.len()];
        for &index in &part.indices {
            let position = part
                .positions
                .get(index)
                .ok_or("Published triangle index outside mesh")?;
            if !seen[index] {
                seen[index] = true;
                let local = Vec3::from_array(*position);
                if !local.is_finite() {
                    return Err("Nonfinite published position".into());
                }
                world_points.push(transform.transform_point3(local));
            }
        }
    }
    if world_points.is_empty() {
        return Err("Body-reference auto-framing requires non-empty body geometry".into());
    }
    Ok(world_points)
}

#[allow(clippy::too_many_arguments)]
fn render_inner(
    doc: &SceneDocument,
    bytes: BTreeMap<String, Vec<u8>>,
    width: u32,
    height: u32,
    body_reference: bool,
    level1: bool,
    sample_seconds: Option<f32>,
    framing: BodyReferenceFraming,
) -> Result<CpuImage, String> {
    if framing == BodyReferenceFraming::FitBody && !body_reference {
        return Err("Body-reference auto-framing supports body-reference mode only".into());
    }
    if let Some(seconds) = sample_seconds {
        if !body_reference {
            return Err("Sampled reference-motion export supports body-reference mode only".into());
        }
        validate_reference_motion_body_reference_work(doc, seconds)?;
    } else {
        validate_export_work(doc)?;
    }
    if !(64..=2048).contains(&width) || !(64..=2048).contains(&height) {
        return Err("CPU export dimensions must each be 64..=2048".into());
    }
    let (base_camera, base_near, base_far) =
        crate::stage::camera_geometry(&doc.stage.camera, doc.character.scale)?;
    let mut app = prepare_static_app(doc, bytes)?;
    let frame = if let Some(seconds) = sample_seconds {
        app.insert_resource(bevy::time::TimeUpdateStrategy::ManualDuration(
            Duration::ZERO,
        ));
        app.world_mut().resource_mut::<Playback>().seek_request = Some(seconds);
        app.update();
        sampled_reference_frame(&app, doc, seconds, body_reference || level1)?
    } else {
        static_frame(&app, doc, body_reference || level1)?
    };
    let mut prepared = Vec::new();
    for part in frame.parts {
        if body_reference && part.name != "body" {
            continue;
        }
        let refined = if level1 && part.name == "body" {
            Some(level1_body(&part, body_reference)?)
        } else {
            None
        };
        let (positions, indices) = match refined {
            Some((positions, indices)) => (positions, indices),
            None => {
                let indices = if body_reference {
                    part.full_body_indices
                        .ok_or("complete fitted body topology absent")?
                } else {
                    part.indices
                };
                (part.frame.positions, indices)
            }
        };
        if indices.len() % 3 != 0 || positions.is_empty() {
            return Err("Published CPU mesh has invalid triangle topology".into());
        }
        prepared.push(PreparedPart {
            name: part.name,
            transform: part.transform,
            positions,
            indices,
        });
    }
    let aspect = width as f32 / height as f32;
    let (view, projection, near, far, framing_report) = match framing {
        BodyReferenceFraming::SavedCamera => {
            let view = base_camera.to_matrix().inverse();
            // Same reverse-Z infinite RH perspective used by Bevy's PerspectiveProjection.
            let projection = Mat4::perspective_infinite_reverse_rh(
                doc.stage.camera.fov_degrees.to_radians(),
                aspect,
                base_near,
            );
            (view, projection, base_near, base_far, None)
        }
        BodyReferenceFraming::FitBody => {
            let world_points = collect_body_world_points(&prepared)?;
            let fitted = fit_body_reference_camera(
                &world_points,
                base_camera.rotation,
                doc.stage.camera.fov_degrees,
                aspect,
                base_near,
                base_far,
                BODY_REFERENCE_TARGET_HEIGHT_FRACTION,
                BODY_REFERENCE_MAX_WIDTH_FRACTION,
            )?;
            (
                fitted.view,
                fitted.projection,
                fitted.near,
                fitted.far,
                Some(fitted.report),
            )
        }
    };
    let mut raster = Raster::new(width, height);
    let mut geometry_bytes = Vec::new();
    let mut parts = Vec::new();
    for PreparedPart {
        name,
        transform: raw_transform,
        positions,
        indices,
    } in prepared
    {
        let transform = Mat4::from_cols_array(&raw_transform);
        let matrix = projection * view * transform;
        geometry_bytes.extend_from_slice(name.as_bytes());
        geometry_bytes.push(0);
        geometry_bytes.extend_from_slice(&(positions.len() as u64).to_le_bytes());
        for point in &positions {
            for v in point {
                if !v.is_finite() {
                    return Err("Nonfinite published position".into());
                }
                geometry_bytes.extend_from_slice(&v.to_le_bytes());
            }
        }
        for v in raw_transform {
            geometry_bytes.extend_from_slice(&v.to_le_bytes());
        }
        geometry_bytes.extend_from_slice(&(indices.len() as u64).to_le_bytes());
        for index in &indices {
            geometry_bytes.extend_from_slice(&(*index as u64).to_le_bytes());
        }
        for triangle in indices.chunks_exact(3) {
            let mut vertices = [Vec4::ZERO; 3];
            let mut world_points = [Vec3::ZERO; 3];
            for (i, index) in triangle.iter().enumerate() {
                let p = positions
                    .get(*index)
                    .ok_or("Published triangle index outside mesh")?;
                vertices[i] = matrix * Vec3::from_array(*p).extend(1.0);
                if body_reference {
                    world_points[i] = transform.transform_point3(Vec3::from_array(*p));
                }
                if !vertices[i].is_finite() {
                    return Err("Nonfinite projected position".into());
                }
            }
            if body_reference {
                raster.triangle_colored(vertices, far, body_reference_color(world_points));
            } else {
                raster.triangle(vertices, far);
            }
        }
        parts.push((name.into(), positions.len(), indices.len() / 3));
    }
    let covered_pixels = raster.depth.iter().filter(|z| z.is_finite()).count();
    if covered_pixels == 0 {
        return Err("Saved camera contains no visible character pixels".into());
    }
    let mut pixels = vec![255; (width * height * 3) as usize];
    for (i, z) in raster.depth.iter().enumerate() {
        if z.is_finite() {
            pixels[i * 3..i * 3 + 3].copy_from_slice(&raster.color[i]);
        }
    }
    Ok(CpuImage {
        pixels,
        geometry_bytes,
        parts,
        covered_pixels,
        view: view.to_cols_array(),
        projection: projection.to_cols_array(),
        near,
        far,
        body_reference,
        framing: framing_report,
    })
}

fn body_reference_color(world_points: [Vec3; 3]) -> [u8; 3] {
    let normal = (world_points[1] - world_points[0])
        .cross(world_points[2] - world_points[0])
        .normalize_or_zero();
    let light = Vec3::new(0.3, 0.45, 0.84).normalize();
    let shade = 0.42 + 0.58 * normal.dot(light).abs();
    [166_u8, 166, 170].map(|v| (f32::from(v) * shade).round() as u8)
}

struct Raster {
    width: u32,
    height: u32,
    depth: Vec<f64>,
    color: Vec<[u8; 3]>,
}
impl Raster {
    fn new(width: u32, height: u32) -> Self {
        Self {
            width,
            height,
            depth: vec![f64::NEG_INFINITY; (width * height) as usize],
            color: vec![[255, 255, 255]; (width * height) as usize],
        }
    }
    fn triangle(&mut self, vertices: [Vec4; 3], far: f32) {
        self.triangle_colored(vertices, far, [65, 72, 80]);
    }
    fn triangle_colored(&mut self, vertices: [Vec4; 3], far: f32, color: [u8; 3]) {
        // Homogeneous clipping: sides, reverse-Z near/far, plus the saved
        // stage's finite far distance. Clip before division to handle crossings.
        let planes: [fn(Vec4, f32) -> f32; 7] = [
            |p, _| p.x + p.w,
            |p, _| p.w - p.x,
            |p, _| p.y + p.w,
            |p, _| p.w - p.y,
            |p, _| p.z,
            |p, _| p.w - p.z,
            |p, f| f - p.w,
        ];
        let mut polygon = vertices.to_vec();
        for plane in planes {
            let input = std::mem::take(&mut polygon);
            if input.is_empty() {
                return;
            }
            let mut previous = *input.last().unwrap();
            let mut pd = plane(previous, far);
            for current in input {
                let cd = plane(current, far);
                if (pd >= 0.0) != (cd >= 0.0) {
                    polygon.push(previous.lerp(current, pd / (pd - cd)));
                }
                if cd >= 0.0 {
                    polygon.push(current);
                }
                previous = current;
                pd = cd;
            }
        }
        for i in 1..polygon.len().saturating_sub(1) {
            self.clipped([polygon[0], polygon[i], polygon[i + 1]], color);
        }
    }
    fn clipped(&mut self, points: [Vec4; 3], color: [u8; 3]) {
        let p = points.map(|v| {
            let x = f64::from(v.x) / f64::from(v.w);
            let y = f64::from(v.y) / f64::from(v.w);
            [
                (x + 1.0) * 0.5 * f64::from(self.width),
                (1.0 - y) * 0.5 * f64::from(self.height),
                f64::from(v.z) / f64::from(v.w),
            ]
        });
        if p.iter().flatten().any(|v| !v.is_finite()) {
            return;
        }
        fn edge(a: [f64; 3], b: [f64; 3], x: f64, y: f64) -> f64 {
            (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
        }
        let area = edge(p[0], p[1], p[2][0], p[2][1]);
        if area.abs() < 1e-12 {
            return;
        }
        let min_x = p
            .iter()
            .map(|p| p[0])
            .fold(f64::INFINITY, f64::min)
            .floor()
            .max(0.0) as u32;
        let max_x = p
            .iter()
            .map(|p| p[0])
            .fold(f64::NEG_INFINITY, f64::max)
            .ceil()
            .min(f64::from(self.width)) as u32;
        let min_y = p
            .iter()
            .map(|p| p[1])
            .fold(f64::INFINITY, f64::min)
            .floor()
            .max(0.0) as u32;
        let max_y = p
            .iter()
            .map(|p| p[1])
            .fold(f64::NEG_INFINITY, f64::max)
            .ceil()
            .min(f64::from(self.height)) as u32;
        for y in min_y..max_y {
            for x in min_x..max_x {
                let px = f64::from(x) + 0.5;
                let py = f64::from(y) + 0.5;
                let a = edge(p[1], p[2], px, py) / area;
                let b = edge(p[2], p[0], px, py) / area;
                let c = 1.0 - a - b;
                if a >= 0.0 && b >= 0.0 && c >= 0.0 {
                    let z = a * p[0][2] + b * p[1][2] + c * p[2][2];
                    let index = (y * self.width + x) as usize;
                    if z > self.depth[index] {
                        self.depth[index] = z;
                        self.color[index] = color;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clips_near_crossings_rejects_behind_and_depth_is_order_independent() {
        let tri = [
            Vec4::new(-0.8, -0.8, 0.5, 1.0),
            Vec4::new(0.8, -0.8, 0.5, 1.0),
            Vec4::new(0.0, 0.8, 0.5, 1.0),
        ];
        let mut a = Raster::new(64, 64);
        a.triangle(tri, 10.0);
        assert!(a.depth.iter().any(|z| z.is_finite()));
        let behind = tri.map(|v| Vec4::new(v.x, v.y, 0.5, -1.0));
        let before = a.depth.clone();
        a.triangle(behind, 10.0);
        assert_eq!(a.depth, before);
        let mut crossing = tri;
        crossing[2].z = 2.0;
        let mut b = Raster::new(64, 64);
        b.triangle(crossing, 10.0);
        assert!(b.depth.iter().any(|z| z.is_finite()));
        let closer = tri.map(|mut v| {
            v.z = 0.8;
            v
        });
        let mut c = Raster::new(64, 64);
        c.triangle(closer, 10.0);
        c.triangle(tri, 10.0);
        a.triangle(closer, 10.0);
        assert_eq!(a.depth, c.depth);
    }
    #[test]
    fn camera_projection_matches_bevy() {
        use bevy::camera::CameraProjection;
        let p = PerspectiveProjection {
            fov: 36.0_f32.to_radians(),
            aspect_ratio: 1280.0 / 720.0,
            near: 0.05,
            far: 250.0,
            ..default()
        };
        assert_eq!(
            p.get_clip_from_view(),
            Mat4::perspective_infinite_reverse_rh(p.fov, p.aspect_ratio, p.near)
        );
    }

    #[test]
    fn reference_motion_validation_is_narrow_to_v2_in_range_and_no_clamping() {
        let mut v2 =
            SceneDocument::from_profile(nvwa_core::CharacterProfile::b1_character()).unwrap();
        // Default V2 authored rehearsal clip is rejected by both static and sampled validators.
        assert!(validate_export_work(&v2).is_err());
        assert!(validate_reference_motion_body_reference_work(&v2, 0.0).is_err());
        // Static empty-timeline V2 is accepted by static validator and rejected by sampled validator.
        v2.timeline.clear();
        assert!(validate_export_work(&v2).is_ok());
        assert!(validate_reference_motion_body_reference_work(&v2, 0.0).is_err());
        // Saved bilateral reference motion on V2 is accepted strictly within 0..=duration.
        let motion: nvwa_core::reference_motion::ReferenceMotion =
            serde_json::from_value(serde_json::json!({
                "duration_seconds": 3.0,
                "rotations": {
                    "thigh_l": {"axis": [1, 0, 0], "keys": [{"seconds": 0, "degrees": 0}, {"seconds": 3, "degrees": -85}]},
                    "thigh_r": {"axis": [1, 0, 0], "keys": [{"seconds": 0, "degrees": 0}, {"seconds": 3, "degrees": -85}]},
                    "calf_l": {"axis": [1, 0, 0], "keys": [{"seconds": 0, "degrees": 0}, {"seconds": 3, "degrees": 85}]},
                    "calf_r": {"axis": [1, 0, 0], "keys": [{"seconds": 0, "degrees": 0}, {"seconds": 3, "degrees": 85}]}
                },
                "pelvis_offsets": [
                    {"seconds": 0, "offset_metres": [0, 0, 0]},
                    {"seconds": 3, "offset_metres": [0, 0, 0]}
                ]
            }))
            .unwrap();
        let mut editor = nvwa_core::Editor::new(v2).unwrap();
        editor
            .apply(nvwa_core::CommandEnvelope {
                command_id: "ref-motion".into(),
                expected_revision: 0,
                command: nvwa_core::Command::SetReferenceMotion { motion },
            })
            .unwrap();
        let mut ref_doc = editor.document().clone();
        assert!(validate_export_work(&ref_doc).is_err());
        for t in [0.0, 1.5, 3.0] {
            assert!(validate_reference_motion_body_reference_work(&ref_doc, t).is_ok());
        }
        for bad in [-0.001, 3.001, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            assert!(validate_reference_motion_body_reference_work(&ref_doc, bad).is_err());
        }
        ref_doc.character.appearance =
            nvwa_core::CharacterAppearance::b1_cc0_for(&ref_doc.profile.backend, true, true, true)
                .unwrap();
        assert!(validate_reference_motion_body_reference_work(&ref_doc, 1.5).is_err());
        // Static V5 and V15 profiles stay outside sampled reference-motion export.
        let waist =
            SceneDocument::from_profile(nvwa_core::CharacterProfile::b1_character_waist()).unwrap();
        assert!(validate_reference_motion_body_reference_work(&waist, 0.0).is_err());
        let belly =
            SceneDocument::from_profile(nvwa_core::CharacterProfile::b1_character_belly_shape())
                .unwrap();
        assert!(validate_reference_motion_body_reference_work(&belly, 0.0).is_err());
    }

    #[test]
    fn body_reference_framing_fits_height_centers_horizontally_and_uses_perspective() {
        // Asymmetric 3D points with strong perspective depth difference:
        // naive AABB midpoint would leave the nearer limbs off-center in NDC.
        let points = [
            Vec3::new(-0.35, 0.0, -0.25),
            Vec3::new(0.60, 0.0, 0.45),
            Vec3::new(-0.20, 1.72, 0.10),
            Vec3::new(0.45, 1.68, -0.20),
            Vec3::new(0.85, 1.15, 0.55),
        ];
        let mut cam = nvwa_core::StageCamera::full_body();
        for (az, el) in [(0.0, 0.0), (16.0, 8.0), (90.0, 0.0)] {
            cam.azimuth_degrees = az;
            cam.elevation_degrees = el;
            let (base, near, far) = crate::stage::camera_geometry(&cam, 1.0).unwrap();
            let fitted = fit_body_reference_camera(
                &points,
                base.rotation,
                cam.fov_degrees,
                16.0 / 9.0,
                near,
                far,
                BODY_REFERENCE_TARGET_HEIGHT_FRACTION,
                BODY_REFERENCE_MAX_WIDTH_FRACTION,
            )
            .unwrap();
            let r = fitted.report;
            assert!(!r.width_limited, "az={az} el={el}");
            assert!(
                (r.achieved_height_fraction - 0.85).abs() < 1e-4,
                "az={az} el={el} got {}",
                r.achieved_height_fraction
            );
            assert!(
                r.horizontal_center_ndc.abs() < 1e-4,
                "az={az} el={el} cx={}",
                r.horizontal_center_ndc
            );
            assert!(
                r.vertical_center_ndc.abs() < 1e-4,
                "az={az} el={el} cy={}",
                r.vertical_center_ndc
            );
            assert!(r.top_margin_fraction >= 0.074 && r.bottom_margin_fraction >= 0.074);
            assert!(r.left_margin_fraction >= 0.074 && r.right_margin_fraction >= 0.074);
            assert!(r.min_ndc_x > -0.86 && r.max_ndc_x < 0.86);
            assert!(r.min_ndc_y > -0.86 && r.max_ndc_y < 0.86);
        }
    }

    #[test]
    fn body_reference_framing_width_limited_reduces_height_and_stays_uncropped() {
        // Wide outstretched limb span rendered in a narrow portrait aspect.
        let wide_limbs = [
            Vec3::new(-0.95, 1.35, 0.15),
            Vec3::new(0.95, 1.35, -0.10),
            Vec3::new(-0.12, 0.0, 0.0),
            Vec3::new(0.12, 1.70, 0.0),
        ];
        let mut cam = nvwa_core::StageCamera::full_body();
        cam.azimuth_degrees = 0.0;
        cam.elevation_degrees = 0.0;
        let (base, near, far) = crate::stage::camera_geometry(&cam, 1.0).unwrap();
        let fitted = fit_body_reference_camera(
            &wide_limbs,
            base.rotation,
            cam.fov_degrees,
            96.0 / 320.0,
            near,
            far,
            BODY_REFERENCE_TARGET_HEIGHT_FRACTION,
            BODY_REFERENCE_MAX_WIDTH_FRACTION,
        )
        .unwrap();
        let r = fitted.report;
        assert!(r.width_limited);
        assert!((r.achieved_width_fraction - 0.85).abs() < 1e-4);
        assert!(r.achieved_height_fraction < 0.50);
        assert!(r.achieved_height_fraction > 0.10);
        assert!(r.horizontal_center_ndc.abs() < 1e-4);
        assert!(r.vertical_center_ndc.abs() < 1e-4);
        assert!(r.left_margin_fraction >= 0.074 && r.right_margin_fraction >= 0.074);
        assert!(r.top_margin_fraction > 0.25 && r.bottom_margin_fraction > 0.25);
    }

    #[test]
    fn body_reference_framing_handles_empty_degenerate_nonfinite_and_depth_extremes() {
        let valid_box = [Vec3::new(-0.5, 0.0, 0.0), Vec3::new(0.5, 1.7, 0.0)];
        let id = Quat::IDENTITY;
        // Empty, single-point, Z-only degenerate, and nonfinite point sets reject.
        assert!(fit_body_reference_camera(&[], id, 36.0, 1.0, 0.05, 250.0, 0.85, 0.85).is_err());
        assert!(
            fit_body_reference_camera(
                &[Vec3::new(0.0, 1.0, 0.0)],
                id,
                36.0,
                1.0,
                0.05,
                250.0,
                0.85,
                0.85
            )
            .is_err()
        );
        assert!(
            fit_body_reference_camera(
                &[Vec3::new(0.0, 1.0, -1.0), Vec3::new(0.0, 1.0, 2.0)],
                id,
                36.0,
                1.0,
                0.05,
                250.0,
                0.85,
                0.85
            )
            .is_err()
        );
        for bad in [
            Vec3::new(f32::NAN, 0.0, 0.0),
            Vec3::new(0.0, f32::INFINITY, 0.0),
            Vec3::new(0.0, 0.0, f32::NEG_INFINITY),
        ] {
            let pts = [valid_box[0], valid_box[1], bad];
            assert!(
                fit_body_reference_camera(&pts, id, 36.0, 1.0, 0.05, 250.0, 0.85, 0.85).is_err()
            );
        }
        // Invalid camera/projection/fraction inputs reject consistently.
        assert!(
            fit_body_reference_camera(
                &valid_box,
                Quat::from_xyzw(0.0, 0.0, 0.0, 0.0),
                36.0,
                1.0,
                0.05,
                250.0,
                0.85,
                0.85
            )
            .is_err()
        );
        assert!(
            fit_body_reference_camera(
                &valid_box,
                Quat::from_xyzw(f32::NAN, 0.0, 0.0, 1.0),
                36.0,
                1.0,
                0.05,
                250.0,
                0.85,
                0.85
            )
            .is_err()
        );
        for (fov, aspect, near, far, h, w) in [
            (0.0, 1.0, 0.05, 250.0, 0.85, 0.85),
            (180.0, 1.0, 0.05, 250.0, 0.85, 0.85),
            (f32::NAN, 1.0, 0.05, 250.0, 0.85, 0.85),
            (36.0, 0.0, 0.05, 250.0, 0.85, 0.85),
            (36.0, f32::INFINITY, 0.05, 250.0, 0.85, 0.85),
            (36.0, 1.0, 0.0, 250.0, 0.85, 0.85),
            (36.0, 1.0, 10.0, 10.0, 0.85, 0.85),
            (36.0, 1.0, 0.05, 250.0, 1.0, 0.85),
            (36.0, 1.0, 0.05, 250.0, 0.85, 0.0),
        ] {
            assert!(
                fit_body_reference_camera(&valid_box, id, fov, aspect, near, far, h, w).is_err()
            );
        }
        // Extreme forward needle stays safely ahead of near plane and uncropped.
        let needle = [
            Vec3::new(0.0, 0.0, 0.0),
            Vec3::new(0.0, 1.0, 0.0),
            Vec3::new(0.0, 0.5, 100.0),
        ];
        let fitted =
            fit_body_reference_camera(&needle, id, 36.0, 1.0, 0.05, 250.0, 0.85, 0.85).unwrap();
        assert!(fitted.report.achieved_height_fraction <= 0.85 + 1e-4);
        assert!(fitted.report.top_margin_fraction >= 0.074);
        assert!(fitted.report.bottom_margin_fraction >= 0.074);
        assert!(fitted.near > 0.0 && fitted.far > fitted.near);
    }
}
