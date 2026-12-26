//! Ordinary CPU acceptance for a generated GLB through the real NvWa runtime.
//! This test has no window, GPU renderer, file downloads or persistent outputs.
//! The separate visual Studio demo is not part of this test.
#![cfg(not(target_arch = "wasm32"))]

#[path = "support/synthetic_glb.rs"]
mod synthetic;

use bevy::{
    asset::{
        AssetMetaCheck,
        io::{
            AssetSourceBuilder, AssetSourceId,
            memory::{Dir, MemoryAssetReader},
        },
    },
    mesh::{
        VertexAttributeValues,
        morph::{MeshMorphWeights, MorphWeights},
        skinning::{SkinnedMesh, SkinnedMeshInverseBindposes},
    },
    prelude::*,
};
use nvwa_core::{Command, SceneDocument, StageCamera, TimelineClip};
use nvwa_runtime::{
    EditorState, NvwaRuntimePlugin, Playback, RuntimeStatus, SceneCamera, StageViewOverride,
    StartupDocumentPolicy, register_b1_asset_source,
};
use std::{
    path::Path,
    time::{Duration, Instant},
};
use synthetic::{DEFAULTS, NAMES, POSE};

struct Geometry {
    vertices: Vec<Vec3>,
    weights: Vec<f32>,
    joints: Vec<Mat4>,
}

/// CPU witness calculated from the imported Bevy mesh and actual runtime
/// morph/skin components, in the same morph-before-skin order as the shader.
fn geometry(world: &mut World) -> Geometry {
    let mut query = world.query::<(&Mesh3d, &SkinnedMesh, &MeshMorphWeights)>();
    let (mesh, skin, morph) = query
        .single(world)
        .expect("one synthetic skinned primitive");
    let MeshMorphWeights::Reference(entity) = morph else {
        panic!("GLB primitive must reference the imported parent morph weights");
    };
    let morph = world.get::<MorphWeights>(*entity).unwrap();
    let weights = morph.weights().to_vec();
    let meshes = world.resource::<Assets<Mesh>>();
    let mesh = meshes.get(&mesh.0).unwrap();
    assert_eq!(mesh.morph_target_names().unwrap(), NAMES);
    let Some(VertexAttributeValues::Float32x3(positions)) =
        mesh.attribute(Mesh::ATTRIBUTE_POSITION)
    else {
        panic!("missing imported positions");
    };
    let Some(VertexAttributeValues::Uint16x4(indices)) =
        mesh.attribute(Mesh::ATTRIBUTE_JOINT_INDEX)
    else {
        panic!("missing imported joint indices");
    };
    let Some(VertexAttributeValues::Float32x4(influences)) =
        mesh.attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT)
    else {
        panic!("missing imported joint influences");
    };
    let deltas = mesh.morph_targets().unwrap();
    let count = positions.len();
    assert_eq!(count, 6);
    assert_eq!(weights.len(), NAMES.len());
    assert_eq!(deltas.len(), count * weights.len());
    assert_eq!(indices.len(), count);
    assert_eq!(influences.len(), count);
    for target in deltas.chunks_exact(count) {
        assert!(target.iter().any(|delta| delta.position.length() > 0.1));
    }
    assert!(
        deltas[..count]
            .iter()
            .zip(&deltas[count..])
            .all(|(a, b)| { a.position.length() < 1e-6 || b.position.length() < 1e-6 })
    );
    let binds = world.resource::<Assets<SkinnedMeshInverseBindposes>>();
    let binds = binds.get(&skin.inverse_bindposes).unwrap();
    let names: Vec<_> = skin
        .joints
        .iter()
        .map(|joint| world.get::<Name>(*joint).unwrap().as_str())
        .collect();
    assert_eq!(names, ["Root", "Right Shoulder"]);
    let joints: Vec<_> = skin
        .joints
        .iter()
        .map(|joint| world.get::<GlobalTransform>(*joint).unwrap().to_matrix())
        .collect();
    let matrices: Vec<_> = joints
        .iter()
        .zip(binds.iter())
        .map(|(joint, bind)| *joint * *bind)
        .collect();
    let vertices: Vec<Vec3> = positions
        .iter()
        .enumerate()
        .map(|(i, point)| {
            let mut local = Vec3::from(*point);
            for (target, weight) in weights.iter().enumerate() {
                local += deltas[target * count + i].position * *weight;
            }
            indices[i]
                .iter()
                .zip(influences[i])
                .map(|(index, weight)| {
                    if weight == 0.0 {
                        Vec3::ZERO
                    } else {
                        matrices[*index as usize].transform_point3(local) * weight
                    }
                })
                .sum()
        })
        .collect();
    assert!(vertices.iter().all(|vertex| vertex.is_finite()));
    Geometry {
        vertices,
        weights,
        joints,
    }
}

