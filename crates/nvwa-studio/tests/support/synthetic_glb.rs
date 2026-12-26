//! Test-only, in-memory GLB and its narrow metadata bridge. No model file is
//! checked in. NvWa's existing asset loader is responsible for all geometry,
//! morph, skin and animation decoding.

use nvwa_core::{CharacterBackend, CharacterProfile, ClipSpec, ParameterSpec, appearance_sha256};
use serde_json::{Value, json};

pub const NAMES: [&str; 2] = ["Head Width", "Chest Depth"];
pub const DEFAULTS: [f32; 2] = [0.25, 0.5];
pub const POSE: &str = "Arm Raise";

#[derive(Default)]
struct Buffer {
    bytes: Vec<u8>,
    views: Vec<Value>,
    accessors: Vec<Value>,
}

impl Buffer {
    fn accessor(&mut self, bytes: Vec<u8>, count: usize, component: u32, kind: &str) -> usize {
        while !self.bytes.len().is_multiple_of(4) {
            self.bytes.push(0);
        }
        let view = self.views.len();
        self.views.push(json!({
            "buffer": 0,
            "byteOffset": self.bytes.len(),
            "byteLength": bytes.len(),
        }));
        self.bytes.extend(bytes);
        let accessor = self.accessors.len();
        self.accessors.push(json!({
            "bufferView": view, "componentType": component, "count": count, "type": kind,
        }));
        accessor
    }

    fn floats<const N: usize>(&mut self, rows: &[[f32; N]], kind: &str, bounds: bool) -> usize {
        let bytes = rows
            .iter()
            .flatten()
            .flat_map(|value| value.to_le_bytes())
            .collect();
        let index = self.accessor(bytes, rows.len(), 5126, kind);
        if bounds {
            let min: Vec<_> = (0..N)
                .map(|i| rows.iter().map(|row| row[i]).fold(f32::INFINITY, f32::min))
                .collect();
            let max: Vec<_> = (0..N)
                .map(|i| {
                    rows.iter()
                        .map(|row| row[i])
                        .fold(f32::NEG_INFINITY, f32::max)
                })
                .collect();
            self.accessors[index]["min"] = json!(min);
            self.accessors[index]["max"] = json!(max);
        }
        index
    }
}

/// Two small triangles on different named joints, with disjoint morph
/// displacements and two constant, distinctly authored skeletal poses.
pub fn generate() -> Vec<u8> {
    let mut bin = Buffer::default();
    let positions = [
        [-0.3, 1.0, 0.0],
        [0.3, 1.0, 0.0],
        [0.0, 1.3, 0.0],
        [0.5, 0.6, 0.0],
        [0.7, 0.6, 0.0],
        [0.6, 0.9, 0.0],
    ];
    let position = bin.floats(&positions, "VEC3", true);
    let normal = bin.floats(&[[0.0, 0.0, 1.0]; 6], "VEC3", false);
    let indices: [[u16; 4]; 6] = [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 0, 0, 0],
        [1, 0, 0, 0],
        [1, 0, 0, 0],
    ];
    let joints = bin.accessor(
        indices
            .iter()
            .flatten()
            .flat_map(|value| value.to_le_bytes())
            .collect(),
        indices.len(),
        5123,
        "VEC4",
    );
    let weights = bin.floats(&[[1.0, 0.0, 0.0, 0.0]; 6], "VEC4", false);
    let head = bin.floats(
        &[
            [-0.2, 0.0, 0.0],
            [0.2, 0.0, 0.0],
            [0.0; 3],
            [0.0; 3],
            [0.0; 3],
            [0.0; 3],
        ],
        "VEC3",
        true,
    );
    let chest = bin.floats(
        &[
            [0.0; 3],
            [0.0; 3],
            [0.0; 3],
            [0.0, 0.0, 0.18],
            [0.0, 0.0, 0.18],
            [0.0, 0.0, 0.18],
        ],
        "VEC3",
        true,
    );
    let identity = [
        1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
    ];
    let mut shoulder_bind_inverse = identity;
    shoulder_bind_inverse[12] = -0.5;
    shoulder_bind_inverse[13] = -1.0;
    let binds = bin.floats(&[identity, shoulder_bind_inverse], "MAT4", false);
    let time = bin.floats(&[[0.0], [1.0]], "SCALAR", true);
    let idle = bin.floats(&[[0.0, 0.0, 0.0, 1.0]; 2], "VEC4", false);
    let half_turn = std::f32::consts::FRAC_1_SQRT_2;
    let raised = bin.floats(&[[0.0, 0.0, half_turn, half_turn]; 2], "VEC4", false);
    let animation = |name: &str, output: usize| {
        json!({
            "name": name,
            "samplers": [{"input": time, "output": output, "interpolation": "LINEAR"}],
            "channels": [{"sampler": 0, "target": {"node": 3, "path": "rotation"}}],
        })
    };
    while !bin.bytes.len().is_multiple_of(4) {
        bin.bytes.push(0);
    }
    let manifest = json!({
        "asset": {"version": "2.0", "generator": "synthetic NvWa runtime test"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [
            {"name": "Synthetic Rig", "children": [1, 2]},
            {"name": "Surface", "mesh": 0, "skin": 0},
            {"name": "Root", "children": [3]},
            {"name": "Right Shoulder", "translation": [0.5, 1.0, 0.0]},
        ],
        "skins": [{"name": "Synthetic Skin", "skeleton": 2, "joints": [2, 3], "inverseBindMatrices": binds}],
        "meshes": [{
            "name": "Synthetic Mesh",
            "weights": DEFAULTS,
            "extras": {"targetNames": NAMES},
            "primitives": [{
                "attributes": {"POSITION": position, "NORMAL": normal, "JOINTS_0": joints, "WEIGHTS_0": weights},
                "targets": [{"POSITION": head}, {"POSITION": chest}],
            }],
        }],
        "animations": [animation("idle", idle), animation(POSE, raised)],
        "accessors": bin.accessors,
        "bufferViews": bin.views,
        "buffers": [{"byteLength": bin.bytes.len()}],
    });
    let mut json = serde_json::to_vec(&manifest).unwrap();
    while !json.len().is_multiple_of(4) {
        json.push(b' ');
    }
    let mut glb = b"glTF".to_vec();
    glb.extend(2u32.to_le_bytes());
    glb.extend(((12 + 8 + json.len() + 8 + bin.bytes.len()) as u32).to_le_bytes());
    glb.extend((json.len() as u32).to_le_bytes());
    glb.extend(b"JSON");
    glb.extend(json);
    glb.extend((bin.bytes.len() as u32).to_le_bytes());
    glb.extend(b"BIN\0");
    glb.extend(bin.bytes);
    glb
}

