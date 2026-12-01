//! Saved appearance binds only the current production B1 body. It owns every
//! generated accessory mesh/material/image and restores the original body UV/material.
mod assets;
mod eyebrows;
mod geometry;
use crate::{
    EditorState, RuntimeStatus,
    b1::{
        AppearanceFit, AppearanceFrame, appearance_fit, appearance_frame, appearance_identity,
        last_display_frame, uses_fitted_publication, validate_fitted_publication,
    },
};
use bevy::{
    asset::RenderAssetUsages,
    light::NotShadowCaster,
    math::DMat4,
    mesh::{Indices, PrimitiveTopology, VertexAttributeValues},
    prelude::*,
    render::render_resource::{Face, TextureFormat},
};
use nvwa_core::{B1AppearanceSet, B1Eyebrows, CharacterAppearance, appearance_sha256};
use serde_json::{Value, json};

#[derive(Resource, Clone, Debug, Default)]
pub struct AppearanceStatus {
    pub requested: CharacterAppearance,
    /// Invalidated on any pending/error binding. Never a stale successful selection.
    pub applied: Option<CharacterAppearance>,
    pub generation: Option<u64>,
    pub revision: Option<u64>,
    pub character_entity: Option<String>,
    pub body_entity: Option<String>,
    pub ready: bool,
    pub pending: bool,
    /// Last validated CPU display resources only; never current/applied/ready or GPU evidence.
    pub retained: bool,
    pub error: Option<String>,
}
#[derive(Clone, PartialEq)]
struct Key {
    set: Option<B1AppearanceSet>,
    generation: u64,
    character: Entity,
    body: Entity,
    mesh: Handle<Mesh>,
    flags: (bool, bool, bool),
    iris_srgb: Option<[u8; 3]>,
    eyebrows: Option<B1Eyebrows>,
}
impl Key {
    fn new(frame: &AppearanceFrame, appearance: &CharacterAppearance) -> Self {
        Self {
            set: appearance.b1_set(),
            generation: frame.generation,
            character: frame.character,
            body: frame.body,
            mesh: frame.mesh.clone(),
            flags: appearance.b1_flags().unwrap_or((false, false, false)),
            iris_srgb: appearance.iris_srgb(),
            eyebrows: appearance.eyebrows(),
        }
    }