fn vertex_delta(a: &Geometry, b: &Geometry) -> f32 {
    a.vertices
        .iter()
        .zip(&b.vertices)
        .map(|(a, b)| a.distance(*b))
        .fold(0.0, f32::max)
}

fn matrix_delta(a: Mat4, b: Mat4) -> f32 {
    a.to_cols_array()
        .iter()
        .zip(b.to_cols_array())
        .map(|(x, y)| (x - y).abs())
        .fold(0.0, f32::max)
}

fn until(app: &mut App, predicate: impl Fn(&World) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(15);
    while !predicate(app.world()) && Instant::now() < deadline {
        app.update();
        let status = app.world().resource::<RuntimeStatus>();
        assert!(
            status.error.is_none()
                && status.stage_error.is_none()
                && status.appearance_error.is_none(),
            "{status:?}"
        );
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(
        predicate(app.world()),
        "synthetic runtime did not become ready: {:?}",
        app.world().resource::<RuntimeStatus>()
    );
}

#[test]
fn generated_profile_preserves_exact_names_defaults_and_digest() {
    let bytes = synthetic::generate();
    let profile = synthetic::profile(&bytes);
    assert_eq!(
        profile
            .parameters
            .iter()
            .map(|p| p.id.as_str())
            .collect::<Vec<_>>(),
        NAMES
    );
    assert_eq!(
        profile
            .parameters
            .iter()
            .map(|p| p.morph_index)
            .collect::<Vec<_>>(),
        [0, 1]
    );
    assert_eq!(
        profile
            .parameters
            .iter()
            .map(|p| p.default)
            .collect::<Vec<_>>(),
        DEFAULTS
    );
    assert_eq!(
        profile
            .clips
            .iter()
            .map(|c| (c.id.as_str(), c.duration_seconds))
            .collect::<Vec<_>>(),
        [("idle", 1.0), (POSE, 1.0)]
    );
    let mut changed = bytes.clone();
    *changed.last_mut().unwrap() ^= 1;
    assert_eq!(
        profile.validate_asset_bytes(&changed).unwrap_err().code,
        "asset_hash_mismatch"
    );
    let document = SceneDocument::from_profile(profile).unwrap();
    assert_eq!(document.character.parameters[NAMES[0]], DEFAULTS[0]);
    assert_eq!(document.character.parameters[NAMES[1]], DEFAULTS[1]);
    assert_eq!(
        SceneDocument::from_json(&document.to_json().unwrap()).unwrap(),
        document
    );
}

#[test]
fn generated_glb_uses_production_runtime_for_morph_pose_and_fixed_cameras() {
    let bytes = synthetic::generate();
    let profile = synthetic::profile(&bytes);
    let mut document = SceneDocument::from_profile(profile.clone()).unwrap();
    document.stage.floor.visible = false;
    document.stage.floor.shadows = false;
    document.stage.camera = StageCamera {
        azimuth_degrees: 0.0,
        elevation_degrees: 5.0,
        distance: 4.8,
        target_height: 1.0,
        fov_degrees: 34.0,
    };
    let dir = Dir::default();
    dir.insert_asset(Path::new(&profile.asset_path), bytes);
    let reader = MemoryAssetReader { root: dir };
    // Same CPU plugin setup used by the production-plugin GLB regression in
    // nvwa-runtime. No alternate loader or mock of the editor mirror.
    let mut app = App::new();
    register_b1_asset_source(&mut app);
    app.register_asset_source(
        AssetSourceId::Default,
        AssetSourceBuilder::new(move || Box::new(reader.clone())),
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
        bevy::gltf::GltfPlugin::default(),
    ))
    .init_asset::<StandardMaterial>()
    .add_plugins(NvwaRuntimePlugin)
    .insert_resource(StartupDocumentPolicy::WaitForOpen);
    app.finish();
    app.cleanup();
    app.update();
    app.world_mut()
        .resource_mut::<EditorState>()
        .request_open(document.clone())
        .unwrap();
    until(&mut app, |world| {
        let status = world.resource::<RuntimeStatus>();
        status.ready && status.active_animations > 0
    });
    let status = app.world().resource::<RuntimeStatus>();
    assert_eq!(
        (
            status.meshes,
            status.skins,
            status.joints,
            status.morph_weights
        ),
        (1, 1, 2, 2)
    );
    assert_eq!(
        app.world().resource::<EditorState>().document().unwrap(),
        &document
    );
    app.world_mut().resource_mut::<Playback>().playing = false;
    app.update();
    let initial = geometry(app.world_mut());
    assert_eq!(initial.weights, DEFAULTS);

    // The Studio slider calls the same production preview/commit boundary.
    let mut parameters = document.character.parameters.clone();
    parameters.insert(NAMES[0].into(), 0.85);
    app.world_mut()
        .resource_mut::<EditorState>()
        .preview_parameters(parameters.clone())
        .unwrap();
    app.update();
    let preview = geometry(app.world_mut());
    assert_eq!(preview.weights, [0.85, DEFAULTS[1]]);
    assert_eq!(
        app.world().resource::<EditorState>().document().unwrap(),
        &document
    );
    assert!(vertex_delta(&initial, &preview) > 0.08);
    assert!(matrix_delta(initial.joints[1], preview.joints[1]) < 1e-5);
    app.world_mut()
        .resource_mut::<EditorState>()
        .commit_preview()
        .unwrap();
    app.update();
    let shaped = geometry(app.world_mut());
    assert_eq!(shaped.weights, preview.weights);
    assert!(vertex_delta(&preview, &shaped) < 1e-5);
    assert_eq!(
        app.world()
            .resource::<EditorState>()
            .document()
            .unwrap()
            .revision,
        1
    );

    // The Studio single-action selector issues this existing timeline command.
    app.world_mut()
        .resource_mut::<EditorState>()
        .apply(Command::SetTimeline {
            clips: vec![TimelineClip {
                id: "timeline-1".into(),
                clip_id: POSE.into(),
                start_seconds: 0.0,
                duration_seconds: 1.0,
                speed: 1.0,
                looping: true,
            }],
        })
        .unwrap();
    until(&mut app, |world| {
        world.resource::<Playback>().clip_id == POSE
    });
    app.update();
    let posed = geometry(app.world_mut());
    assert_eq!(posed.weights, shaped.weights);
    assert!(matrix_delta(shaped.joints[0], posed.joints[0]) < 1e-5);
    assert!(matrix_delta(shaped.joints[1], posed.joints[1]) > 0.2);
    assert!(vertex_delta(&shaped, &posed) > 0.15);
    let finalized = app
        .world()
        .resource::<EditorState>()
        .document()
        .unwrap()
        .clone();
    assert_eq!(finalized.revision, 2);
    assert_eq!(finalized.character.parameters, parameters);
    assert_eq!(finalized.timeline[0].clip_id, POSE);
    assert_eq!(
        SceneDocument::from_json(&finalized.to_json().unwrap()).unwrap(),
        finalized
    );

    // Verify the production camera mirror at the three fixed angles. This is
    // a geometry and state witness; only the separate visual demo reads pixels.
    let mut previous = None;
    for azimuth in [0.0_f32, 65.0, 145.0] {
        let mut expected = finalized.stage.camera.clone();
        expected.azimuth_degrees = azimuth;
        app.world_mut()
            .resource_scope(|world, mut view: Mut<StageViewOverride>| {
                view.set(world.resource::<EditorState>(), expected.clone())
                    .unwrap();
            });
        app.update();
        let actual = {
            let world = app.world_mut();
            let mut query = world.query_filtered::<&GlobalTransform, With<SceneCamera>>();
            query.single(world).unwrap().to_matrix()
        };
        let (az, el) = (
            azimuth.to_radians(),
            expected.elevation_degrees.to_radians(),
        );
        let target = Vec3::Y * expected.target_height;
        let position = target
            + Vec3::new(az.sin() * el.cos(), el.sin(), az.cos() * el.cos()) * expected.distance;
        assert!(
            matrix_delta(
                actual,
                Transform::from_translation(position)
                    .looking_at(target, Vec3::Y)
                    .to_matrix()
            ) < 1e-4
        );
        if let Some(previous) = previous {
            assert!(matrix_delta(actual, previous) > 0.1);
        }
        previous = Some(actual);
        app.update();
        let world = app.world_mut();
        let mut query = world.query_filtered::<&GlobalTransform, With<SceneCamera>>();
        assert!(matrix_delta(actual, query.single(world).unwrap().to_matrix()) < 1e-5);
        let current = geometry(world);
        assert_eq!(current.weights, posed.weights);
        assert!(vertex_delta(&current, &posed) < 1e-5);
        assert_eq!(
            world.resource::<EditorState>().document().unwrap(),
            &finalized
        );
        assert!(!world.resource::<Playback>().playing);
    }
}