/// Map only the generator's narrow single-primitive metadata to the existing
/// character profile. The profile and asset validation remain authoritative.
pub fn profile(bytes: &[u8]) -> CharacterProfile {
    let word = |offset: usize| u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap());
    assert_eq!(&bytes[..4], b"glTF");
    assert_eq!(word(4), 2);
    assert_eq!(word(8) as usize, bytes.len());
    assert_eq!(&bytes[16..20], b"JSON");
    let manifest: Value = serde_json::from_slice(&bytes[20..20 + word(12) as usize]).unwrap();
    let meshes = manifest["meshes"].as_array().unwrap();
    let [mesh] = meshes.as_slice() else {
        panic!("one synthetic mesh required")
    };
    let primitives = mesh["primitives"].as_array().unwrap();
    let [primitive] = primitives.as_slice() else {
        panic!("one synthetic primitive required")
    };
    let names = mesh["extras"]["targetNames"].as_array().unwrap();
    let defaults = mesh["weights"].as_array().unwrap();
    assert_eq!(names.len(), defaults.len());
    assert_eq!(names.len(), primitive["targets"].as_array().unwrap().len());
    let parameters = names
        .iter()
        .zip(defaults)
        .enumerate()
        .map(|(index, (name, default))| ParameterSpec {
            id: name.as_str().unwrap().into(),
            morph_index: index,
            min: 0.0,
            max: 1.0,
            default: default.as_f64().unwrap() as f32,
        })
        .collect();
    let clips = manifest["animations"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .map(|(index, clip)| {
            let duration = clip["samplers"]
                .as_array()
                .unwrap()
                .iter()
                .map(|sampler| {
                    let index = sampler["input"].as_u64().unwrap() as usize;
                    manifest["accessors"][index]["max"][0].as_f64().unwrap() as f32
                })
                .fold(0.0, f32::max);
            ClipSpec {
                id: clip["name"].as_str().unwrap().into(),
                animation_index: index,
                duration_seconds: duration,
            }
        })
        .collect();
    let profile = CharacterProfile {
        backend: CharacterBackend::Glb { schema_version: 1 },
        id: "synthetic-named-glb".into(),
        asset_path: "synthetic.glb".into(),
        asset_sha256: appearance_sha256(bytes),
        license: "CC0-1.0 (generated test data)".into(),
        parameters,
        clips,
    };
    profile.validate_asset_bytes(bytes).unwrap();
    profile
}