    fn matches_frame(&self, frame: &AppearanceFrame) -> bool {
        self.set.is_none_or(|set| set.base() == frame.base)
            && self.generation == frame.generation
            && self.character == frame.character
            && self.body == frame.body
            && self.mesh == frame.mesh
    }
}
struct Texture {
    handle: Handle<Image>,
    pixels_sha: String,
    size: u32,
}
struct SkinBinding {
    entity: Entity,
    mesh: Handle<Mesh>,
    baseline: Handle<StandardMaterial>,
    material: Handle<StandardMaterial>,
    texture: Texture,
    original_uv: Option<VertexAttributeValues>,
    uv: Vec<[f32; 2]>,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Role {
    Eyes,
    Hair,
    Eyebrows,
}
impl Role {
    fn name(self) -> &'static str {
        match self {
            Self::Eyes => "eyes",
            Self::Hair => "hair",
            Self::Eyebrows => "eyebrows",
        }
    }
}
struct Live {
    role: Role,
    entity: Entity,
    mesh: Handle<Mesh>,
    material: Handle<StandardMaterial>,
    texture: Texture,
    rest: Vec<[f64; 3]>,
    normals: Vec<[f64; 3]>,
    weights: Vec<Vec<(usize, f64)>>,
    obj: geometry::Obj,
}
#[derive(Resource, Default)]
pub(super) struct AppearanceRuntime {
    running_serial: Option<u64>,
    running_buffers: Vec<(Entity, Handle<Mesh>, Vec<[f32; 3]>, Vec<[f32; 3]>)>,
    authenticated: Option<B1AppearanceSet>,
    key: Option<Key>,
    skin: Option<SkinBinding>,
    live: Vec<Live>,
    failed: Option<(Key, u64, String)>,
    // A real binding failure stays visible during preparation, including after disposal.
    retained_error: Option<String>,
}
fn hash(value: Value) -> Result<String, String> {
    Ok(appearance_sha256(
        &serde_json::to_vec(&value).map_err(|e| e.to_string())?,
    ))
}
fn texture(world: &mut World, image: Image, size: u32) -> Result<Texture, String> {
    let pixels_sha = appearance_sha256(
        image
            .data
            .as_ref()
            .ok_or("appearance: decoded CPU pixels absent")?,
    );
    Ok(Texture {
        handle: world.resource_mut::<Assets<Image>>().add(image),
        pixels_sha,
        size,
    })
}
/// All material policy lives here so a reviewed future policy has one boundary.
fn accessory_material(image: Handle<Image>, role: Role) -> StandardMaterial {
    StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(image),
        perceptual_roughness: if role == Role::Eyebrows { 0.82 } else { 0.7 },
        reflectance: if role == Role::Eyebrows { 0.0 } else { 0.5 },
        metallic: 0.,
        alpha_mode: if role == Role::Eyebrows {
            AlphaMode::Blend
        } else {
            AlphaMode::Mask(0.5)
        },
        cull_mode: (role == Role::Eyes).then_some(Face::Back),
        double_sided: role != Role::Eyes,
        ..default()
    }
}
fn dispose(world: &mut World, state: &mut AppearanceRuntime) -> Result<(), String> {
    let mut errors = vec![];
    if let Some(skin) = state.skin.take() {
        if let Some(mut mesh) = world.resource_mut::<Assets<Mesh>>().get_mut(&skin.mesh) {
            match skin.original_uv {
                Some(uv) => {
                    mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, uv);
                }
                None => {
                    mesh.remove_attribute(Mesh::ATTRIBUTE_UV_0);
                }
            }
        }
        if world.get_entity(skin.entity).is_ok() {
            if world
                .get::<Mesh3d>(skin.entity)
                .is_some_and(|m| m.0 == skin.mesh)
            {
                if let Ok(mut entity) = world.get_entity_mut(skin.entity) {
                    entity.insert(MeshMaterial3d(skin.baseline));
                }
            } else {
                errors.push("appearance: body mesh binding changed during restoration".to_string());
            }
        }
        world
            .resource_mut::<Assets<StandardMaterial>>()
            .remove(skin.material.id());
        world
            .resource_mut::<Assets<Image>>()
            .remove(skin.texture.handle.id());
    }
    for live in state.live.drain(..) {
        let _ = world.despawn(live.entity);
        world.resource_mut::<Assets<Mesh>>().remove(live.mesh.id());
        world
            .resource_mut::<Assets<StandardMaterial>>()
            .remove(live.material.id());
        world
            .resource_mut::<Assets<Image>>()
            .remove(live.texture.handle.id());
    }
    state.key = None;
    state.running_buffers.clear();
    state.running_serial = None;
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}
fn matrices(frame: &AppearanceFrame) -> Result<Vec<DMat4>, String> {
    if frame.bones.len() != 53 {
        return Err("appearance: exact53 actual bones required".into());
    }
    frame
        .bones
        .iter()
        .map(|b| {
            let m = DMat4::from_cols_array(&b.skin.map(f64::from));
            if !m.is_finite() || !m.determinant().is_finite() || m.determinant().abs() < 1e-12 {
                return Err("appearance: actual skin matrix singular/nonfinite".into());
            }
            Ok(m)
        })
        .collect()
}
type PreparedAccessory = (
    geometry::Prepared,
    Vec<[f64; 3]>,
    Vec<Vec<(usize, f64)>>,
    Vec<[f64; 3]>,
    Vec<[f32; 3]>,
    Vec<[f32; 3]>,
    Image,
);
fn prepare(
    frame: &AppearanceFrame,
    fit: &AppearanceFit,
    key: &Key,
) -> Result<(Option<Image>, Vec<PreparedAccessory>), String> {
    let set = key.set.ok_or("appearance: selected set absent")?;
    let flags = key.flags;
    let matrices = matrices(frame)?;
    // Decode, fit, transfer, and skin every selected role before allocating or publishing.
    let skin_image = if flags.0 {
        Some(assets::decode(
            assets::payload(
                set,
                "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
            )?,
            2048,
        )?)
    } else {
        None
    };
    let mut prepared = vec![];
    if flags.1 || flags.2 || key.eyebrows.is_some() {
        let cage = geometry::cage(&fit.source_ids, &fit.rest)?;
        let bone_names: Vec<_> = frame.bones.iter().map(|b| b.name.clone()).collect();
        let source = geometry::weights(&bone_names)?;
        let mut accessories = geometry::prepare(set, flags.1, flags.2)?;
        if key.eyebrows.is_some() {
            if set != B1AppearanceSet::V4 {
                return Err("appearance: eyebrow001 requires the standard V4 set".into());
            }
            accessories.push(geometry::prepare_eyebrows()?);
        }
        for p in accessories {
            let (mut rest, _scales) = geometry::fit(&p.mapping, &cage)?;
            let weights = geometry::transfer(&p.mapping, &source)?;
            let mut image = assets::decode(p.png, p.size)?;
            if let Some(brows) = key.eyebrows.filter(|_| p.role == Role::Eyebrows) {
                let head = bone_names
                    .iter()
                    .position(|name| name == "head")
                    .ok_or("appearance: eyebrow head bone absent")?;
                if weights.iter().any(|row| row.as_slice() != [(head, 1.0)]) {
                    return Err("appearance: eyebrow001 requires head-only weights".into());
                }
                eyebrows::shape(&mut rest, fit, brows.shape)?;
                eyebrows::tint(
                    image
                        .data
                        .as_mut()
                        .ok_or("appearance: decoded eyebrow pixels absent")?,
                    brows.tone,
                );
            }
            let normals = geometry::source_normals(&rest, &p.obj)?;
            let (positions, posed_normals) = geometry::skin(&rest, &normals, &weights, &matrices)?;
            if p.role == Role::Eyes
                && let Some(color) = key.iris_srgb
            {
                assets::tint_brown_iris(
                    image
                        .data
                        .as_mut()
                        .ok_or("appearance: decoded eye pixels absent")?,
                    color,
                );
            }
            prepared.push((p, rest, weights, normals, positions, posed_normals, image));
        }
    }
    Ok((skin_image, prepared))
}
/// Candidate Open authenticates and fits all selected roles before committing Work/body.
pub(super) fn preflight(
    frame: &AppearanceFrame,
    fit: &AppearanceFit,
    appearance: &CharacterAppearance,
) -> Result<(), String> {
    if appearance.b1_flags().is_some() {
        let set = appearance
            .b1_set()
            .ok_or("appearance: invalid selected set")?;
        if set.base() != frame.base {
            return Err("appearance: candidate base/set identity mismatch".into());
        }
        assets::authenticate(set)?;
        let _ = prepare(frame, fit, &Key::new(frame, appearance))?;
    }
    Ok(())
}
fn build(
    world: &mut World,
    state: &mut AppearanceRuntime,
    frame: &AppearanceFrame,
    key: &Key,
) -> Result<(), String> {
    let set = key.set.ok_or("appearance: selected set absent")?;
    if set.base() != frame.base {
        return Err("appearance: selected base/set identity mismatch".into());
    }
    if state.authenticated != Some(set) {
        assets::authenticate(set)?;
        state.authenticated = Some(set);
    }
    let fit = appearance_fit(world, frame)?;
    let baseline = world
        .resource::<Assets<StandardMaterial>>()
        .get(&frame.baseline)
        .ok_or("appearance: original material missing")?
        .clone();
    let original_uv = world
        .resource::<Assets<Mesh>>()
        .get(&frame.mesh)
        .ok_or("appearance: current body mesh absent")?
        .attribute(Mesh::ATTRIBUTE_UV_0)
        .cloned();
    let (skin_image, prepared) = prepare(frame, &fit, key)?;
    if let Some(image) = skin_image {
        let texture = texture(world, image, 2048)?;
        let mut material = baseline;
        material.base_color = Color::WHITE;
        material.base_color_texture = Some(texture.handle.clone());
        let material = world
            .resource_mut::<Assets<StandardMaterial>>()
            .add(material);
        state.skin = Some(SkinBinding {
            entity: frame.body,
            mesh: frame.mesh.clone(),
            baseline: frame.baseline.clone(),
            material: material.clone(),
            texture,
            original_uv,
            uv: fit.uv.clone(),
        });
        world
            .resource_mut::<Assets<Mesh>>()
            .get_mut(&frame.mesh)
            .ok_or("appearance: body mesh lost during bind")?
            .insert_attribute(Mesh::ATTRIBUTE_UV_0, fit.uv);
        world
            .get_entity_mut(frame.body)
            .map_err(|_| "appearance: body entity lost during bind")?
            .insert(MeshMaterial3d(material));
    }
    for (p, rest, weights, normals, positions, posed_normals, image) in prepared {
        let texture = texture(world, image, p.size)?;
        let material = world
            .resource_mut::<Assets<StandardMaterial>>()
            .add(accessory_material(texture.handle.clone(), p.role));
        let mut mesh = Mesh::new(
            PrimitiveTopology::TriangleList,
            RenderAssetUsages::default(),
        );
        mesh.insert_attribute(
            Mesh::ATTRIBUTE_POSITION,
            p.obj
                .pairs
                .iter()
                .map(|(i, _)| positions[*i])
                .collect::<Vec<_>>(),
        );
        mesh.insert_attribute(
            Mesh::ATTRIBUTE_NORMAL,
            p.obj
                .pairs
                .iter()
                .map(|(i, _)| posed_normals[*i])
                .collect::<Vec<_>>(),
        );
        mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, p.obj.uv.clone());
        mesh.insert_indices(Indices::U32(p.obj.indices.clone()));
        let mesh = world.resource_mut::<Assets<Mesh>>().add(mesh);
        let entity = world
            .spawn((
                Name::new(format!("B1 saved {}", p.role.name())),
                Mesh3d(mesh.clone()),
                MeshMaterial3d(material.clone()),
                Transform::from_matrix(frame.placement),
                GlobalTransform::from(frame.placement),
            ))
            .id();
        if p.role == Role::Eyebrows {
            world.entity_mut(entity).insert(NotShadowCaster);
        }
        state.live.push(Live {
            role: p.role,
            entity,
            mesh,
            material,
            texture,
            rest,
            normals,
            weights,
            obj: p.obj,
        });
    }
    state.key = Some(key.clone());
    Ok(())
}
fn observe_texture(world: &World, texture: &Texture, pixels: bool) -> Result<Value, String> {
    let image = world
        .resource::<Assets<Image>>()
        .get(&texture.handle)
        .ok_or("appearance: bound image asset missing")?;
    if image.width() != texture.size
        || image.height() != texture.size
        || image.texture_descriptor.format != TextureFormat::Rgba8UnormSrgb
        || image
            .data
            .as_ref()
            .is_none_or(|d| d.len() != texture.size as usize * texture.size as usize * 4)
    {
        return Err("appearance: bound image domain changed".into());
    }
    let pixel_hash = if pixels {
        let hash = appearance_sha256(
            image
                .data
                .as_ref()
                .ok_or("appearance: bound pixels missing")?,
        );
        if hash != texture.pixels_sha {
            return Err("appearance: bound decoded image pixels changed".into());
        }
        Some(hash)
    } else {
        None
    };
    Ok(
        json!({"image_handle":format!("{:?}",texture.handle.id()),"width":image.width(),"height":image.height(),"format":format!("{:?}",image.texture_descriptor.format),"decoded_rgba_sha256":pixel_hash}),
    )
}
fn observe_skin(world: &World, skin: &SkinBinding, pixels: bool) -> Result<Value, String> {
    if world
        .get::<Mesh3d>(skin.entity)
        .is_none_or(|m| m.0 != skin.mesh)
        || world
            .get::<MeshMaterial3d<StandardMaterial>>(skin.entity)
            .is_none_or(|m| m.0 != skin.material)
    {
        return Err("appearance: current body mesh/material binding changed".into());
    }
    let material = world
        .resource::<Assets<StandardMaterial>>()
        .get(&skin.material)
        .ok_or("appearance: skin material absent")?;
    let baseline = world
        .resource::<Assets<StandardMaterial>>()
        .get(&skin.baseline)
        .ok_or("appearance: baseline material absent")?;
    if material.base_color != Color::WHITE
        || material.base_color_texture.as_ref() != Some(&skin.texture.handle)
        || material.metallic != baseline.metallic
        || material.perceptual_roughness != baseline.perceptual_roughness
        || material.alpha_mode != baseline.alpha_mode
        || material.cull_mode != baseline.cull_mode
        || material.double_sided != baseline.double_sided
    {
        return Err("appearance: skin material policy/binding changed".into());
    }
    let meshes = world.resource::<Assets<Mesh>>();
    let mesh = meshes
        .get(&skin.mesh)
        .ok_or("appearance: skin mesh missing")?;
    if !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&skin.uv)
    {
        return Err("appearance: body duplicate-order UV binding changed".into());
    }
    Ok(
        json!({"entity":format!("{:?}",skin.entity),"mesh_handle":format!("{:?}",skin.mesh.id()),"material_handle":format!("{:?}",skin.material.id()),"base_color":format!("{:?}",material.base_color),"roughness":material.perceptual_roughness,"metallic":material.metallic,"alpha_mode":format!("{:?}",material.alpha_mode),"cull_mode":format!("{:?}",material.cull_mode),"double_sided":material.double_sided,"uv_sha256":if pixels{Some(hash(json!(skin.uv))?)}else{None},"texture":observe_texture(world,&skin.texture,pixels)?}),
    )
}
fn observe_live(world: &World, live: &Live, pixels: bool) -> Result<Value, String> {
    if world
        .get::<Mesh3d>(live.entity)
        .is_none_or(|m| m.0 != live.mesh)
        || world
            .get::<MeshMaterial3d<StandardMaterial>>(live.entity)
            .is_none_or(|m| m.0 != live.material)
    {
        return Err("appearance: accessory entity mesh/material binding changed".into());
    }
    let material = world
        .resource::<Assets<StandardMaterial>>()
        .get(&live.material)
        .ok_or("appearance: accessory material absent")?;
    let expected = accessory_material(live.texture.handle.clone(), live.role);
    if material.base_color != expected.base_color
        || material.base_color_texture != expected.base_color_texture
        || material.perceptual_roughness != expected.perceptual_roughness
        || material.metallic != expected.metallic
        || material.alpha_mode != expected.alpha_mode
        || material.cull_mode != expected.cull_mode
        || material.double_sided != expected.double_sided
        || material.reflectance != expected.reflectance
        || (live.role == Role::Eyebrows && world.get::<NotShadowCaster>(live.entity).is_none())
    {
        return Err("appearance: accessory material policy/binding changed".into());
    }
    Ok(
        json!({"name":live.role.name(),"entity":format!("{:?}",live.entity),"mesh_handle":format!("{:?}",live.mesh.id()),"material_handle":format!("{:?}",live.material.id()),"base_color":format!("{:?}",material.base_color),"roughness":material.perceptual_roughness,"metallic":material.metallic,"alpha_mode":format!("{:?}",material.alpha_mode),"cull_mode":format!("{:?}",material.cull_mode),"double_sided":material.double_sided,"texture":observe_texture(world,&live.texture,pixels)?}),
    )
}
fn stream(
    world: &mut World,
    state: &AppearanceRuntime,
    frame: &AppearanceFrame,
) -> Result<(), String> {
    let key = state
        .key
        .as_ref()
        .ok_or("appearance: no applied identity")?;
    if !key.matches_frame(frame) {
        return Err("appearance: stale generation/body binding".into());
    }
    if let Some(skin) = &state.skin {
        observe_skin(world, skin, false)?;
    } else if world
        .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
        .is_none_or(|m| m.0 != frame.baseline)
    {
        return Err("appearance: baseline body material binding changed".into());
    }
    let matrices = matrices(frame)?;
    for live in &state.live {
        observe_live(world, live, false)?;
        let (positions, normals) =
            geometry::skin(&live.rest, &live.normals, &live.weights, &matrices)?;
        {
            let mut meshes = world.resource_mut::<Assets<Mesh>>();
            let mut mesh = meshes
                .get_mut(&live.mesh)
                .ok_or("appearance: accessory CPU mesh disappeared")?;
            if !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&live.obj.uv)
                || mesh.indices().map(|i| i.iter().collect::<Vec<_>>())
                    != Some(live.obj.indices.iter().map(|i| *i as usize).collect())
            {
                return Err("appearance: accessory UV/triangle binding changed".into());
            }
            mesh.insert_attribute(
                Mesh::ATTRIBUTE_POSITION,
                live.obj
                    .pairs
                    .iter()
                    .map(|(i, _)| positions[*i])
                    .collect::<Vec<_>>(),
            );
            mesh.insert_attribute(
                Mesh::ATTRIBUTE_NORMAL,
                live.obj
                    .pairs
                    .iter()
                    .map(|(i, _)| normals[*i])
                    .collect::<Vec<_>>(),
            );
        }
        world
            .get_entity_mut(live.entity)
            .map_err(|_| "appearance: accessory entity disappeared before transform update")?
            .insert((
                Transform::from_matrix(frame.placement),
                GlobalTransform::from(frame.placement),
            ));
    }
    Ok(())
}
/// Validate the old physical binding separately from the strict requested-frame
/// guard. A retained frame can only stream its existing, already authenticated roles.
fn retained_frame(
    world: &World,
    state: &AppearanceRuntime,
) -> Result<Option<AppearanceFrame>, String> {
    if let Some(error) = &state.retained_error {
        return Err(error.clone());
    }
    let Some(key) = &state.key else {
        // No overlays is not permission to hide a damaged existing CPU body.
        if appearance_identity(world).is_some() {
            last_display_frame(world)?;
        }
        return Ok(None);
    };
    let frame = last_display_frame(world)?;
    if !key.matches_frame(&frame) {
        return Err("appearance: retained generation/body binding changed".into());
    }
    Ok(Some(frame))
}
/// Explicit readback may reject requested evidence without destroying a valid
/// retained display. Still check actual pixels and buffers before preserving it.
fn validate_retained_snapshot(
    world: &World,
    state: &AppearanceRuntime,
    frame: &AppearanceFrame,
) -> Result<(), String> {
    if let Some(skin) = &state.skin {
        observe_skin(world, skin, true)?;
    } else if world
        .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
        .is_none_or(|m| m.0 != frame.baseline)
    {
        return Err("appearance: retained baseline material binding changed".into());
    }
    let matrices = matrices(frame)?;
    for live in &state.live {
        observe_live(world, live, true)?;
        let meshes = world.resource::<Assets<Mesh>>();
        let mesh = meshes
            .get(&live.mesh)
            .ok_or("appearance: retained accessory mesh absent")?;
        let (p, n) = geometry::skin(&live.rest, &live.normals, &live.weights, &matrices)?;
        let positions = live
            .obj
            .pairs
            .iter()
            .map(|(i, _)| p[*i])
            .collect::<Vec<_>>();
        let normals = live
            .obj
            .pairs
            .iter()
            .map(|(i, _)| n[*i])
            .collect::<Vec<_>>();
        if !matches!(mesh.attribute(Mesh::ATTRIBUTE_POSITION),Some(VertexAttributeValues::Float32x3(v)) if v==&positions)
            || !matches!(mesh.attribute(Mesh::ATTRIBUTE_NORMAL),Some(VertexAttributeValues::Float32x3(v)) if v==&normals)
            || !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&live.obj.uv)
            || mesh.indices().map(|i| i.iter().collect::<Vec<_>>())
                != Some(live.obj.indices.iter().map(|i| *i as usize).collect())
            || world
                .get::<GlobalTransform>(live.entity)
                .is_none_or(|t| t.to_matrix() != frame.placement)
        {
            return Err("appearance: retained accessory CPU binding changed".into());
        }
    }
    Ok(())
}
fn invalidate(
    world: &mut World,
    state: &mut AppearanceRuntime,
    status: &mut AppearanceStatus,
    error: String,
) {
    let cleanup = dispose(world, state).err();
    status.ready = false;
    status.applied = None;
    status.pending = false;
    status.retained = false;
    status.error = Some(match cleanup {
        Some(cleanup) => format!("{error}; {cleanup}"),
        None => error,
    });
}
/// Apply flags, errors and human feedback at the same observation boundary.
/// A specific body/candidate failure keeps priority over generic appearance text.
fn project_runtime_status(world: &mut World, status: &AppearanceStatus) {
    let (is_b1, pending_open) = {
        let editor = world.resource::<EditorState>();
        (
            editor.document().is_some_and(|d| d.profile.backend.is_b1()),
            editor.pending_open.is_some(),
        )
    };
    let Some(mut runtime_status) = world.get_resource_mut::<RuntimeStatus>() else {
        return;
    };
    runtime_status.appearance_error = if status.pending {
        None
    } else {
        status.error.clone()
    };
    if !status.ready && (!status.pending || is_b1) {
        runtime_status.ready = false;
    }
    if !is_b1 || runtime_status.error.is_some() {
        return;
    }
    if !status.ready && !status.pending && status.error.is_some() {
        runtime_status.phase = if pending_open {
            "Preparing B1 candidate · current appearance binding failed"
        } else {
            "B1 appearance binding failed · presentation unconfirmed"
        }
        .into();
    } else if !pending_open {
        if status.ready && runtime_status.ready {
            runtime_status.phase =
                "CPU body + requested appearance bound · presentation unconfirmed".into();
        } else if status.pending {
            runtime_status.phase = if status.retained {
                "Preparing B1 shape/appearance · last CPU display retained"
            } else {
                "Preparing B1 shape/appearance"
            }
            .into();
        }
    }
}
pub(super) fn update(world: &mut World) {
    if world
        .resource::<EditorState>()
        .visible_document()
        .is_some_and(uses_fitted_publication)
    {
        return;
    }
    let mut state = world
        .remove_resource::<AppearanceRuntime>()
        .unwrap_or_default();
    let mut status = AppearanceStatus::default();
    let doc = world.resource::<EditorState>().document().cloned();
    if let Some((generation, character, body)) = appearance_identity(world) {
        status.generation = Some(generation);
        status.character_entity = Some(format!("{character:?}"));
        status.body_entity = Some(format!("{body:?}"));
    }
    if let Some(doc) = doc {
        status.revision = Some(doc.revision);
        status.requested = doc.character.appearance.clone();
        if let Err(error) = status.requested.validate_for(&doc.profile.backend) {
            invalidate(world, &mut state, &mut status, error.to_string());
        } else if !doc.profile.backend.is_b1() {
            if let Err(error) = dispose(world, &mut state) {
                status.error = Some(error);
            } else {
                status.ready = true;
                status.applied = Some(status.requested.clone());
            }
        } else {
            match appearance_frame(world) {
                Err(error) => {
                    let retained = retained_frame(world, &state).and_then(|frame| {
                        if let Some(frame) = frame {
                            stream(world, &state, &frame)?;
                            Ok(true)
                        } else {
                            Ok(false)
                        }
                    });
                    match retained {
                        Ok(retained) => {
                            status.retained = retained;
                            // Preparation is not a damaged binding. Keep the old
                            // resources but never attribute them to the request.
                            status.pending = world.resource::<RuntimeStatus>().error.is_none();
                            status.error = world
                                .resource::<RuntimeStatus>()
                                .error
                                .clone()
                                .or_else(|| (!retained).then_some(error));
                        }
                        Err(error) => {
                            state.retained_error = Some(error.clone());
                            invalidate(world, &mut state, &mut status, error);
                        }
                    }
                }
                Ok(frame) => {
                    state.retained_error = None;
                    status.generation = Some(frame.generation);
                    status.revision = Some(frame.revision);
                    status.character_entity = Some(format!("{:?}", frame.character));
                    status.body_entity = Some(format!("{:?}", frame.body));
                    let key = Key::new(&frame, &status.requested);
                    let result = if let Some((_, _, error)) =
                        state.failed.as_ref().filter(|(failed_key, revision, _)| {
                            failed_key == &key && *revision == frame.revision
                        }) {
                        Err(error.clone())
                    } else {
                        (|| {
                            if state.key.as_ref() != Some(&key) {
                                dispose(world, &mut state)?;
                                if key.set.is_some() {
                                    build(world, &mut state, &frame, &key)?;
                                } else {
                                    state.key = Some(key.clone());
                                }
                            }
                            stream(world, &state, &frame)
                        })()
                    };
                    match result {
                        Ok(()) => {
                            state.failed = None;
                            status.ready = true;
                            status.applied = Some(status.requested.clone());
                        }
                        Err(error) => {
                            state.failed = Some((key, frame.revision, error.clone()));
                            invalidate(world, &mut state, &mut status, error);
                        }
                    }
                }
            }
        }
    } else {
        let _ = dispose(world, &mut state);
        status.pending = true;
        status.error = Some("appearance: no current Work".into());
    }
    project_runtime_status(world, &status);
    world.insert_resource(state);
    world.insert_resource(status);
}
/// Latest controller status. Snapshot below revalidates actual CPU bindings before evidence.
pub fn appearance_status(world: &World) -> AppearanceStatus {
    world
        .get_resource::<AppearanceStatus>()
        .cloned()
        .unwrap_or_default()
}
/// Bounded actual CPU observation. It never exports whole body arrays or claims GPU readback.
/// Errors invalidate applied evidence and dispose generated appearance resources.
pub fn appearance_snapshot(world: &mut World) -> Result<Value, String> {
    if world
        .resource::<EditorState>()
        .visible_document()
        .is_some_and(uses_fitted_publication)
    {
        validate_fitted_publication(world)?;
        let frame = appearance_frame(world)?;
        let requested = world
            .resource::<EditorState>()
            .visible_document()
            .unwrap()
            .character
            .appearance
            .clone();
        return running_observation(world, &frame, &requested, true);
    }
    let result = (|| {
        let status = world
            .get_resource::<AppearanceStatus>()
            .ok_or("appearance status absent")?;
        let doc = world
            .resource::<EditorState>()
            .document()
            .ok_or("appearance Work absent")?;
        if !status.ready
            || status.applied.as_ref() != Some(&doc.character.appearance)
            || status.requested != doc.character.appearance
        {
            return Err(status
                .error
                .clone()
                .unwrap_or("appearance is pending/current Work changed".into()));
        }
        if !doc.profile.backend.is_b1() {
            return Ok(
                json!({"requested":status.requested,"applied":status.applied,"ready":true,"body":null,"observation":"baseline; non-B1 backend"}),
            );
        }
        let frame = appearance_frame(world)?;
        let state = world.resource::<AppearanceRuntime>();
        let key = state
            .key
            .as_ref()
            .ok_or("appearance current identity absent")?;
        if *key != Key::new(&frame, &doc.character.appearance)
            || status.generation != Some(frame.generation)
            || status.revision != Some(frame.revision)
        {
            return Err("appearance snapshot identity is stale".into());
        }
        let skin = state
            .skin
            .as_ref()
            .map(|skin| observe_skin(world, skin, true))
            .transpose()?;
        let matrices = matrices(&frame)?;
        let mut accessories = vec![];
        for live in &state.live {
            let mut item = observe_live(world, live, true)?;
            let meshes = world.resource::<Assets<Mesh>>();
            let mesh = meshes
                .get(&live.mesh)
                .ok_or("appearance actual mesh absent")?;
            let (p, n) = geometry::skin(&live.rest, &live.normals, &live.weights, &matrices)?;
            let expected_positions = live
                .obj
                .pairs
                .iter()
                .map(|(i, _)| p[*i])
                .collect::<Vec<_>>();
            let expected_normals = live
                .obj
                .pairs
                .iter()
                .map(|(i, _)| n[*i])
                .collect::<Vec<_>>();
            if !matches!(mesh.attribute(Mesh::ATTRIBUTE_POSITION),Some(VertexAttributeValues::Float32x3(v)) if v==&expected_positions)
                || !matches!(mesh.attribute(Mesh::ATTRIBUTE_NORMAL),Some(VertexAttributeValues::Float32x3(v)) if v==&expected_normals)
                || !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&live.obj.uv)
                || mesh.indices().map(|i| i.iter().collect::<Vec<_>>())
                    != Some(live.obj.indices.iter().map(|i| *i as usize).collect())
            {
                return Err(
                    "appearance actual mesh upload differs from current full-positive frame".into(),
                );
            }
            let placement = world
                .get::<GlobalTransform>(live.entity)
                .ok_or("appearance actual placement absent")?
                .to_matrix();
            if placement != frame.placement {
                return Err("appearance actual placement differs from current body".into());
            }
            item["source_vertices"] = json!(live.obj.count);
            item["render_vertices"] = json!(expected_positions.len());
            item["triangles"] = json!(live.obj.indices.len() / 3);
            item["max_positive_influences"] = json!(live.weights.iter().map(Vec::len).max());
            item["positions_sha256"] = json!(hash(json!(expected_positions))?);
            item["normals_sha256"] = json!(hash(json!(expected_normals))?);
            item["uv_sha256"] = json!(hash(json!(live.obj.uv))?);
            item["indices_sha256"] = json!(hash(json!(live.obj.indices))?);
            item["source_map_sha256"] = json!(hash(json!(live.obj.pairs))?);
            item["display_transform"] = json!(placement.to_cols_array());
            accessories.push(item);
        }
        let actual_material = world
            .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
            .ok_or("appearance actual body material absent")?;
        if state.skin.is_none() && actual_material.0 != frame.baseline {
            return Err("appearance actual baseline binding changed".into());
        }
        let meshes = world.resource::<Assets<Mesh>>();
        let body = meshes
            .get(&frame.mesh)
            .ok_or("appearance actual body mesh missing")?;
        let positions = match body.attribute(Mesh::ATTRIBUTE_POSITION) {
            Some(VertexAttributeValues::Float32x3(v)) => v,
            _ => return Err("appearance actual body positions missing".into()),
        };
        Ok(
            json!({"requested":status.requested,"applied":status.applied,"ready":true,"base_asset_id":frame.base.asset_id(),"generation":frame.generation,"revision":frame.revision,"serial":frame.serial,"character_entity":format!("{:?}",frame.character),"body_entity":format!("{:?}",frame.body),"body_mesh":format!("{:?}",frame.mesh.id()),"body_material":format!("{:?}",actual_material.0.id()),"body_vertices":positions.len(),"body_positions_sha256":hash(json!(positions))?,"skin":skin,"accessories":accessories,"observation":"current entity handles -> CPU Assets<Mesh/StandardMaterial/Image>; NOT GPU readback","error":null}),
        )
    })();
    if let Err(error) = &result {
        // A refused observation cannot leave readiness from the previous Work,
        // including before-drive B1 -> GLB replacement. Scheduled GLB pending
        // handling remains separate from this explicit evidence boundary.
        if let Some(mut runtime_status) = world.get_resource_mut::<RuntimeStatus>() {
            runtime_status.ready = false;
        }
        let mut state = world
            .remove_resource::<AppearanceRuntime>()
            .unwrap_or_default();
        let mut status = appearance_status(world);
        let retained = (status.retained || appearance_frame(world).is_err()).then(|| {
            retained_frame(world, &state).and_then(|frame| {
                if let Some(frame) = frame {
                    validate_retained_snapshot(world, &state, &frame)?;
                    Ok(true)
                } else {
                    Ok(false)
                }
            })
        });
        if matches!(retained, Some(Ok(true))) {
            status.ready = false;
            status.applied = None;
            status.retained = true;
            status.pending = world.resource::<RuntimeStatus>().error.is_none();
            status.error = world.resource::<RuntimeStatus>().error.clone();
            let refusal = status.error.clone().unwrap_or_else(|| error.clone());
            project_runtime_status(world, &status);
            world.insert_resource(state);
            world.insert_resource(status);
            return Err(refusal);
        }
        let failure = match retained {
            Some(Err(error)) => {
                state.retained_error = Some(error.clone());
                error
            }
            _ => error.clone(),
        };
        invalidate(world, &mut state, &mut status, failure.clone());
        project_runtime_status(world, &status);
        world.insert_resource(state);
        world.insert_resource(status);
        return Err(failure);
    }
    result
}

#[cfg(test)]
pub(super) fn test_influence_bone_names(
    world: &World,
    role: &str,
) -> Result<std::collections::BTreeSet<String>, String> {
    let state = world.resource::<AppearanceRuntime>();
    let frame = appearance_frame(world)?;
    let live = state
        .live
        .iter()
        .find(|live| live.role.name() == role)
        .ok_or("test role is not bound")?;
    live.weights
        .iter()
        .flat_map(|row| row.iter().map(|(bone, _)| *bone))
        .map(|bone| {
            frame
                .bones
                .get(bone)
                .map(|bone| bone.name.clone())
                .ok_or("test influence bone is absent".into())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (World, AppearanceRuntime, AppearanceFrame) {
        let mut world = World::new();
        world.init_resource::<Assets<Mesh>>();
        world.init_resource::<Assets<StandardMaterial>>();
        world.init_resource::<Assets<Image>>();
        let image = assets::decode(
            geometry::prepare(B1AppearanceSet::V1, true, true)
                .unwrap()
                .remove(0)
                .png,
            1024,
        )
        .unwrap();
        let texture = texture(&mut world, image, 1024).unwrap();
        let material = world
            .resource_mut::<Assets<StandardMaterial>>()
            .add(accessory_material(texture.handle.clone(), Role::Eyes));
        let obj = geometry::Obj {
            count: 3,
            pairs: vec![(0, 0), (1, 1), (2, 2)],
            uv: vec![[0., 0.], [1., 0.], [0., 1.]],
            indices: vec![0, 1, 2],
        };
        let mut mesh = Mesh::new(
            PrimitiveTopology::TriangleList,
            RenderAssetUsages::default(),
        );
        mesh.insert_attribute(
            Mesh::ATTRIBUTE_POSITION,
            vec![[0f32, 0., 0.], [1., 0., 0.], [0., 1., 0.]],
        );
        mesh.insert_attribute(Mesh::ATTRIBUTE_NORMAL, vec![[0f32, 0., 1.]; 3]);
        mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, obj.uv.clone());
        mesh.insert_indices(Indices::U32(obj.indices.clone()));
        let mesh = world.resource_mut::<Assets<Mesh>>().add(mesh);
        let entity = world
            .spawn((
                Mesh3d(mesh.clone()),
                MeshMaterial3d(material.clone()),
                Transform::default(),
                GlobalTransform::default(),
            ))
            .id();
        let baseline = world
            .resource_mut::<Assets<StandardMaterial>>()
            .add(StandardMaterial::default());
        let body_mesh = world.resource_mut::<Assets<Mesh>>().add(Mesh::new(
            PrimitiveTopology::TriangleList,
            RenderAssetUsages::default(),
        ));
        let body = world
            .spawn((
                Mesh3d(body_mesh.clone()),
                MeshMaterial3d(baseline.clone()),
                Transform::default(),
                GlobalTransform::default(),
            ))
            .id();
        let character = world.spawn_empty().id();
        let frame = AppearanceFrame {
            base: nvwa_core::B1AssetVersion::V1,
            generation: 1,
            revision: 2,
            serial: 4,
            character,
            body,
            mesh: body_mesh,
            baseline,
            placement: Mat4::IDENTITY,
            bones: (0..53)
                .map(|i| nvwa_b1_adapter::BoneFrame {
                    name: format!("bone-{i}"),
                    parent: None,
                    rest: Mat4::IDENTITY.to_cols_array(),
                    posed: Mat4::IDENTITY.to_cols_array(),
                    inverse_bind: Mat4::IDENTITY.to_cols_array(),
                    local_rest: Mat4::IDENTITY.to_cols_array(),
                    local_posed: Mat4::IDENTITY.to_cols_array(),
                    skin: Mat4::IDENTITY.to_cols_array(),
                    canonical_rest: None,
                    canonical_posed: None,
                    frame_gauge: None,
                })
                .collect(),
        };
        let live = Live {
            role: Role::Eyes,
            entity,
            mesh,
            material,
            texture,
            rest: vec![[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]],
            normals: vec![[0., 0., 1.]; 3],
            weights: vec![vec![(0, 1.)]; 3],
            obj,
        };
        let state = AppearanceRuntime {
            key: Some(Key::new(
                &frame,
                &CharacterAppearance::b1_cc0(false, true, false),
            )),
            live: vec![live],
            ..default()
        };
        (world, state, frame)
    }
    /// Synthetic controller input, not a claim that an authored clip moves the head.
    /// Read actual entity-bound CPU buffers after the production streaming seam.
    #[test]
    fn synthetic_controller_stream_updates_only_when_a_driving_bone_changes() {
        let (mut world, state, mut frame) = fixture();
        let live = &state.live[0];
        let actual_positions = |world: &World| {
            let handle = &world.get::<Mesh3d>(live.entity).unwrap().0;
            assert_eq!(handle, &live.mesh);
            match world
                .resource::<Assets<Mesh>>()
                .get(handle)
                .unwrap()
                .attribute(Mesh::ATTRIBUTE_POSITION)
                .unwrap()
            {
                VertexAttributeValues::Float32x3(v) => v.clone(),
                _ => panic!("actual POSITION type changed"),
            }
        };
        stream(&mut world, &state, &frame).unwrap();
        let neutral = actual_positions(&world);
        // Negative control: this bone is outside every stored positive row.
        assert!(live.weights.iter().all(|row| row.as_slice() == [(0, 1.)]));
        frame.bones[1].skin = Mat4::from_translation(Vec3::new(9., 8., 7.)).to_cols_array();
        stream(&mut world, &state, &frame).unwrap();
        assert_eq!(actual_positions(&world), neutral);
        // Positive control: move the actual driving bone input, retaining all entity/asset handles.
        let translation = Vec3::new(0.25, -0.5, 0.75);
        frame.bones[0].skin = Mat4::from_translation(translation).to_cols_array();
        stream(&mut world, &state, &frame).unwrap();
        let driven = actual_positions(&world);
        assert_ne!(driven, neutral);
        for (before, after) in neutral.iter().zip(&driven) {
            assert_eq!(
                Vec3::from_array(*after),
                Vec3::from_array(*before) + translation
            );
        }
        assert_eq!(
            world
                .get::<MeshMaterial3d<StandardMaterial>>(live.entity)
                .unwrap()
                .0,
            live.material
        );
        assert_eq!(
            world
                .get::<GlobalTransform>(live.entity)
                .unwrap()
                .to_matrix(),
            frame.placement
        );
        // Restoring the bone returns the same uploaded vertices, ruling out accumulated offsets.
        frame.bones[0].skin = Mat4::IDENTITY.to_cols_array();
        stream(&mut world, &state, &frame).unwrap();
        assert_eq!(actual_positions(&world), neutral);
    }

    #[test]
    fn actual_bound_material_pixels_and_missing_entity_reject() {
        let (mut world, mut state, frame) = fixture();
        stream(&mut world, &state, &frame).unwrap();
        let live = &state.live[0];
        observe_live(&world, live, true).unwrap();
        world
            .resource_mut::<Assets<StandardMaterial>>()
            .get_mut(&live.material)
            .unwrap()
            .alpha_mode = AlphaMode::Blend;
        assert!(
            stream(&mut world, &state, &frame)
                .unwrap_err()
                .contains("material policy")
        );
        world
            .resource_mut::<Assets<StandardMaterial>>()
            .get_mut(&live.material)
            .unwrap()
            .alpha_mode = AlphaMode::Mask(0.5);
        world
            .resource_mut::<Assets<Image>>()
            .get_mut(&live.texture.handle)
            .unwrap()
            .data
            .as_mut()
            .unwrap()[0] ^= 1;
        assert!(
            observe_live(&world, live, true)
                .unwrap_err()
                .contains("pixels changed")
        );
        world
            .resource_mut::<Assets<Image>>()
            .get_mut(&live.texture.handle)
            .unwrap()
            .data
            .as_mut()
            .unwrap()[0] ^= 1;
        let (entity, mesh, material, image) = (
            live.entity,
            live.mesh.clone(),
            live.material.clone(),
            live.texture.handle.clone(),
        );
        assert!(world.despawn(entity));
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            stream(&mut world, &state, &frame)
        }));
        assert!(result.expect("missing entity must be fallible").is_err());
        let mut status = AppearanceStatus {
            applied: Some(CharacterAppearance::b1_cc0(false, true, false)),
            ready: true,
            ..default()
        };
        invalidate(
            &mut world,
            &mut state,
            &mut status,
            "fixture binding failure".into(),
        );
        assert!(
            state.live.is_empty()
                && state.key.is_none()
                && !status.ready
                && status.applied.is_none()
        );
        assert!(world.resource::<Assets<Mesh>>().get(&mesh).is_none());
        assert!(
            world
                .resource::<Assets<StandardMaterial>>()
                .get(&material)
                .is_none()
        );
        assert!(world.resource::<Assets<Image>>().get(&image).is_none());
    }
    #[test]
    fn candidate_preflight_rejects_bad_fitted_cage_before_allocating() {
        let (world, _state, mut frame) = fixture();
        let before = (
            world.resource::<Assets<Mesh>>().len(),
            world.resource::<Assets<StandardMaterial>>().len(),
            world.resource::<Assets<Image>>().len(),
        );
        let fit = AppearanceFit {
            source_ids: vec![0],
            visible_indices: vec![],
            rest: vec![[0., 0., 0.]],
            uv: vec![[0., 0.]],
        };
        for (base, set) in [
            (nvwa_core::B1AssetVersion::V1, B1AppearanceSet::V1),
            (nvwa_core::B1AssetVersion::V2, B1AppearanceSet::V2),
            (nvwa_core::B1AssetVersion::V2, B1AppearanceSet::V2Short01),
        ] {
            frame.base = base;
            let backend = if base == nvwa_core::B1AssetVersion::V1 {
                nvwa_core::CharacterProfile::b1_motion().backend
            } else {
                nvwa_core::CharacterProfile::b1_character().backend
            };
            let appearance =
                CharacterAppearance::b1_cc0_for_set(&backend, set, false, true, true).unwrap();
            assert!(
                preflight(&frame, &fit, &appearance)
                    .unwrap_err()
                    .contains("full19158 cage")
            );
        }
        assert_eq!(
            before,
            (
                world.resource::<Assets<Mesh>>().len(),
                world.resource::<Assets<StandardMaterial>>().len(),
                world.resource::<Assets<Image>>().len()
            )
        );
        assert!(assets::decode(b"invalid image", 1024).is_err());
    }
    #[test]
    fn stale_generation_and_changed_mesh_reject_then_dispose() {
        let (mut world, mut state, mut frame) = fixture();
        frame.generation += 1;
        assert!(
            stream(&mut world, &state, &frame)
                .unwrap_err()
                .contains("stale generation")
        );
        frame.generation -= 1;
        let live = &state.live[0];
        let mesh = live.mesh.clone();
        world
            .resource_mut::<Assets<Mesh>>()
            .get_mut(&mesh)
            .unwrap()
            .remove_attribute(Mesh::ATTRIBUTE_UV_0);
        assert!(
            stream(&mut world, &state, &frame)
                .unwrap_err()
                .contains("UV/triangle")
        );
        dispose(&mut world, &mut state).unwrap();
        assert!(world.resource::<Assets<Mesh>>().get(&mesh).is_none());
    }
    #[test]
    fn baseline_restores_exact_uv_and_original_material_and_disposes_generated_handles() {
        let (mut world, mut state, frame) = fixture();
        let image = assets::decode(assets::SKIN_PNG, 2048).unwrap();
        let texture = texture(&mut world, image, 2048).unwrap();
        let image_handle = texture.handle.clone();
        let mut material = world
            .resource::<Assets<StandardMaterial>>()
            .get(&frame.baseline)
            .unwrap()
            .clone();
        material.base_color = Color::WHITE;
        material.base_color_texture = Some(texture.handle.clone());
        let material = world
            .resource_mut::<Assets<StandardMaterial>>()
            .add(material);
        let material_handle = material.clone();
        let original = vec![[0.25f32, 0.75]];
        let applied = vec![[0.5f32, 0.5]];
        world
            .resource_mut::<Assets<Mesh>>()
            .get_mut(&frame.mesh)
            .unwrap()
            .insert_attribute(Mesh::ATTRIBUTE_UV_0, applied.clone());
        world
            .entity_mut(frame.body)
            .insert(MeshMaterial3d(material.clone()));
        state.skin = Some(SkinBinding {
            entity: frame.body,
            mesh: frame.mesh.clone(),
            baseline: frame.baseline.clone(),
            material,
            texture,
            original_uv: Some(VertexAttributeValues::Float32x2(original.clone())),
            uv: applied,
        });
        observe_skin(&world, state.skin.as_ref().unwrap(), true).unwrap();
        dispose(&mut world, &mut state).unwrap();
        assert_eq!(
            world
                .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
                .unwrap()
                .0,
            frame.baseline
        );
        assert_eq!(
            world
                .resource::<Assets<Mesh>>()
                .get(&frame.mesh)
                .unwrap()
                .attribute(Mesh::ATTRIBUTE_UV_0),
            Some(&VertexAttributeValues::Float32x2(original))
        );
        assert!(
            world
                .resource::<Assets<StandardMaterial>>()
                .get(&material_handle)
                .is_none()
        );
        assert!(
            world
                .resource::<Assets<Image>>()
                .get(&image_handle)
                .is_none()
        );
    }
}

// Running alone stages every role before its body/placement publication.
pub(super) struct RunningAppearancePlan {
    key: Key,
    requested: CharacterAppearance,
    revision: u64,
    serial: u64,
    placement: Mat4,
    replacement: Option<(
        Option<Image>,
        Vec<PreparedAccessory>,
        StandardMaterial,
        Option<VertexAttributeValues>,
        Vec<[f32; 2]>,
        Handle<StandardMaterial>,
    )>,
    updates: Vec<(Entity, Handle<Mesh>, Vec<[f32; 3]>, Vec<[f32; 3]>)>,
}
pub(super) fn running_needs_fit(
    world: &World,
    frame: &AppearanceFrame,
    requested: &CharacterAppearance,
) -> bool {
    world.resource::<AppearanceRuntime>().key.as_ref() != Some(&Key::new(frame, requested))
}
pub(super) fn prepare_running(
    world: &World,
    frame: &AppearanceFrame,
    fit: Option<&AppearanceFit>,
    requested: &CharacterAppearance,
) -> Result<RunningAppearancePlan, String> {
    let state = world.resource::<AppearanceRuntime>();
    if world
        .resource::<Assets<StandardMaterial>>()
        .get(&frame.baseline)
        .is_none()
    {
        return Err("running appearance baseline material absent".into());
    }
    let key = Key::new(frame, requested);
    if key.set.is_some_and(|set| set.base() != frame.base) {
        return Err("running appearance base/set mismatch".into());
    }
    // Retained bindings are checked before either replacement or streaming.
    if let Some(skin) = &state.skin {
        observe_skin(world, skin, false)?;
    }
    for live in &state.live {
        observe_live(world, live, false)?;
        let local = world
            .get::<Transform>(live.entity)
            .ok_or("running accessory local destination absent")?
            .to_matrix();
        let global = world
            .get::<GlobalTransform>(live.entity)
            .ok_or("running accessory global destination absent")?
            .to_matrix();
        if !local.is_finite() || local != global {
            return Err("running accessory transform destination changed".into());
        }
    }
    if !state
        .skin
        .as_ref()
        .is_some_and(|skin| skin.entity == frame.body)
        && world
            .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
            .is_none_or(|m| m.0 != frame.baseline)
    {
        return Err("running baseline body material changed".into());
    }
    let mut plan = RunningAppearancePlan {
        key: key.clone(),
        requested: requested.clone(),
        revision: frame.revision,
        serial: frame.serial,
        placement: frame.placement,
        replacement: None,
        updates: Vec::new(),
    };
    if state.key.as_ref() != Some(&key) {
        let fit = fit.ok_or("running replacement fit absent")?;
        let baseline = world
            .resource::<Assets<StandardMaterial>>()
            .get(&frame.baseline)
            .ok_or("running appearance baseline material absent")?
            .clone();
        let mesh = world
            .resource::<Assets<Mesh>>()
            .get(&frame.mesh)
            .ok_or("running appearance body destination absent")?;
        if world
            .get::<Mesh3d>(frame.body)
            .is_none_or(|m| m.0 != frame.mesh)
        {
            return Err("running appearance body destination changed".into());
        }
        let original_uv = state
            .skin
            .as_ref()
            .filter(|s| s.mesh == frame.mesh)
            .map(|s| s.original_uv.clone())
            .unwrap_or_else(|| mesh.attribute(Mesh::ATTRIBUTE_UV_0).cloned());
        let (skin, accessories) = if let Some(set) = key.set {
            assets::authenticate(set)?;
            prepare(frame, fit, &key)?
        } else {
            (None, Vec::new())
        };
        if skin.as_ref().is_some_and(|image| image.data.is_none())
            || accessories
                .iter()
                .any(|(_, _, _, _, _, _, image)| image.data.is_none())
        {
            return Err("running prepared CPU pixels absent".into());
        }
        plan.replacement = Some((
            skin,
            accessories,
            baseline,
            original_uv,
            fit.uv.clone(),
            frame.baseline.clone(),
        ));
    } else {
        let matrices = matrices(frame)?;
        for live in &state.live {
            let mesh = world
                .resource::<Assets<Mesh>>()
                .get(&live.mesh)
                .ok_or("running accessory destination absent")?;
            if !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&live.obj.uv)
                || mesh.indices().map(|i| i.iter().collect::<Vec<_>>())
                    != Some(live.obj.indices.iter().map(|i| *i as usize).collect())
            {
                return Err("running accessory topology/UV changed".into());
            }
            let (p, n) = geometry::skin(&live.rest, &live.normals, &live.weights, &matrices)?;
            plan.updates.push((
                live.entity,
                live.mesh.clone(),
                live.obj.pairs.iter().map(|(i, _)| p[*i]).collect(),
                live.obj.pairs.iter().map(|(i, _)| n[*i]).collect(),
            ));
        }
    }
    #[cfg(test)]
    if world.contains_resource::<RunningAppearanceFailure>() {
        return Err("injected running appearance preparation failure".into());
    }
    Ok(plan)
}
#[cfg(test)]
#[derive(Resource)]
pub(crate) struct RunningAppearanceFailure;
/// Exclusive commit: every fallible decode/fit/skin/binding check precedes this.
pub(super) fn commit_running(world: &mut World, plan: RunningAppearancePlan) {
    let mut state = world
        .remove_resource::<AppearanceRuntime>()
        .unwrap_or_default();
    let mut published_buffers = Vec::new();
    if let Some((skin_image, prepared, baseline, original_uv, uv, baseline_handle)) =
        plan.replacement
    {
        dispose(world, &mut state).expect("running appearance disposal was preflighted");
        if let Some(image) = skin_image {
            let texture = texture(world, image, 2048).expect("prepared image has pixels");
            let mut material = baseline;
            material.base_color = Color::WHITE;
            material.base_color_texture = Some(texture.handle.clone());
            let material = world
                .resource_mut::<Assets<StandardMaterial>>()
                .add(material);
            world
                .resource_mut::<Assets<Mesh>>()
                .get_mut(&plan.key.mesh)
                .expect("preflighted body mesh")
                .insert_attribute(Mesh::ATTRIBUTE_UV_0, uv.clone());
            world
                .entity_mut(plan.key.body)
                .insert(MeshMaterial3d(material.clone()));
            state.skin = Some(SkinBinding {
                entity: plan.key.body,
                mesh: plan.key.mesh.clone(),
                baseline: baseline_handle,
                material,
                texture,
                original_uv,
                uv,
            });
        }
        for (p, rest, weights, normals, positions, posed_normals, image) in prepared {
            let texture = texture(world, image, p.size).expect("prepared accessory pixels");
            let material = world
                .resource_mut::<Assets<StandardMaterial>>()
                .add(accessory_material(texture.handle.clone(), p.role));
            let mut mesh = Mesh::new(
                PrimitiveTopology::TriangleList,
                RenderAssetUsages::default(),
            );
            let published_positions = p
                .obj
                .pairs
                .iter()
                .map(|(i, _)| positions[*i])
                .collect::<Vec<_>>();
            let published_normals = p
                .obj
                .pairs
                .iter()
                .map(|(i, _)| posed_normals[*i])
                .collect::<Vec<_>>();
            mesh.insert_attribute(Mesh::ATTRIBUTE_POSITION, published_positions.clone());
            mesh.insert_attribute(Mesh::ATTRIBUTE_NORMAL, published_normals.clone());
            mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, p.obj.uv.clone());
            mesh.insert_indices(Indices::U32(p.obj.indices.clone()));
            let mesh = world.resource_mut::<Assets<Mesh>>().add(mesh);
            let entity = world
                .spawn((
                    Name::new(format!("B1 saved {}", p.role.name())),
                    Mesh3d(mesh.clone()),
                    MeshMaterial3d(material.clone()),
                    Transform::from_matrix(plan.placement),
                    GlobalTransform::from(plan.placement),
                ))
                .id();
            published_buffers.push((entity, mesh.clone(), published_positions, published_normals));
            if p.role == Role::Eyebrows {
                world.entity_mut(entity).insert(NotShadowCaster);
            }
            state.live.push(Live {
                role: p.role,
                entity,
                mesh,
                material,
                texture,
                rest,
                normals,
                weights,
                obj: p.obj,
            });
        }
        state.key = Some(plan.key.clone());
        state.authenticated = plan.key.set;
    } else {
        for (entity, handle, positions, normals) in plan.updates {
            published_buffers.push((entity, handle.clone(), positions.clone(), normals.clone()));
            {
                let mut meshes = world.resource_mut::<Assets<Mesh>>();
                let mut mesh = meshes.get_mut(&handle).expect("preflighted accessory mesh");
                mesh.insert_attribute(Mesh::ATTRIBUTE_POSITION, positions);
                mesh.insert_attribute(Mesh::ATTRIBUTE_NORMAL, normals);
            }
            world.entity_mut(entity).insert((
                Transform::from_matrix(plan.placement),
                GlobalTransform::from(plan.placement),
            ));
        }
    }
    state.running_buffers = published_buffers;
    state.failed = None;
    state.retained_error = None;
    state.running_serial = Some(plan.serial);
    let status = AppearanceStatus {
        requested: plan.requested.clone(),
        applied: Some(plan.requested),
        generation: Some(plan.key.generation),
        revision: Some(plan.revision),
        character_entity: Some(format!("{:?}", plan.key.character)),
        body_entity: Some(format!("{:?}", plan.key.body)),
        ready: true,
        pending: false,
        retained: false,
        error: None,
    };
    world.insert_resource(state);
    world.insert_resource(status);
    world.resource_mut::<RuntimeStatus>().appearance_error = None;
}
pub(super) fn running_observation(
    world: &World,
    frame: &AppearanceFrame,
    requested: &CharacterAppearance,
    geometry_arrays: bool,
) -> Result<Value, String> {
    let state = world.resource::<AppearanceRuntime>();
    if world
        .resource::<Assets<StandardMaterial>>()
        .get(&frame.baseline)
        .is_none()
    {
        return Err("running baseline material asset absent".into());
    }

    let status = world.resource::<AppearanceStatus>();
    if !status.ready
        || status.requested != *requested
        || status.applied.as_ref() != Some(requested)
        || status.generation != Some(frame.generation)
        || status.revision != Some(frame.revision)
        || state.running_serial != Some(frame.serial)
        || state.key.as_ref() != Some(&Key::new(frame, requested))
    {
        return Err("running appearance publication identity changed".into());
    }
    if state.skin.is_none()
        && world
            .get::<MeshMaterial3d<StandardMaterial>>(frame.body)
            .is_none_or(|m| m.0 != frame.baseline)
    {
        return Err("running baseline material binding changed".into());
    }
    if geometry_arrays {
        validate_retained_snapshot(world, state, frame)?;
    }
    let skin = state
        .skin
        .as_ref()
        .map(|s| observe_skin(world, s, geometry_arrays))
        .transpose()?;
    let mut accessories = Vec::new();
    for live in &state.live {
        let (_, handle, positions, normals) = state
            .running_buffers
            .iter()
            .find(|(e, _, _, _)| *e == live.entity)
            .ok_or("running accessory publication buffers absent")?;
        let mesh = world
            .resource::<Assets<Mesh>>()
            .get(handle)
            .ok_or("running accessory buffers absent")?;
        if *handle != live.mesh
            || !matches!(mesh.attribute(Mesh::ATTRIBUTE_POSITION),Some(VertexAttributeValues::Float32x3(v)) if v==positions)
            || !matches!(mesh.attribute(Mesh::ATTRIBUTE_NORMAL),Some(VertexAttributeValues::Float32x3(v)) if v==normals)
            || !matches!(mesh.attribute(Mesh::ATTRIBUTE_UV_0),Some(VertexAttributeValues::Float32x2(v)) if v==&live.obj.uv)
            || mesh.indices().map(|i| i.iter().collect::<Vec<_>>())
                != Some(live.obj.indices.iter().map(|i| *i as usize).collect())
        {
            return Err("running accessory buffers changed since publication".into());
        }
        let mut item = observe_live(world, live, geometry_arrays)?;
        let transform = world
            .get::<GlobalTransform>(live.entity)
            .ok_or("running accessory transform absent")?
            .to_matrix();
        if transform != frame.placement
            || world
                .get::<Transform>(live.entity)
                .is_none_or(|local| local.to_matrix() != transform)
        {
            return Err("running accessory placement differs from body".into());
        }
        item["display_transform"] = json!(transform.to_cols_array());
        if geometry_arrays {
            let mesh = world
                .resource::<Assets<Mesh>>()
                .get(&live.mesh)
                .ok_or("running accessory mesh absent")?;
            item["positions"] = json!(match mesh.attribute(Mesh::ATTRIBUTE_POSITION) {
                Some(VertexAttributeValues::Float32x3(v)) => v,
                _ => return Err("running accessory positions absent".into()),
            });
            item["normals"] = json!(match mesh.attribute(Mesh::ATTRIBUTE_NORMAL) {
                Some(VertexAttributeValues::Float32x3(v)) => v,
                _ => return Err("running accessory normals absent".into()),
            });
        }
        accessories.push(item);
    }
    Ok(json!({"requested":requested,"serial":frame.serial,"skin":skin,"accessories":accessories}))
}
