#![cfg(feature = "cpu-render")]
//! Real CLI, assets and CPU runtime; no browser, display server or mock mesh.
use nvwa_core::{CharacterAppearance, CharacterProfile, SceneDocument};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::{Command, Output},
    sync::{Condvar, Mutex, OnceLock},
};
// Each real headless Bevy child can exceed 1 GiB RSS. Cap this test binary's
// simultaneous children without changing the CLI or weakening assertions.
struct RenderSlot;
fn render_slots() -> &'static (Mutex<usize>, Condvar) {
    static SLOTS: OnceLock<(Mutex<usize>, Condvar)> = OnceLock::new();
    SLOTS.get_or_init(|| (Mutex::new(0), Condvar::new()))
}
fn render_slot() -> RenderSlot {
    let (lock, ready) = render_slots();
    let mut active = lock.lock().unwrap();
    while *active >= 3 {
        active = ready.wait(active).unwrap();
    }
    *active += 1;
    RenderSlot
}
impl Drop for RenderSlot {
    fn drop(&mut self) {
        let (lock, ready) = render_slots();
        let mut active = lock.lock().unwrap();
        *active -= 1;
        ready.notify_one();
    }
}
struct Trial(PathBuf);
impl Trial {
    fn new() -> Self {
        static NEXT_DIR: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = NEXT_DIR.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let n = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("nvwa-cpu-{}-{n}-{sequence}", std::process::id()));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
    fn work(&self, name: &str, doc: &SceneDocument) -> PathBuf {
        let path = self.0.join(format!("{name}.json"));
        std::fs::write(&path, doc.to_json().unwrap()).unwrap();
        path
    }
}
impl Drop for Trial {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn assets() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../assets")
}
fn render(work: &Path, root: &Path, out: &Path) -> Output {
    let _slot = render_slot();
    Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args([
            "render".as_ref(),
            work,
            "--assets".as_ref(),
            root,
            "--output".as_ref(),
            out,
            "--width".as_ref(),
            "320".as_ref(),
            "--height".as_ref(),
            "320".as_ref(),
        ])
        .env_remove("DISPLAY")
        .env_remove("WAYLAND_DISPLAY")
        .output()
        .unwrap()
}
fn render_body(work: &Path, root: &Path, out: &Path) -> Output {
    let _slot = render_slot();
    Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args([
            "render".as_ref(),
            work,
            "--assets".as_ref(),
            root,
            "--output".as_ref(),
            out,
            "--width".as_ref(),
            "320".as_ref(),
            "--height".as_ref(),
            "320".as_ref(),
            "--mode".as_ref(),
            "body-reference".as_ref(),
        ])
        .env_remove("DISPLAY")
        .env_remove("WAYLAND_DISPLAY")
        .output()
        .unwrap()
}
fn render_subdivision(work: &Path, root: &Path, out: &Path, mode: &str, level: &str) -> Output {
    let _slot = render_slot();
    Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args([
            "render".as_ref(),
            work,
            "--assets".as_ref(),
            root,
            "--output".as_ref(),
            out,
            "--width".as_ref(),
            "320".as_ref(),
            "--height".as_ref(),
            "320".as_ref(),
            "--mode".as_ref(),
            mode.as_ref(),
            "--subdivision".as_ref(),
            level.as_ref(),
        ])
        .env_remove("DISPLAY")
        .env_remove("WAYLAND_DISPLAY")
        .output()
        .unwrap()
}
fn success(output: Output) -> Value {
    assert!(
        output.status.success(),
        "status={} stderr={}",
        output.status,
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stderr.is_empty());
    serde_json::from_slice::<Value>(&output.stdout).unwrap()["receipt"].clone()
}
fn reject(output: Output, code: &str) {
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stdout.is_empty());
    let e: Value = serde_json::from_slice(&output.stderr).unwrap();
    assert_eq!(e["code"], code, "{e}");
}
fn neutral() -> SceneDocument {
    let mut doc = SceneDocument::from_profile(CharacterProfile::b1_character()).unwrap();
    doc.timeline.clear();
    doc.stage.camera.azimuth_degrees = 0.0;
    doc.stage.camera.elevation_degrees = 0.0;
    doc
}
#[test]
fn level1_is_opt_in_and_preserves_source_work_and_garment() {
    let t = Trial::new();
    let doc = neutral();
    let work = t.work("level1-source", &doc);
    let before = std::fs::read(&work).unwrap();
    let raw = success(render_body(&work, &assets(), &t.0.join("body-raw")));
    let explicit = success(render_subdivision(
        &work,
        &assets(),
        &t.0.join("body-explicit"),
        "body-reference",
        "original",
    ));
    assert_eq!(raw["png_sha256"], explicit["png_sha256"]);
    assert_eq!(raw["parts"], explicit["parts"]);
    assert!(raw.get("subdivision").is_none());
    let level1 = success(render_subdivision(
        &work,
        &assets(),
        &t.0.join("body-level1"),
        "body-reference",
        "level1",
    ));
    assert_eq!(level1["subdivision"], "level1");
    assert_eq!(
        level1["body_topology"],
        "level1_full_fitted_body_from_restored_clothing_hidden_source_quads"
    );
    assert_eq!(raw["work_sha256"], level1["work_sha256"]);
    assert_eq!(std::fs::read(&work).unwrap(), before);
    assert_eq!(
        std::fs::read(t.0.join("body-level1/work.nvwa.json")).unwrap(),
        before
    );
    assert_ne!(raw["png_sha256"], level1["png_sha256"]);
    assert!(level1["parts"][0][1].as_u64().unwrap() > raw["parts"][0][1].as_u64().unwrap());
    let dressed_raw = success(render(&work, &assets(), &t.0.join("dressed-raw")));
    let dressed_level1 = success(render_subdivision(
        &work,
        &assets(),
        &t.0.join("dressed-level1"),
        "silhouette",
        "level1",
    ));
    assert_eq!(dressed_raw["parts"][1], dressed_level1["parts"][1]);
    assert_ne!(dressed_raw["png_sha256"], dressed_level1["png_sha256"]);
    let mut changed_doc = doc.clone();
    changed_doc
        .character
        .parameters
        .insert("hip_width".into(), 1.0);
    changed_doc.character.diagnostic_pose = Some("knee".into());
    let changed_work = t.work("level1-changed", &changed_doc);
    let changed = success(render_subdivision(
        &changed_work,
        &assets(),
        &t.0.join("body-level1-changed"),
        "body-reference",
        "level1",
    ));
    assert_eq!(changed["subdivision"], "level1");
    assert_ne!(level1["geometry_sha256"], changed["geometry_sha256"]);
    assert_ne!(level1["png_sha256"], changed["png_sha256"]);
    reject(
        render_subdivision(
            &work,
            &assets(),
            &t.0.join("invalid-level"),
            "body-reference",
            "level2",
        ),
        "unsupported_render",
    );
    assert!(!t.0.join("invalid-level").exists());
}
#[test]
fn real_cpu_export_repeats_preserves_work_and_obeys_saved_camera_shape_and_pose() {
    let t = Trial::new();
    let mut doc = neutral();
    let work = t.work("front", &doc);
    let before = std::fs::read(&work).unwrap();
    let front = success(render(&work, &assets(), &t.0.join("front")));
    let repeat = success(render(&work, &assets(), &t.0.join("repeat")));
    assert_eq!(front["png_sha256"], repeat["png_sha256"]);
    assert_eq!(front["geometry_sha256"], repeat["geometry_sha256"]);
    assert_eq!(front["parts"].as_array().unwrap().len(), 2);
    assert!(front["covered_pixels"].as_u64().unwrap() > 100);
    assert_eq!(std::fs::read(&work).unwrap(), before);
    assert_eq!(
        std::fs::read(t.0.join("front/work.nvwa.json")).unwrap(),
        before
    );
    let original = std::fs::read(t.0.join("front/actual.png")).unwrap();
    reject(
        render(&work, &assets(), &t.0.join("front")),
        "output_exists",
    );
    assert_eq!(
        std::fs::read(t.0.join("front/actual.png")).unwrap(),
        original
    );
    doc.stage.camera.azimuth_degrees = 90.0;
    let side = success(render(&t.work("side", &doc), &assets(), &t.0.join("side")));
    assert_eq!(front["geometry_sha256"], side["geometry_sha256"]);
    assert_ne!(front["png_sha256"], side["png_sha256"]);
    assert_eq!(side["camera"]["azimuth_degrees"], 90.0);
    doc.stage.camera.azimuth_degrees = 0.0;
    doc.character.parameters.insert("hip_width".into(), 1.0);
    let wide = success(render(&t.work("wide", &doc), &assets(), &t.0.join("wide")));
    assert_ne!(front["geometry_sha256"], wide["geometry_sha256"]);
    assert_ne!(front["png_sha256"], wide["png_sha256"]);
    doc.character.diagnostic_pose = Some("knee".into());
    let knee = success(render(&t.work("knee", &doc), &assets(), &t.0.join("knee")));
    assert_ne!(wide["geometry_sha256"], knee["geometry_sha256"]);
    assert_ne!(wide["png_sha256"], knee["png_sha256"]);
}

#[test]
fn body_reference_restores_clothing_hidden_body_across_views_and_pose() {
    let t = Trial::new();
    let mut doc = neutral();
    doc.stage.camera.distance = 4.2;
    doc.stage.camera.target_height = 0.95;
    let front_work = t.work("body-front", &doc);
    let combined = success(render(&front_work, &assets(), &t.0.join("combined-front")));
    let front = success(render_body(&front_work, &assets(), &t.0.join("body-front")));
    assert_eq!(combined["mode"], "silhouette");
    assert_eq!(combined["parts"].as_array().unwrap().len(), 2);
    assert_eq!(front["mode"], "body_reference");
    assert_eq!(front["parts"].as_array().unwrap().len(), 1);
    assert_eq!(front["parts"][0][0], "body");
    assert_eq!(front["parts"][0][1], combined["parts"][0][1]);
    assert_eq!(front["parts"][0][2], 26_756);
    assert!(front["parts"][0][2].as_u64().unwrap() > combined["parts"][0][2].as_u64().unwrap());
    assert!(front["covered_pixels"].as_u64().unwrap() > 100);
    assert_ne!(front["png_sha256"], combined["png_sha256"]);
    assert_eq!(
        front["body_topology"],
        "full_fitted_body_restored_clothing_hidden_triangles_same_skinned_frame"
    );
    assert_eq!(
        std::fs::read(&front_work).unwrap(),
        std::fs::read(t.0.join("body-front/work.nvwa.json")).unwrap()
    );
    reject(
        render_body(&front_work, &assets(), &t.0.join("body-front")),
        "output_exists",
    );

    let mut views = std::collections::BTreeSet::new();
    views.insert(front["png_sha256"].as_str().unwrap().to_owned());
    let mut side_png = None;
    for (name, azimuth) in [("quarter", 45.0), ("side", 90.0), ("back", 180.0)] {
        doc.stage.camera.azimuth_degrees = azimuth;
        let work = t.work(&format!("body-{name}"), &doc);
        let image = success(render_body(
            &work,
            &assets(),
            &t.0.join(format!("body-{name}")),
        ));
        assert_eq!(image["parts"].as_array().unwrap().len(), 1);
        assert_eq!(image["parts"][0][2], front["parts"][0][2]);
        assert_eq!(image["camera"]["azimuth_degrees"], azimuth);
        assert!(image["covered_pixels"].as_u64().unwrap() > 100);
        if name == "side" {
            side_png = Some(image["png_sha256"].clone());
        }
        views.insert(image["png_sha256"].as_str().unwrap().to_owned());
    }
    assert!(
        views.len() >= 3,
        "body reference views should retain distinct perspectives"
    );
    doc.stage.camera.azimuth_degrees = 90.0;
    doc.character.diagnostic_pose = Some("knee".into());
    let knee = success(render_body(
        &t.work("body-knee", &doc),
        &assets(),
        &t.0.join("body-knee"),
    ));
    assert_eq!(knee["parts"].as_array().unwrap().len(), 1);
    assert_ne!(Some(knee["png_sha256"].clone()), side_png);
}

#[test]
fn body_reference_shows_waist_hip_and_leg_recipe_without_garment() {
    let t = Trial::new();
    let mut doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    doc.stage.camera.distance = 4.2;
    doc.stage.camera.target_height = 0.95;
    doc.stage.camera.elevation_degrees = 0.0;
    let zero_parameters = doc.character.parameters.clone();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0), ("back", 180.0)] {
        doc.stage.camera.azimuth_degrees = azimuth;
        let zero = success(render_body(
            &t.work(&format!("{view}-zero"), &doc),
            &assets(),
            &t.0.join(format!("{view}-zero")),
        ));
        for (key, value) in [
            ("waist_circumference", -1.0),
            ("hip_depth", 1.0),
            ("buttocks_volume", 1.0),
            ("thigh_girth", 1.0),
            ("calf_girth", 1.0),
        ] {
            doc.character.parameters.insert(key.into(), value);
        }
        let shaped = success(render_body(
            &t.work(&format!("{view}-shaped"), &doc),
            &assets(),
            &t.0.join(format!("{view}-shaped")),
        ));
        assert_eq!(zero["parts"].as_array().unwrap().len(), 1);
        assert_eq!(shaped["parts"].as_array().unwrap().len(), 1);
        assert_eq!(zero["parts"][0][2], 26_756);
        assert_eq!(zero["parts"][0][2], shaped["parts"][0][2]);
        assert_ne!(
            zero["png_sha256"], shaped["png_sha256"],
            "{view} body proportions must be visible"
        );
        doc.character.parameters = zero_parameters.clone();
    }
}
#[test]
fn unsupported_work_and_corrupt_assets_never_publish_output() {
    let t = Trial::new();
    let doc = SceneDocument::from_profile(CharacterProfile::b1_character()).unwrap();
    let out = t.0.join("rejected");
    reject(
        render(&t.work("motion", &doc), &assets(), &out),
        "unsupported_render",
    );
    assert!(!out.exists());
    let mut doc = neutral();
    doc.character.appearance =
        CharacterAppearance::b1_cc0_for(&doc.profile.backend, true, true, true).unwrap();
    reject(
        render(&t.work("appearance", &doc), &assets(), &out),
        "unsupported_render",
    );
    assert!(!out.exists());
    let doc = neutral();
    let work = t.work("static", &doc);
    let root = t.0.join("bad-assets");
    let manifest_path = root.join(&doc.profile.asset_path);
    std::fs::create_dir_all(manifest_path.parent().unwrap()).unwrap();
    let good = assets().join(&doc.profile.asset_path);
    std::fs::copy(&good, &manifest_path).unwrap();
    let manifest: Value = serde_json::from_slice(&std::fs::read(&good).unwrap()).unwrap();
    for file in manifest["files"].as_array().unwrap() {
        let relative = file["path"].as_str().unwrap();
        let target = manifest_path.parent().unwrap().join(relative);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(good.parent().unwrap().join(relative), target).unwrap();
    }
    let body = manifest_path.parent().unwrap().join("base.obj");
    let mut corrupted = std::fs::read(&body).unwrap();
    corrupted[0] ^= 1;
    std::fs::write(body, corrupted).unwrap();
    let failure = render(&work, &root, &out);
    assert_eq!(failure.status.code(), Some(1));
    assert!(failure.stdout.is_empty());
    assert!(!out.exists());
    let error: Value = serde_json::from_slice(&failure.stderr).unwrap();
    assert!(
        error["message"].as_str().unwrap().contains("hash")
            || error["message"].as_str().unwrap().contains("SHA"),
        "{error}"
    );
}

#[test]
fn static_waist_real_front_side_extremes_repeat_and_mixed_recipe() {
    let t = Trial::new();
    let mut doc = SceneDocument::from_profile(CharacterProfile::b1_character_waist()).unwrap();
    doc.stage.camera.elevation_degrees = 0.0;
    let mut zero_geometry = None;
    for (label, azimuth) in [("front", 0.0), ("side", 90.0)] {
        doc.stage.camera.azimuth_degrees = azimuth;
        let mut images = std::collections::BTreeSet::new();
        for (tier, value) in [("small", -1.0), ("zero", 0.0), ("large", 1.0)] {
            doc.character
                .parameters
                .insert("waist_circumference".into(), value);
            let name = format!("{label}-{tier}");
            let work = t.work(&name, &doc);
            let result = success(render(&work, &assets(), &t.0.join(&name)));
            assert!(result["covered_pixels"].as_u64().unwrap() > 100);
            assert_eq!(result["parts"].as_array().unwrap().len(), 2);
            assert!(images.insert(result["png_sha256"].as_str().unwrap().to_string()));
            if tier == "zero" {
                if let Some(ref previous) = zero_geometry {
                    assert_eq!(&result["geometry_sha256"], previous);
                }
                zero_geometry = Some(result["geometry_sha256"].clone());
                let repeated = success(render(
                    &work,
                    &assets(),
                    &t.0.join(format!("{name}-repeat")),
                ));
                assert_eq!(result["png_sha256"], repeated["png_sha256"]);
            }
        }
    }
    doc.character.parameters.insert("hip_width".into(), -0.5);
    doc.character.parameters.insert("torso_length".into(), 0.5);
    let mixed = success(render(
        &t.work("mixed", &doc),
        &assets(),
        &t.0.join("mixed"),
    ));
    assert_ne!(Some(mixed["geometry_sha256"].clone()), zero_geometry);
}

#[test]
fn static_waist_zero_preserves_legacy_zero_silhouette() {
    let t = Trial::new();
    let old = neutral();
    let mut new = SceneDocument::from_profile(CharacterProfile::b1_character_waist()).unwrap();
    new.stage = old.stage.clone();
    let legacy = success(render(
        &t.work("legacy-zero", &old),
        &assets(),
        &t.0.join("legacy-zero"),
    ));
    let waist = success(render(
        &t.work("waist-zero", &new),
        &assets(),
        &t.0.join("waist-zero"),
    ));
    assert_eq!(legacy["png_sha256"], waist["png_sha256"]);
    assert_eq!(legacy["covered_pixels"], waist["covered_pixels"]);
}

#[test]
fn static_leg_controls_change_actual_front_and_side_silhouettes_and_knee_pose_renders() {
    let t = Trial::new();
    let mut old = SceneDocument::from_profile(CharacterProfile::b1_character_waist()).unwrap();
    old.stage.camera.elevation_degrees = 0.0;
    let mut doc = SceneDocument::from_profile(CharacterProfile::b1_character_legs()).unwrap();
    doc.stage = old.stage.clone();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0)] {
        old.stage.camera.azimuth_degrees = azimuth;
        doc.stage.camera.azimuth_degrees = azimuth;
        let predecessor = success(render(
            &t.work(&format!("v5-{view}"), &old),
            &assets(),
            &t.0.join(format!("v5-{view}")),
        ));
        let zero = success(render(
            &t.work(&format!("v6-{view}-zero"), &doc),
            &assets(),
            &t.0.join(format!("v6-{view}-zero")),
        ));
        assert_eq!(
            predecessor["geometry_sha256"], zero["geometry_sha256"],
            "zero must retain v5 geometry in {view}"
        );
        assert_eq!(
            predecessor["png_sha256"], zero["png_sha256"],
            "zero must retain v5 silhouette in {view}"
        );
        for key in [
            "thigh_length",
            "lower_leg_length",
            "thigh_girth",
            "calf_girth",
        ] {
            for (sign, value) in [("decr", -1.0), ("incr", 1.0)] {
                doc.character.parameters.insert(key.into(), value);
                let name = format!("{view}-{key}-{sign}");
                let changed = success(render(&t.work(&name, &doc), &assets(), &t.0.join(&name)));
                assert_ne!(
                    zero["geometry_sha256"], changed["geometry_sha256"],
                    "{name} must deform actual mesh"
                );
                assert_ne!(
                    zero["png_sha256"], changed["png_sha256"],
                    "{name} must change visible silhouette"
                );
                assert_eq!(changed["parts"].as_array().unwrap().len(), 2);
                assert!(changed["covered_pixels"].as_u64().unwrap() > 100);
                doc.character.parameters.insert(key.into(), 0.0);
            }
        }
    }
    doc.character.parameters.insert("thigh_length".into(), 0.5);
    doc.character
        .parameters
        .insert("lower_leg_length".into(), -0.5);
    doc.character.parameters.insert("thigh_girth".into(), 0.5);
    doc.character.parameters.insert("calf_girth".into(), -0.5);
    let mixed = success(render(
        &t.work("leg-mixed", &doc),
        &assets(),
        &t.0.join("leg-mixed"),
    ));
    doc.character.diagnostic_pose = Some("knee".into());
    let bent = success(render(
        &t.work("leg-mixed-knee", &doc),
        &assets(),
        &t.0.join("leg-mixed-knee"),
    ));
    assert_ne!(mixed["geometry_sha256"], bent["geometry_sha256"]);
    assert_ne!(mixed["png_sha256"], bent["png_sha256"]);
}

#[test]
fn static_upper_body_controls_change_actual_mesh_and_shoulder_elbow_pose_render() {
    let t = Trial::new();
    let mut visible = std::collections::BTreeMap::new();
    let mut old = SceneDocument::from_profile(CharacterProfile::b1_character_legs()).unwrap();
    old.stage.camera.elevation_degrees = 0.0;
    let mut doc = SceneDocument::from_profile(CharacterProfile::b1_character_upper_body()).unwrap();
    doc.stage = old.stage.clone();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0)] {
        old.stage.camera.azimuth_degrees = azimuth;
        doc.stage.camera.azimuth_degrees = azimuth;
        let predecessor = success(render(
            &t.work(&format!("v6-{view}"), &old),
            &assets(),
            &t.0.join(format!("v6-{view}")),
        ));
        let zero = success(render(
            &t.work(&format!("v7-{view}-zero"), &doc),
            &assets(),
            &t.0.join(format!("v7-{view}-zero")),
        ));
        assert_eq!(
            predecessor["geometry_sha256"], zero["geometry_sha256"],
            "v7 zero geometry must retain v6 in {view}"
        );
        assert_eq!(
            predecessor["png_sha256"], zero["png_sha256"],
            "v7 zero image must retain v6 in {view}"
        );
        for key in ["bust_circumference", "shoulder_span", "upper_arm_girth"] {
            for (sign, value) in [("decr", -1.0), ("incr", 1.0)] {
                doc.character.parameters.insert(key.into(), value);
                let name = format!("{view}-{key}-{sign}");
                let changed = success(render(&t.work(&name, &doc), &assets(), &t.0.join(&name)));
                assert_ne!(
                    zero["geometry_sha256"], changed["geometry_sha256"],
                    "{name} must change mesh"
                );
                if zero["png_sha256"] != changed["png_sha256"] {
                    visible.insert(key, true);
                }
                assert!(changed["covered_pixels"].as_u64().unwrap() > 100);
                doc.character.parameters.insert(key.into(), 0.0);
            }
        }
    }
    for key in ["bust_circumference", "shoulder_span", "upper_arm_girth"] {
        assert_eq!(
            visible.get(key),
            Some(&true),
            "{key} must be visible in front or side view"
        );
    }
    doc.character
        .parameters
        .insert("bust_circumference".into(), 0.5);
    doc.character.parameters.insert("shoulder_span".into(), 0.5);
    doc.character
        .parameters
        .insert("upper_arm_girth".into(), 0.5);
    let neutral = success(render(
        &t.work("upper-mixed", &doc),
        &assets(),
        &t.0.join("upper-mixed"),
    ));
    for pose in ["shoulder", "elbow"] {
        doc.character.diagnostic_pose = Some(pose.into());
        let changed = success(render(
            &t.work(&format!("upper-mixed-{pose}"), &doc),
            &assets(),
            &t.0.join(format!("upper-mixed-{pose}")),
        ));
        assert_ne!(neutral["geometry_sha256"], changed["geometry_sha256"]);
    }
}

#[test]
fn upper_body_export_is_discoverable_as_supported() {
    let trial = Trial::new();
    let doc = SceneDocument::from_profile(CharacterProfile::b1_character_upper_body()).unwrap();
    let work = trial.work("v7-discovery", &doc);
    let output = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args(["describe-capabilities".as_ref(), work.as_path()])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let capabilities: Value = serde_json::from_slice(&output.stdout).unwrap();
    let exporter = &capabilities["cpu_render"];
    assert_eq!(exporter["compiled"], true);
    assert_eq!(exporter["current_work_supported"], true);
    assert!(
        exporter["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .any(|id| id.as_str() == Some(doc.profile.id.as_str()))
    );
    assert!(exporter["usage"].as_str().unwrap().contains("upper-body"));
}

#[test]
fn hip_contour_controls_change_actual_front_side_and_back_render() {
    let trial = Trial::new();
    let mut previous =
        SceneDocument::from_profile(CharacterProfile::b1_character_upper_body()).unwrap();
    let mut doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    previous.stage.camera.elevation_degrees = 0.0;
    doc.stage = previous.stage.clone();
    let mut visible = std::collections::BTreeMap::new();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0), ("back", 180.0)] {
        previous.stage.camera.azimuth_degrees = azimuth;
        doc.stage.camera.azimuth_degrees = azimuth;
        let old = success(render(
            &trial.work(&format!("v7-{view}"), &previous),
            &assets(),
            &trial.0.join(format!("v7-{view}")),
        ));
        let zero = success(render(
            &trial.work(&format!("v8-{view}-zero"), &doc),
            &assets(),
            &trial.0.join(format!("v8-{view}-zero")),
        ));
        assert_eq!(
            old["geometry_sha256"], zero["geometry_sha256"],
            "{view} zero geometry"
        );
        assert_eq!(old["png_sha256"], zero["png_sha256"], "{view} zero image");
        for key in ["hip_depth", "buttocks_volume"] {
            for (sign, value) in [("decr", -1.0), ("incr", 1.0)] {
                doc.character.parameters.insert(key.into(), value);
                let name = format!("v8-{view}-{key}-{sign}");
                let changed = success(render(
                    &trial.work(&name, &doc),
                    &assets(),
                    &trial.0.join(&name),
                ));
                assert_ne!(
                    zero["geometry_sha256"], changed["geometry_sha256"],
                    "{name} must deform mesh"
                );
                if zero["png_sha256"] != changed["png_sha256"] {
                    visible.insert(key, true);
                }
                assert!(changed["covered_pixels"].as_u64().unwrap() > 100);
                doc.character.parameters.insert(key.into(), 0.0);
            }
        }
    }
    for key in ["hip_depth", "buttocks_volume"] {
        assert_eq!(
            visible.get(key),
            Some(&true),
            "{key} must change a visible silhouette"
        );
    }
    doc.character.parameters.insert("hip_depth".into(), 0.5);
    doc.character
        .parameters
        .insert("buttocks_volume".into(), 0.5);
    let neutral = success(render(
        &trial.work("v8-mixed", &doc),
        &assets(),
        &trial.0.join("v8-mixed"),
    ));
    doc.character.diagnostic_pose = Some("knee".into());
    let knee = success(render(
        &trial.work("v8-mixed-knee", &doc),
        &assets(),
        &trial.0.join("v8-mixed-knee"),
    ));
    assert_ne!(neutral["geometry_sha256"], knee["geometry_sha256"]);
}

#[test]
fn hip_contour_export_is_discoverable_as_supported() {
    let trial = Trial::new();
    let doc = SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    let work = trial.work("v8-discovery", &doc);
    let output = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args(["describe-capabilities".as_ref(), work.as_path()])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let capabilities: Value = serde_json::from_slice(&output.stdout).unwrap();
    let exporter = &capabilities["cpu_render"];
    assert_eq!(exporter["current_work_supported"], true);
    assert!(
        exporter["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .any(|id| id.as_str() == Some(doc.profile.id.as_str()))
    );
    assert!(exporter["usage"].as_str().unwrap().contains("hip-contour"));
}

#[test]
fn hip_contour_multi_target_body_reference_repeats_geometry_across_runs_and_views() {
    let trial = Trial::new();
    let render_small = |work: &Path, out: &Path| {
        let _slot = render_slot();
        let root = assets();
        Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
            .args([
                "render".as_ref(),
                work,
                "--assets".as_ref(),
                root.as_path(),
                "--output".as_ref(),
                out,
                "--width".as_ref(),
                "64".as_ref(),
                "--height".as_ref(),
                "64".as_ref(),
                "--mode".as_ref(),
                "body-reference".as_ref(),
            ])
            .env_remove("DISPLAY")
            .env_remove("WAYLAND_DISPLAY")
            .output()
            .unwrap()
    };
    let mut doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    doc.stage.camera.azimuth_degrees = 0.0;
    doc.stage.camera.elevation_degrees = 0.0;
    let neutral = success(render_small(
        &trial.work("v8-neutral", &doc),
        &trial.0.join("v8-neutral"),
    ));
    for key in ["waist_circumference", "hip_width", "hip_depth"] {
        doc.character.parameters.insert(key.into(), 0.75);
    }
    let shaped_front = trial.work("v8-shaped-front", &doc);
    let first = success(render_small(&shaped_front, &trial.0.join("v8-shaped-1")));
    assert_eq!(first["mode"], "body_reference");
    assert_eq!(first["profile"], "nvwa-mpfb-b1-hip-contour-v1");
    assert_eq!(first["width"], 64);
    assert_eq!(first["height"], 64);
    assert_eq!(first["parts"].as_array().unwrap().len(), 1);
    assert_eq!(first["parts"][0][0], "body");
    assert!(first["covered_pixels"].as_u64().unwrap() > 0);
    assert_eq!(first["parameters"]["waist_circumference"], 0.75);
    assert_eq!(first["parameters"]["hip_width"], 0.75);
    assert_eq!(first["parameters"]["hip_depth"], 0.75);
    assert_ne!(first["geometry_sha256"], neutral["geometry_sha256"]);
    assert_ne!(first["png_sha256"], neutral["png_sha256"]);
    for run in 2..=4 {
        let repeat = success(render_small(
            &shaped_front,
            &trial.0.join(format!("v8-shaped-{run}")),
        ));
        assert_eq!(repeat["work_sha256"], first["work_sha256"]);
        assert_eq!(repeat["geometry_sha256"], first["geometry_sha256"]);
        assert_eq!(repeat["pixels_sha256"], first["pixels_sha256"]);
        assert_eq!(repeat["png_sha256"], first["png_sha256"]);
    }
    doc.stage.camera.azimuth_degrees = 90.0;
    let side = success(render_small(
        &trial.work("v8-shaped-side", &doc),
        &trial.0.join("v8-shaped-side"),
    ));
    assert_eq!(side["camera"]["azimuth_degrees"], 90.0);
    assert_eq!(side["geometry_sha256"], first["geometry_sha256"]);
    assert_ne!(side["png_sha256"], first["png_sha256"]);
}

#[test]
fn arm_proportions_change_actual_front_side_and_elbow_render() {
    let trial = Trial::new();
    let mut previous =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    let mut doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_arm_proportions()).unwrap();
    previous.stage.camera.elevation_degrees = 0.0;
    doc.stage = previous.stage.clone();
    let mut visible = std::collections::BTreeMap::new();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0)] {
        previous.stage.camera.azimuth_degrees = azimuth;
        doc.stage.camera.azimuth_degrees = azimuth;
        let old = success(render(
            &trial.work(&format!("v8-{view}"), &previous),
            &assets(),
            &trial.0.join(format!("v8-{view}")),
        ));
        let zero = success(render(
            &trial.work(&format!("v9-{view}-zero"), &doc),
            &assets(),
            &trial.0.join(format!("v9-{view}-zero")),
        ));
        assert_eq!(
            old["geometry_sha256"], zero["geometry_sha256"],
            "{view} zero geometry"
        );
        assert_eq!(old["png_sha256"], zero["png_sha256"], "{view} zero image");
        for key in ["upper_arm_length", "forearm_length", "wrist_circumference"] {
            for (sign, value) in [("decr", -1.0), ("incr", 1.0)] {
                doc.character.parameters.insert(key.into(), value);
                let name = format!("v9-{view}-{key}-{sign}");
                let changed = success(render(
                    &trial.work(&name, &doc),
                    &assets(),
                    &trial.0.join(&name),
                ));
                assert_ne!(
                    zero["geometry_sha256"], changed["geometry_sha256"],
                    "{name} must deform mesh"
                );
                if zero["png_sha256"] != changed["png_sha256"] {
                    visible.insert(key, true);
                }
                assert!(changed["covered_pixels"].as_u64().unwrap() > 100);
                doc.character.parameters.insert(key.into(), 0.0);
            }
        }
    }
    for key in ["upper_arm_length", "forearm_length", "wrist_circumference"] {
        assert_eq!(
            visible.get(key),
            Some(&true),
            "{key} must change a visible silhouette"
        );
    }
    doc.character
        .parameters
        .insert("upper_arm_length".into(), 0.5);
    doc.character
        .parameters
        .insert("forearm_length".into(), 0.5);
    doc.character
        .parameters
        .insert("wrist_circumference".into(), 0.5);
    let neutral = success(render(
        &trial.work("v9-mixed", &doc),
        &assets(),
        &trial.0.join("v9-mixed"),
    ));
    doc.character.diagnostic_pose = Some("elbow".into());
    let elbow = success(render(
        &trial.work("v9-mixed-elbow", &doc),
        &assets(),
        &trial.0.join("v9-mixed-elbow"),
    ));
    assert_ne!(neutral["geometry_sha256"], elbow["geometry_sha256"]);
}

#[test]
fn arm_proportions_export_is_discoverable_as_supported() {
    let trial = Trial::new();
    let doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_arm_proportions()).unwrap();
    let work = trial.work("v9-discovery", &doc);
    let output = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args(["describe-capabilities".as_ref(), work.as_path()])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let capabilities: Value = serde_json::from_slice(&output.stdout).unwrap();
    let exporter = &capabilities["cpu_render"];
    assert_eq!(exporter["current_work_supported"], true);
    assert!(
        exporter["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .any(|id| id.as_str() == Some(doc.profile.id.as_str()))
    );
    assert!(
        exporter["usage"]
            .as_str()
            .unwrap()
            .contains("arm-proportions")
    );
}

#[test]
fn chest_placement_change_actual_front_side_back_and_shoulder_render() {
    let trial = Trial::new();
    let mut previous =
        SceneDocument::from_profile(CharacterProfile::b1_character_arm_proportions()).unwrap();
    let mut doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_chest_placement()).unwrap();
    previous.stage.camera.elevation_degrees = 0.0;
    doc.stage = previous.stage.clone();
    let mut visible = std::collections::BTreeSet::new();
    for (view, azimuth) in [("front", 0.0), ("side", 90.0), ("back", 180.0)] {
        previous.stage.camera.azimuth_degrees = azimuth;
        doc.stage.camera.azimuth_degrees = azimuth;
        let old = success(render(
            &trial.work(&format!("v9-{view}"), &previous),
            &assets(),
            &trial.0.join(format!("v9-{view}")),
        ));
        let zero = success(render(
            &trial.work(&format!("v10-{view}-zero"), &doc),
            &assets(),
            &trial.0.join(format!("v10-{view}-zero")),
        ));
        assert_eq!(
            old["geometry_sha256"], zero["geometry_sha256"],
            "{view} zero geometry"
        );
        assert_eq!(old["png_sha256"], zero["png_sha256"], "{view} zero image");
        for key in ["breast_spacing", "breast_vertical_position"] {
            for (sign, value) in [("decr", -1.0), ("incr", 1.0)] {
                doc.character.parameters.insert(key.into(), value);
                let name = format!("v10-{view}-{key}-{sign}");
                let changed = success(render(
                    &trial.work(&name, &doc),
                    &assets(),
                    &trial.0.join(&name),
                ));
                assert_ne!(
                    zero["geometry_sha256"], changed["geometry_sha256"],
                    "{name} must deform mesh"
                );
                if zero["png_sha256"] != changed["png_sha256"] {
                    visible.insert((key, sign));
                }
                assert!(changed["covered_pixels"].as_u64().unwrap() > 100);
                doc.character.parameters.insert(key.into(), 0.0);
            }
        }
    }
    for key in ["breast_spacing", "breast_vertical_position"] {
        for sign in ["decr", "incr"] {
            assert!(
                visible.contains(&(key, sign)),
                "{key} {sign} must change a visible rendered view"
            );
        }
    }
    doc.character
        .parameters
        .insert("breast_spacing".into(), 0.5);
    doc.character
        .parameters
        .insert("breast_vertical_position".into(), 0.5);
    let neutral = success(render(
        &trial.work("v10-mixed", &doc),
        &assets(),
        &trial.0.join("v10-mixed"),
    ));
    doc.character.diagnostic_pose = Some("shoulder".into());
    let shoulder = success(render(
        &trial.work("v10-mixed-shoulder", &doc),
        &assets(),
        &trial.0.join("v10-mixed-shoulder"),
    ));
    assert_ne!(neutral["geometry_sha256"], shoulder["geometry_sha256"]);
}

#[test]
fn chest_placement_export_is_discoverable_as_supported() {
    let trial = Trial::new();
    let doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_chest_placement()).unwrap();
    let work = trial.work("v10-discovery", &doc);
    let output = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
        .args(["describe-capabilities".as_ref(), work.as_path()])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let capabilities: Value = serde_json::from_slice(&output.stdout).unwrap();
    let exporter = &capabilities["cpu_render"];
    assert_eq!(exporter["current_work_supported"], true);
    assert!(
        exporter["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .any(|id| id.as_str() == Some(doc.profile.id.as_str()))
    );
    assert!(
        exporter["usage"]
            .as_str()
            .unwrap()
            .contains("chest-placement")
    );
}

#[test]
fn static_body_glb_from_saved_waist_and_pose_matches_evaluated_snapshot() {
    use sha2::{Digest, Sha256};
    use std::collections::BTreeMap;
    let t = Trial::new();
    let root = assets();
    let cli = |args: &[&Path]| {
        let _slot = render_slot();
        Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
            .args(args)
            .output()
            .unwrap()
    };
    let base = t.0.join("baseline.json");
    let created = cli(&[Path::new("new-character-waist"), &root, &base]);
    assert!(created.status.success(), "{:?}", created);
    let original = std::fs::read(&base).unwrap();
    let baseline = SceneDocument::from_json(std::str::from_utf8(&original).unwrap()).unwrap();
    let edit = |input: &Path, output: &Path, revision, command: Value| {
        let path = t.0.join("command.json");
        std::fs::write(&path, serde_json::to_vec(&serde_json::json!({
            "command_id":format!("glb-{revision}"),"expected_revision":revision,"command":command
        })).unwrap()).unwrap();
        let result = cli(&[Path::new("apply"), input, &path, output]);
        assert!(result.status.success(), "{:?}", result);
    };
    let waist = t.0.join("waist.json");
    let repeat = t.0.join("waist-repeat.json");
    for path in [&waist, &repeat] {
        edit(
            &base,
            path,
            0,
            serde_json::json!({"type":"set_parameters","character_id":baseline.character.id,"values":{"waist_circumference":1.0}}),
        );
    }
    let posed = t.0.join("posed.json");
    edit(
        &waist,
        &posed,
        1,
        serde_json::json!({"type":"set_diagnostic_pose","character_id":baseline.character.id,"pose_id":"elbow"}),
    );
    let scaled = t.0.join("scaled.json");
    edit(
        &posed,
        &scaled,
        2,
        serde_json::json!({"type":"set_scale","character_id":baseline.character.id,"scale":1.25}),
    );
    let manifest_path = root.join(&baseline.profile.asset_path);
    let manifest = std::fs::read(&manifest_path).unwrap();
    let descriptor: Value = serde_json::from_slice(&manifest).unwrap();
    let mut asset_bytes = BTreeMap::new();
    for file in descriptor["files"].as_array().unwrap() {
        let relative = Path::new(&baseline.profile.asset_path)
            .parent()
            .unwrap()
            .join(file["path"].as_str().unwrap());
        asset_bytes.insert(
            relative.to_str().unwrap().to_owned(),
            std::fs::read(root.join(&relative)).unwrap(),
        );
    }
    asset_bytes.insert(baseline.profile.asset_path.clone(), manifest);
    let export = |work: &Path, out: &Path| {
        cli(&[
            Path::new("export-body-glb"),
            work,
            Path::new("--assets"),
            &root,
            Path::new("--output"),
            out,
        ])
    };
    let mut evaluated = Vec::new();
    for (label, work) in [("baseline", &base), ("waist", &waist), ("posed", &scaled)] {
        let saved = std::fs::read(work).unwrap();
        let doc = SceneDocument::from_json(std::str::from_utf8(&saved).unwrap()).unwrap();
        let valid = cli(&[Path::new("validate"), work, &root]);
        assert!(valid.status.success(), "{:?}", valid);
        let out = t.0.join(format!("{label}-glb"));
        let receipt = success(export(work, &out));
        let glb = out.join("body.glb");
        let raw_glb = std::fs::read(&glb).unwrap();
        assert_eq!(
            receipt["glb_sha256"],
            format!("{:x}", Sha256::digest(&raw_glb))
        );
        assert_eq!(
            receipt["work_sha256"],
            format!("{:x}", Sha256::digest(&saved))
        );
        assert_eq!(
            receipt["diagnostic_pose"],
            serde_json::json!(doc.character.diagnostic_pose)
        );
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 1);
        // Independently evaluate the admitted Work in the runtime, then read
        // actual on-disk GLB accessors using the existing Python fixture parser.
        let snapshot = nvwa_runtime::evaluate_static_body(&doc, asset_bytes.clone()).unwrap();
        let expected = t.0.join(format!("{label}-expected.json"));
        std::fs::write(&expected, serde_json::to_vec(&serde_json::json!({
            "positions":snapshot.positions,"texcoords":snapshot.texcoords,"indices":snapshot.indices,
            "source_ids":snapshot.source_ids,"render_slots":snapshot.render_slots,"stage_transform":snapshot.stage_transform
        })).unwrap()).unwrap();
        let check = Command::new("python3")
            .arg("-B")
            .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/check_static_body_glb.py"))
            .arg(&glb)
            .arg(&expected)
            .arg(manifest_path.parent().unwrap().join("base.obj"))
            .output()
            .unwrap();
        assert!(
            check.status.success(),
            "{}: {}",
            label,
            String::from_utf8_lossy(&check.stderr)
        );
        println!("{label}: {}", String::from_utf8_lossy(&check.stdout));
        assert_eq!(std::fs::read(work).unwrap(), saved);
        evaluated.push(snapshot);
        reject(export(work, &out), "output_exists");
        assert_eq!(std::fs::read(&glb).unwrap(), raw_glb);
    }
    let change = |a: &nvwa_runtime::StaticBodySnapshot, b: &nvwa_runtime::StaticBodySnapshot| {
        assert_eq!(a.indices, b.indices);
        assert_eq!(a.source_ids, b.source_ids);
        assert_eq!(a.texcoords, b.texcoords);
        a.positions
            .iter()
            .zip(&b.positions)
            .map(|(a, b)| {
                a.iter()
                    .zip(b)
                    .map(|(x, y)| (x - y).abs())
                    .fold(0.0_f32, f32::max)
            })
            .fold(0.0_f32, f32::max)
    };
    let waist_delta = change(&evaluated[0], &evaluated[1]);
    let pose_delta = change(&evaluated[1], &evaluated[2]);
    assert!(
        waist_delta > 0.01 && pose_delta > 0.05,
        "waist {waist_delta}, pose {pose_delta}"
    );
    assert_ne!(evaluated[1].stage_transform, evaluated[2].stage_transform);
    println!("model max component deltas metres: waist={waist_delta}, pose={pose_delta}");
    let repeat_dir = t.0.join("repeat-glb");
    success(export(&repeat, &repeat_dir));
    assert_eq!(
        std::fs::read(repeat_dir.join("body.glb")).unwrap(),
        std::fs::read(t.0.join("waist-glb/body.glb")).unwrap()
    );
    let unsupported = t.work("unsupported", &neutral());
    let rejected = t.0.join("rejected-glb");
    reject(export(&unsupported, &rejected), "unsupported_render");
    assert!(!rejected.exists());
    let mut invalid = serde_json::from_slice::<Value>(&original).unwrap();
    invalid["profile"]["id"] = "not-admitted".into();
    let invalid_path = t.0.join("invalid.json");
    std::fs::write(&invalid_path, serde_json::to_vec(&invalid).unwrap()).unwrap();
    let failure = export(&invalid_path, &rejected);
    assert!(!failure.status.success() && failure.stdout.is_empty() && !rejected.exists());
    assert_eq!(std::fs::read(&base).unwrap(), original);
}

#[cfg(feature = "motion-query")]
#[test]
fn authored_fixture_glb_normal_cli_scope_and_reopen() {
    use serde_json::json;
    use sha2::{Digest, Sha256};
    use std::fs;

    let t = Trial::new();
    let root = t.0.join("assets");
    fs::create_dir_all(root.join("fixtures")).unwrap();
    let profile = assets().join("character.profile.json");
    let asset = root.join("fixtures/nvwa-humanoid.glb");
    fs::copy(assets().join("fixtures/nvwa-humanoid.glb"), &asset).unwrap();
    let cli = |args: &[&Path]| {
        let _slot = render_slot();
        Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
            .args(args)
            .env_remove("DISPLAY")
            .env_remove("WAYLAND_DISPLAY")
            .output()
            .unwrap()
    };
    let checked = |args: &[&Path]| {
        let result = cli(args);
        assert!(result.status.success(), "{:?}", result);
        result.stdout
    };
    let export = |work: &Path, out: &Path| {
        cli(&[
            Path::new("export-fixture-glb"),
            work,
            Path::new("--assets"),
            &root,
            Path::new("--output"),
            out,
        ])
    };
    let capabilities = |work: &Path| {
        let bytes = checked(&[Path::new("describe-capabilities"), work]);
        serde_json::from_slice::<Value>(&bytes).unwrap()["static_fixture_glb"].clone()
    };
    let idle = t.0.join("idle.json");
    checked(&[Path::new("new"), &profile, &idle]);
    let idle_bytes = fs::read(&idle).unwrap();
    assert_eq!(capabilities(&idle)["current_work_supported"], false);
    let refused = t.0.join("refused");
    let error = export(&idle, &refused);
    assert!(String::from_utf8_lossy(&error.stderr).contains("set_timeline"));
    reject(error, "unsupported_fixture_work");
    assert!(!refused.exists());
    assert_eq!(fs::read(&idle).unwrap(), idle_bytes);

    let command = t.0.join("command.json");
    let edit = |input: &Path, output: &Path, revision, action: Value| {
        fs::write(&command, serde_json::to_vec(&json!({
            "command_id":format!("fixture-{revision}"),"expected_revision":revision,"command":action
        })).unwrap()).unwrap();
        checked(&[Path::new("apply"), input, &command, output]);
    };
    let baseline = t.0.join("baseline.json");
    edit(
        &idle,
        &baseline,
        0,
        json!({"type":"set_timeline","clips":[]}),
    );
    let values = json!({"jaw_width":0.25,"nose_width":0.5,"smile":0.75,"shoulder_width":0.375});
    let edited = t.0.join("edited.json");
    edit(
        &baseline,
        &edited,
        1,
        json!({
            "type":"set_parameters","character_id":"character-1","values":values
        }),
    );
    let reopened = t.0.join("reopened.json");
    checked(&[Path::new("save"), &edited, &reopened]);
    assert_eq!(fs::read(&edited).unwrap(), fs::read(&reopened).unwrap());
    let mut outputs = Vec::new();
    for (label, work) in [
        ("baseline", &baseline),
        ("edited", &edited),
        ("reopened", &reopened),
    ] {
        let saved = fs::read(work).unwrap();
        checked(&[Path::new("validate"), work, &root]);
        assert_eq!(capabilities(work)["current_work_supported"], true);
        let out = t.0.join(label);
        let receipt = success(export(work, &out));
        let bytes = fs::read(out.join("character.glb")).unwrap();
        assert_eq!(fs::read_dir(&out).unwrap().count(), 1);
        assert_eq!(
            receipt["work_sha256"],
            format!("{:x}", Sha256::digest(&saved))
        );
        assert_eq!(
            receipt["glb_sha256"],
            format!("{:x}", Sha256::digest(&bytes))
        );
        assert_eq!(
            receipt["asset_sha256"]["fixtures/nvwa-humanoid.glb"],
            "f13e0189ae9a1bed17d7cf3e367e495d81ffd31b9a050b76dc1cf2e5bdff6eb6"
        );
        assert_eq!(receipt["parts"], 9);
        assert_eq!(receipt["vertices"], 24736);
        assert_eq!(receipt["triangles"], 48020);
        assert_eq!(&bytes[..4], b"glTF");
        assert_eq!(
            u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize,
            bytes.len()
        );
        let json_length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
        let document: Value = serde_json::from_slice(&bytes[20..20 + json_length]).unwrap();
        assert_eq!(document["nodes"].as_array().unwrap().len(), 9);
        assert_eq!(document["meshes"].as_array().unwrap().len(), 9);
        assert_eq!(
            document["materials"],
            json!([{
                "name":"Neutral gray","doubleSided":true,"alphaMode":"OPAQUE",
                "pbrMetallicRoughness":{"baseColorFactor":[0.5,0.5,0.5,1.0],"metallicFactor":0.0,"roughnessFactor":1.0}
            }])
        );
        for mesh in document["meshes"].as_array().unwrap() {
            let primitive = &mesh["primitives"][0];
            assert_eq!(primitive["attributes"].as_object().unwrap().len(), 1);
            assert!(primitive["attributes"]["POSITION"].is_u64());
            assert_eq!(primitive["material"], 0);
            assert!(primitive.get("targets").is_none());
        }
        for excluded in ["skins", "animations", "textures", "images", "cameras"] {
            assert!(document.get(excluded).is_none());
        }
        assert_eq!(fs::read(work).unwrap(), saved);
        reject(export(work, &out), "output_exists");
        assert_eq!(fs::read(out.join("character.glb")).unwrap(), bytes);
        outputs.push(bytes);
    }
    assert_ne!(outputs[0], outputs[1]);
    assert_eq!(outputs[1], outputs[2]);

    let mut unsupported =
        SceneDocument::from_json(&fs::read_to_string(&baseline).unwrap()).unwrap();
    unsupported.character.scale = 1.25;
    let scaled = t.work("scaled", &unsupported);
    unsupported.character.scale = 1.0;
    unsupported.profile.license = "changed license".into();
    let different_profile = t.work("different-profile", &unsupported);
    let b1 = t.work(
        "b1",
        &SceneDocument::from_profile(CharacterProfile::b1()).unwrap(),
    );
    for work in [&scaled, &different_profile, &b1] {
        assert_eq!(capabilities(work)["current_work_supported"], false);
        reject(export(work, &refused), "unsupported_fixture_work");
        assert!(!refused.exists());
    }
    reject(
        cli(&[
            Path::new("export-fixture-glb"),
            &baseline,
            Path::new("--assets"),
            &root,
            Path::new("--output"),
            &refused,
            Path::new("--output"),
            &refused,
        ]),
        "usage",
    );
    assert!(!refused.exists());
    let mut relocated = SceneDocument::from_json(&fs::read_to_string(&baseline).unwrap()).unwrap();
    relocated.profile.asset_path = "authored.glb".into();
    let target = root.join(&relocated.profile.asset_path);
    fs::copy(&asset, &target).unwrap();
    let relocated = t.work("relocated", &relocated);
    let relocated_output = t.0.join("relocated");
    assert_eq!(capabilities(&relocated)["current_work_supported"], true);
    success(export(&relocated, &relocated_output));
    assert_eq!(
        fs::read(relocated_output.join("character.glb")).unwrap(),
        outputs[0]
    );
    fs::write(&asset, b"wrong asset").unwrap();
    reject(export(&baseline, &refused), "asset_hash_mismatch");
    assert!(!refused.exists());
    fs::remove_file(&asset).unwrap();
    reject(export(&baseline, &refused), "asset_missing");
    assert!(!refused.exists());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&target, &asset).unwrap();
        reject(export(&baseline, &refused), "unsafe_asset_path");
        assert!(!refused.exists());
    }
}

#[test]
fn body_reference_samples_v2_reference_motion_at_exact_seconds_and_rejects_invalid_inputs() {
    let t = Trial::new();
    let root = assets();
    let cli = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
            .args(args)
            .env_remove("DISPLAY")
            .env_remove("WAYLAND_DISPLAY")
            .output()
            .unwrap()
    };
    let render_at = |work: &Path, out: &Path, mode: &str, seconds: Option<&str>| {
        let _slot = render_slot();
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"));
        cmd.args([
            "render".as_ref(),
            work,
            "--assets".as_ref(),
            root.as_path(),
            "--output".as_ref(),
            out,
            "--width".as_ref(),
            "160".as_ref(),
            "--height".as_ref(),
            "200".as_ref(),
            "--mode".as_ref(),
            mode.as_ref(),
        ]);
        if let Some(s) = seconds {
            cmd.args(["--seconds", s]);
        }
        cmd.env_remove("DISPLAY")
            .env_remove("WAYLAND_DISPLAY")
            .output()
            .unwrap()
    };

    let init = t.0.join("01-init.json");
    let neutral_path = t.0.join("02-neutral.json");
    let motion_path = t.0.join("03-motion.json");
    let reopened_path = t.0.join("04-reopened.json");
    assert!(
        cli(&[
            "new-character",
            root.to_str().unwrap(),
            init.to_str().unwrap()
        ])
        .status
        .success()
    );

    let cmd_neutral = t.0.join("cmd-neutral.json");
    std::fs::write(
        &cmd_neutral,
        serde_json::json!({
            "command_id": "v2-neutral",
            "expected_revision": 0,
            "command": {
                "type": "set_diagnostic_pose",
                "character_id": "character-1",
                "pose_id": "neutral"
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            init.to_str().unwrap(),
            cmd_neutral.to_str().unwrap(),
            neutral_path.to_str().unwrap(),
        ])
        .status
        .success()
    );

    // 4-track bilateral seated motion starting at 0° (neutral) at t=0 and holding seated at t=1.5..=3.0.
    let cmd_motion = t.0.join("cmd-motion.json");
    std::fs::write(
        &cmd_motion,
        serde_json::json!({
            "command_id": "v2-seated-refmotion",
            "expected_revision": 1,
            "command": {
                "type": "set_reference_motion",
                "motion": {
                    "duration_seconds": 3.0,
                    "rotations": {
                        "thigh_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": -85.0}, {"seconds": 3.0, "degrees": -85.0}]},
                        "thigh_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": -85.0}, {"seconds": 3.0, "degrees": -85.0}]},
                        "calf_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": 85.0}, {"seconds": 3.0, "degrees": 85.0}]},
                        "calf_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": 85.0}, {"seconds": 3.0, "degrees": 85.0}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0.0, "offset_metres": [0.0, 0.0, 0.0]},
                        {"seconds": 3.0, "offset_metres": [0.0, 0.0, 0.0]}
                    ]
                }
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            neutral_path.to_str().unwrap(),
            cmd_motion.to_str().unwrap(),
            motion_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert!(
        cli(&[
            "save",
            motion_path.to_str().unwrap(),
            reopened_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    let motion_bytes = std::fs::read(&motion_path).unwrap();
    assert_eq!(motion_bytes, std::fs::read(&reopened_path).unwrap());

    let caps: Value = serde_json::from_slice(
        &cli(&["describe-capabilities", reopened_path.to_str().unwrap()]).stdout,
    )
    .unwrap();
    assert_eq!(caps["cpu_render"]["current_work_supported"], false);
    assert_eq!(
        caps["cpu_render"]["reference_motion_seconds"]["current_work_supported"],
        true
    );

    let ref_pose: Value = serde_json::from_slice(
        &cli(&["reference-pose", reopened_path.to_str().unwrap(), "1.5"]).stdout,
    )
    .unwrap();

    // Neutral no-time receipt stays unchanged (no opted-in pose_source field).
    let neutral_rec = success(render_at(
        &neutral_path,
        &t.0.join("neutral-static"),
        "body-reference",
        None,
    ));
    assert!(neutral_rec.get("pose_source").is_none());
    assert_eq!(neutral_rec["diagnostic_pose"], "neutral");

    // Sampled t=0.0 matches static neutral geometry and PNG; t=1.5 reproduces across reopen and differs from neutral.
    let at_zero = success(render_at(
        &reopened_path,
        &t.0.join("sampled-0"),
        "body-reference",
        Some("0"),
    ));
    assert_eq!(at_zero["geometry_sha256"], neutral_rec["geometry_sha256"]);
    assert_eq!(at_zero["png_sha256"], neutral_rec["png_sha256"]);

    let before_reopen = success(render_at(
        &motion_path,
        &t.0.join("sampled-15-before"),
        "body-reference",
        Some("1.5"),
    ));
    let after_reopen = success(render_at(
        &reopened_path,
        &t.0.join("sampled-15-after"),
        "body-reference",
        Some("1.5"),
    ));
    assert_eq!(before_reopen["work_sha256"], after_reopen["work_sha256"]);
    assert_eq!(
        before_reopen["geometry_sha256"],
        after_reopen["geometry_sha256"]
    );
    assert_eq!(
        before_reopen["pixels_sha256"],
        after_reopen["pixels_sha256"]
    );
    assert_eq!(before_reopen["png_sha256"], after_reopen["png_sha256"]);
    assert_ne!(
        after_reopen["geometry_sha256"],
        neutral_rec["geometry_sha256"]
    );
    assert_ne!(after_reopen["png_sha256"], neutral_rec["png_sha256"]);
    assert_eq!(after_reopen["pose_source"], "sampled_reference_motion");
    assert_eq!(after_reopen["clip_id"], "b1_reference_motion");
    assert_eq!(after_reopen["diagnostic_pose"], Value::Null);
    assert_eq!(after_reopen["requested_seconds"], 1.5);
    assert_eq!(after_reopen["effective_seconds"], 1.5);
    assert_eq!(after_reopen["seconds"], 1.5);
    assert_eq!(after_reopen["evaluated_reference_pose"], ref_pose["pose"]);
    assert_eq!(std::fs::read(&reopened_path).unwrap(), motion_bytes);

    // Refusals before output creation.
    let refused = t.0.join("refused");
    for (work, mode, seconds, code) in [
        (&reopened_path, "body-reference", None, "unsupported_render"),
        (
            &reopened_path,
            "silhouette",
            Some("1.5"),
            "unsupported_render",
        ),
        (
            &neutral_path,
            "body-reference",
            Some("0"),
            "unsupported_render",
        ),
        (&init, "body-reference", Some("0"), "unsupported_render"),
        (
            &reopened_path,
            "body-reference",
            Some("3.0001"),
            "out_of_range",
        ),
        (
            &reopened_path,
            "body-reference",
            Some("-0.1"),
            "out_of_range",
        ),
        (
            &reopened_path,
            "body-reference",
            Some("NaN"),
            "out_of_range",
        ),
    ] {
        reject(render_at(work, &refused, mode, seconds), code);
        assert!(!refused.exists(), "refused output must not exist");
    }
    let waist = t.work(
        "waist",
        &SceneDocument::from_profile(CharacterProfile::b1_character_waist()).unwrap(),
    );
    reject(
        render_at(&waist, &refused, "body-reference", Some("0")),
        "unsupported_render",
    );
    assert!(!refused.exists());

    // Fractional saved duration (3.1s) and fractional angle/pelvis offset (0.3s):
    // saved endpoint 3.1 must round-trip after save/reopen, decimal overshoots
    // (3.10000001, 3.20000001, 3.00000001) must reject before output, and
    // receipt `seconds`/`effective_seconds`/`evaluated_reference_pose` must match
    // `reference-pose` numerically on fractional values.
    let motion_31_path = t.0.join("05-motion-31.json");
    let reopened_31_path = t.0.join("06-reopened-31.json");
    let cmd_motion_31 = t.0.join("cmd-motion-31.json");
    std::fs::write(
        &cmd_motion_31,
        serde_json::json!({
            "command_id": "v2-seated-31",
            "expected_revision": 1,
            "command": {
                "type": "set_reference_motion",
                "motion": {
                    "duration_seconds": 3.1,
                    "rotations": {
                        "thigh_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 0.3, "degrees": -10.1}, {"seconds": 3.1, "degrees": -85.1}]},
                        "thigh_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 0.3, "degrees": -10.1}, {"seconds": 3.1, "degrees": -85.1}]},
                        "calf_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 0.3, "degrees": 10.1}, {"seconds": 3.1, "degrees": 85.1}]},
                        "calf_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 0.3, "degrees": 10.1}, {"seconds": 3.1, "degrees": 85.1}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0.0, "offset_metres": [0.0, 0.0, 0.0]},
                        {"seconds": 0.3, "offset_metres": [0.0, -0.1, 0.0]},
                        {"seconds": 3.1, "offset_metres": [0.0, -0.1, 0.0]}
                    ]
                }
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            neutral_path.to_str().unwrap(),
            cmd_motion_31.to_str().unwrap(),
            motion_31_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert!(
        cli(&[
            "save",
            motion_31_path.to_str().unwrap(),
            reopened_31_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert_eq!(
        std::fs::read(&motion_31_path).unwrap(),
        std::fs::read(&reopened_31_path).unwrap()
    );
    let caps_31: Value = serde_json::from_slice(
        &cli(&["describe-capabilities", reopened_31_path.to_str().unwrap()]).stdout,
    )
    .unwrap();
    let advertised_31 =
        caps_31["cpu_render"]["reference_motion_seconds"]["duration_seconds"].to_string();
    assert_eq!(advertised_31, "3.1");

    for (sample, label) in [
        ("0.3", "sampled-31-at-03"),
        (advertised_31.as_str(), "sampled-31-at-31"),
    ] {
        let query: Value = serde_json::from_slice(
            &cli(&["reference-pose", reopened_31_path.to_str().unwrap(), sample]).stdout,
        )
        .unwrap();
        let rec = success(render_at(
            &reopened_31_path,
            &t.0.join(label),
            "body-reference",
            Some(sample),
        ));
        assert_eq!(rec["requested_seconds"], sample.parse::<f64>().unwrap());
        assert_eq!(rec["seconds"], query["seconds"]);
        assert_eq!(rec["effective_seconds"], query["seconds"]);
        assert_eq!(rec["evaluated_reference_pose"], query["pose"]);
        assert_ne!(rec["geometry_sha256"], neutral_rec["geometry_sha256"]);
    }
    reject(
        render_at(
            &reopened_31_path,
            &refused,
            "body-reference",
            Some("3.10000001"),
        ),
        "out_of_range",
    );
    assert!(!refused.exists());
    reject(
        render_at(
            &reopened_path,
            &refused,
            "body-reference",
            Some("3.00000001"),
        ),
        "out_of_range",
    );
    assert!(!refused.exists());

    // Saved 3.2s widens above 3.2 in f64; advertise/reopen exact 3.2 and reject
    // both 3.20000001 and the old promoted 3.200000047683716 before output.
    let motion_32_path = t.0.join("07-motion-32.json");
    let reopened_32_path = t.0.join("08-reopened-32.json");
    let cmd_motion_32 = t.0.join("cmd-motion-32.json");
    std::fs::write(
        &cmd_motion_32,
        serde_json::json!({
            "command_id": "v2-seated-32",
            "expected_revision": 1,
            "command": {
                "type": "set_reference_motion",
                "motion": {
                    "duration_seconds": 3.2,
                    "rotations": {
                        "thigh_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.2, "degrees": -85.0}]},
                        "thigh_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.2, "degrees": -85.0}]},
                        "calf_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.2, "degrees": 85.0}]},
                        "calf_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.2, "degrees": 85.0}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0.0, "offset_metres": [0.0, 0.0, 0.0]},
                        {"seconds": 3.2, "offset_metres": [0.0, 0.0, 0.0]}
                    ]
                }
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            neutral_path.to_str().unwrap(),
            cmd_motion_32.to_str().unwrap(),
            motion_32_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert!(
        cli(&[
            "save",
            motion_32_path.to_str().unwrap(),
            reopened_32_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert_eq!(
        std::fs::read(&motion_32_path).unwrap(),
        std::fs::read(&reopened_32_path).unwrap()
    );
    let caps_32: Value = serde_json::from_slice(
        &cli(&["describe-capabilities", reopened_32_path.to_str().unwrap()]).stdout,
    )
    .unwrap();
    let advertised_32 =
        caps_32["cpu_render"]["reference_motion_seconds"]["duration_seconds"].to_string();
    assert_eq!(advertised_32, "3.2");
    let query_32: Value = serde_json::from_slice(
        &cli(&[
            "reference-pose",
            reopened_32_path.to_str().unwrap(),
            &advertised_32,
        ])
        .stdout,
    )
    .unwrap();
    let rec_32 = success(render_at(
        &reopened_32_path,
        &t.0.join("sampled-32-at-advertised"),
        "body-reference",
        Some(&advertised_32),
    ));
    assert_eq!(rec_32["requested_seconds"], 3.2);
    assert_eq!(rec_32["seconds"], query_32["seconds"]);
    assert_eq!(rec_32["effective_seconds"], query_32["seconds"]);
    assert_eq!(rec_32["evaluated_reference_pose"], query_32["pose"]);
    for over in ["3.20000001", "3.200000047683716"] {
        reject(
            render_at(&reopened_32_path, &refused, "body-reference", Some(over)),
            "out_of_range",
        );
        assert!(!refused.exists());
    }

    // Tie witness 3.00390625_f32: Work JSON stores 3.0039062 (not Display's 3.0039063).
    // Advertised endpoint must equal saved 3.0039062, render cleanly after reopen,
    // and reject 3.0039063 / 3.00390625 before output.
    let motion_tie_path = t.0.join("09-motion-tie.json");
    let reopened_tie_path = t.0.join("10-reopened-tie.json");
    let cmd_motion_tie = t.0.join("cmd-motion-tie.json");
    std::fs::write(
        &cmd_motion_tie,
        serde_json::json!({
            "command_id": "v2-seated-tie",
            "expected_revision": 1,
            "command": {
                "type": "set_reference_motion",
                "motion": {
                    "duration_seconds": 3.0039062,
                    "rotations": {
                        "thigh_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.0039062, "degrees": -85.0}]},
                        "thigh_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.0039062, "degrees": -85.0}]},
                        "calf_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.0039062, "degrees": 85.0}]},
                        "calf_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 3.0039062, "degrees": 85.0}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0.0, "offset_metres": [0.0, 0.0, 0.0]},
                        {"seconds": 3.0039062, "offset_metres": [0.0, 0.0, 0.0]}
                    ]
                }
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            neutral_path.to_str().unwrap(),
            cmd_motion_tie.to_str().unwrap(),
            motion_tie_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert!(
        cli(&[
            "save",
            motion_tie_path.to_str().unwrap(),
            reopened_tie_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    assert_eq!(
        std::fs::read(&motion_tie_path).unwrap(),
        std::fs::read(&reopened_tie_path).unwrap()
    );
    let insp_tie: Value =
        serde_json::from_slice(&cli(&["inspect", reopened_tie_path.to_str().unwrap()]).stdout)
            .unwrap();
    let caps_tie: Value = serde_json::from_slice(
        &cli(&["describe-capabilities", reopened_tie_path.to_str().unwrap()]).stdout,
    )
    .unwrap();
    let advertised_tie =
        caps_tie["cpu_render"]["reference_motion_seconds"]["duration_seconds"].to_string();
    assert_eq!(advertised_tie, "3.0039062");
    assert_eq!(
        insp_tie["reference_motion"]["duration_seconds"].to_string(),
        advertised_tie
    );
    let query_tie: Value = serde_json::from_slice(
        &cli(&[
            "reference-pose",
            reopened_tie_path.to_str().unwrap(),
            &advertised_tie,
        ])
        .stdout,
    )
    .unwrap();
    let rec_tie = success(render_at(
        &reopened_tie_path,
        &t.0.join("sampled-tie-at-advertised"),
        "body-reference",
        Some(&advertised_tie),
    ));
    assert_eq!(rec_tie["requested_seconds"], 3.0039062);
    assert_eq!(rec_tie["seconds"], query_tie["seconds"]);
    assert_eq!(rec_tie["effective_seconds"], query_tie["seconds"]);
    assert_eq!(rec_tie["evaluated_reference_pose"], query_tie["pose"]);
    for over in ["3.0039063", "3.00390625"] {
        reject(
            render_at(&reopened_tie_path, &refused, "body-reference", Some(over)),
            "out_of_range",
        );
        assert!(!refused.exists());
    }
}

fn png_foreground_bounds(png_path: &Path) -> (u32, u32, u32, u32, u32, u32) {
    let bytes = std::fs::read(png_path).unwrap();
    let decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    let mut reader = decoder.read_info().unwrap();
    let mut buf = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut buf).unwrap();
    assert_eq!(info.color_type, png::ColorType::Rgb);
    assert_eq!(info.bit_depth, png::BitDepth::Eight);
    let width = info.width;
    let height = info.height;
    let row_bytes = info.line_size;
    let (mut min_x, mut max_x) = (width, 0u32);
    let (mut min_y, mut max_y) = (height, 0u32);
    for y in 0..height {
        let row = &buf[(y as usize) * row_bytes..(y as usize) * row_bytes + (width as usize) * 3];
        for x in 0..width {
            let px = &row[(x as usize) * 3..(x as usize) * 3 + 3];
            if px != [255, 255, 255] {
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);
            }
        }
    }
    assert!(
        min_x <= max_x && min_y <= max_y,
        "PNG has no foreground pixels"
    );
    (width, height, min_x, max_x, min_y, max_y)
}

fn assert_fitted_framing(receipt: &Value, png_path: &Path, expect_width_limited: bool) {
    let framing = &receipt["framing"];
    assert_eq!(framing["mode"], "fit_body");
    assert_eq!(framing["width_limited"], expect_width_limited);
    let achieved_h = framing["achieved_height_fraction"].as_f64().unwrap();
    let achieved_w = framing["achieved_width_fraction"].as_f64().unwrap();
    let cx = framing["horizontal_center_ndc"].as_f64().unwrap();
    let cy = framing["vertical_center_ndc"].as_f64().unwrap();
    let top = framing["margins"]["top"].as_f64().unwrap();
    let bottom = framing["margins"]["bottom"].as_f64().unwrap();
    let left = framing["margins"]["left"].as_f64().unwrap();
    let right = framing["margins"]["right"].as_f64().unwrap();
    assert!(cx.abs() < 1e-3, "horizontal_center_ndc={cx}");
    assert!(cy.abs() < 1e-3, "vertical_center_ndc={cy}");
    assert!(
        top >= 0.074 && bottom >= 0.074 && left >= 0.074 && right >= 0.074,
        "margins top={top} bottom={bottom} left={left} right={right}"
    );
    if expect_width_limited {
        assert!(
            (achieved_w - 0.85).abs() < 1e-3,
            "width_limited achieved_w={achieved_w}"
        );
        assert!(
            achieved_h > 0.15 && achieved_h < 0.84,
            "width_limited achieved_h={achieved_h}"
        );
    } else {
        assert!(
            (achieved_h - 0.85).abs() < 1e-3,
            "height_limited achieved_h={achieved_h}"
        );
        assert!(achieved_w <= 0.851, "achieved_w={achieved_w}");
    }
    let (w, h, min_x, max_x, min_y, max_y) = png_foreground_bounds(png_path);
    assert!(
        min_x >= 4 && max_x + 4 < w && min_y >= 4 && max_y + 4 < h,
        "cropped or insufficient margin: {w}x{h} bbox=({min_x}..={max_x}, {min_y}..={max_y})"
    );
    let px_h = f64::from(max_y - min_y + 1) / f64::from(h);
    let px_w = f64::from(max_x - min_x + 1) / f64::from(w);
    let px_cx = (f64::from(min_x + max_x) + 1.0) * 0.5 / f64::from(w);
    assert!(
        (px_h - achieved_h).abs() < 0.03,
        "px_h={px_h} achieved_h={achieved_h}"
    );
    assert!(
        (px_w - achieved_w).abs() < 0.04,
        "px_w={px_w} achieved_w={achieved_w}"
    );
    assert!(
        (px_cx - 0.5).abs() < 0.03,
        "px_cx={px_cx} bbox=({min_x}..={max_x}) width={w}"
    );
}

#[test]
fn body_reference_framing_covers_standing_seated_shapes_narrow_spans_and_explicit_parity() {
    let t = Trial::new();
    let root = assets();
    let cli = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_nvwa-cli"))
            .args(args)
            .env_remove("DISPLAY")
            .env_remove("WAYLAND_DISPLAY")
            .output()
            .unwrap()
    };
    let run_render =
        |subcmd: &str, work: &Path, out: &Path, width: &str, height: &str, extra: &[&str]| {
            let _slot = render_slot();
            let mut cmd = Command::new(env!("CARGO_BIN_EXE_nvwa-cli"));
            cmd.args([
                subcmd.as_ref(),
                work,
                "--assets".as_ref(),
                root.as_path(),
                "--output".as_ref(),
                out,
                "--width".as_ref(),
                width.as_ref(),
                "--height".as_ref(),
                height.as_ref(),
            ]);
            cmd.args(extra);
            cmd.env_remove("DISPLAY")
                .env_remove("WAYLAND_DISPLAY")
                .output()
                .unwrap()
        };

    // 1. Standing neutral V2 Work with untouched StageCamera::full_body() default.
    let init = t.0.join("01-init.json");
    let standing_path = t.0.join("02-standing.json");
    let seated_path = t.0.join("03-seated.json");
    assert!(
        cli(&[
            "new-character",
            root.to_str().unwrap(),
            init.to_str().unwrap(),
        ])
        .status
        .success()
    );
    let cmd_neutral = t.0.join("cmd-neutral.json");
    std::fs::write(
        &cmd_neutral,
        serde_json::json!({
            "command_id": "fit-standing",
            "expected_revision": 0,
            "command": {
                "type": "set_diagnostic_pose",
                "character_id": "character-1",
                "pose_id": "neutral"
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            init.to_str().unwrap(),
            cmd_neutral.to_str().unwrap(),
            standing_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    let standing_bytes = std::fs::read(&standing_path).unwrap();

    // Discovery advertises the distinguishable implicit route and provenance rule.
    let caps: Value = serde_json::from_slice(
        &cli(&["describe-capabilities", standing_path.to_str().unwrap()]).stdout,
    )
    .unwrap();
    assert_eq!(
        caps["cpu_render"]["body_reference_framing"]["default_route"],
        "render-body-reference"
    );
    assert_eq!(
        caps["cpu_render"]["body_reference_framing"]["default_route_framing"],
        "fit-body"
    );
    assert_eq!(
        caps["cpu_render"]["body_reference_framing"]["render_default_framing"],
        "saved"
    );

    // Explicit-camera parity on an untouched default-camera Work proves
    // provenance-only selection (never StageCamera::full_body() value equality).
    let standing_saved_legacy = success(run_render(
        "render",
        &standing_path,
        &t.0.join("standing-saved-legacy"),
        "320",
        "180",
        &["--mode", "body-reference"],
    ));
    let standing_saved_flag = success(run_render(
        "render",
        &standing_path,
        &t.0.join("standing-saved-flag"),
        "320",
        "180",
        &["--mode", "body-reference", "--framing", "saved"],
    ));
    let standing_saved_route = success(run_render(
        "render-body-reference",
        &standing_path,
        &t.0.join("standing-saved-route"),
        "320",
        "180",
        &["--framing", "saved"],
    ));
    for parity in [&standing_saved_flag, &standing_saved_route] {
        assert!(parity.get("framing").is_none());
        assert_eq!(parity["png_sha256"], standing_saved_legacy["png_sha256"]);
        assert_eq!(
            parity["pixels_sha256"],
            standing_saved_legacy["pixels_sha256"]
        );
        assert_eq!(
            parity["geometry_sha256"],
            standing_saved_legacy["geometry_sha256"]
        );
        assert_eq!(parity["view_matrix"], standing_saved_legacy["view_matrix"]);
        assert_eq!(
            parity["projection_matrix"],
            standing_saved_legacy["projection_matrix"]
        );
        assert_eq!(
            parity["effective_camera"],
            standing_saved_legacy["effective_camera"]
        );
    }

    // Distinguishable implicit route defaults to generic fit-body framing (~85% height).
    let standing_fit_dir = t.0.join("standing-fit");
    let standing_fit = success(run_render(
        "render-body-reference",
        &standing_path,
        &standing_fit_dir,
        "320",
        "180",
        &[],
    ));
    assert_eq!(
        standing_fit["framing"]["provenance"],
        "implicit_route_default"
    );
    assert_eq!(
        standing_fit["geometry_sha256"],
        standing_saved_legacy["geometry_sha256"]
    );
    assert_ne!(
        standing_fit["png_sha256"],
        standing_saved_legacy["png_sha256"]
    );
    assert_eq!(standing_fit["camera"], standing_saved_legacy["camera"]);
    assert_eq!(std::fs::read(&standing_path).unwrap(), standing_bytes);
    assert_eq!(
        std::fs::read(standing_fit_dir.join("work.nvwa.json")).unwrap(),
        standing_bytes
    );
    assert_fitted_framing(&standing_fit, &standing_fit_dir.join("actual.png"), false);

    // Explicit --framing fit-body on `render --mode body-reference` matches PNG identically.
    let standing_fit_flag = success(run_render(
        "render",
        &standing_path,
        &t.0.join("standing-fit-flag"),
        "320",
        "180",
        &["--mode", "body-reference", "--framing", "fit-body"],
    ));
    assert_eq!(
        standing_fit_flag["framing"]["provenance"],
        "explicit_cli_flag"
    );
    assert_eq!(standing_fit_flag["png_sha256"], standing_fit["png_sha256"]);
    assert_eq!(
        standing_fit_flag["geometry_sha256"],
        standing_fit["geometry_sha256"]
    );

    // 2. Exact saved V2 1.5s seated reference motion.
    let cmd_seated = t.0.join("cmd-seated.json");
    std::fs::write(
        &cmd_seated,
        serde_json::json!({
            "command_id": "fit-v2-seated",
            "expected_revision": 1,
            "command": {
                "type": "set_reference_motion",
                "motion": {
                    "duration_seconds": 3.0,
                    "rotations": {
                        "thigh_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": -85.0}, {"seconds": 3.0, "degrees": -85.0}]},
                        "thigh_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": -85.0}, {"seconds": 3.0, "degrees": -85.0}]},
                        "calf_l": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": 85.0}, {"seconds": 3.0, "degrees": 85.0}]},
                        "calf_r": {"axis": [1.0, 0.0, 0.0], "keys": [{"seconds": 0.0, "degrees": 0.0}, {"seconds": 1.5, "degrees": 85.0}, {"seconds": 3.0, "degrees": 85.0}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0.0, "offset_metres": [0.0, 0.0, 0.0]},
                        {"seconds": 3.0, "offset_metres": [0.0, 0.0, 0.0]}
                    ]
                }
            }
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        cli(&[
            "apply",
            standing_path.to_str().unwrap(),
            cmd_seated.to_str().unwrap(),
            seated_path.to_str().unwrap(),
        ])
        .status
        .success()
    );
    let seated_saved = success(run_render(
        "render",
        &seated_path,
        &t.0.join("seated-saved"),
        "320",
        "180",
        &["--mode", "body-reference", "--seconds", "1.5"],
    ));
    assert!(seated_saved.get("framing").is_none());
    let seated_fit_dir = t.0.join("seated-fit");
    let seated_fit = success(run_render(
        "render-body-reference",
        &seated_path,
        &seated_fit_dir,
        "320",
        "180",
        &["--seconds", "1.5"],
    ));
    assert_eq!(seated_fit["pose_source"], "sampled_reference_motion");
    assert_eq!(seated_fit["seconds"], 1.5);
    assert_eq!(
        seated_fit["geometry_sha256"],
        seated_saved["geometry_sha256"]
    );
    assert_eq!(
        seated_fit["evaluated_reference_pose"],
        seated_saved["evaluated_reference_pose"]
    );
    assert_ne!(seated_fit["png_sha256"], seated_saved["png_sha256"]);
    assert_fitted_framing(&seated_fit, &seated_fit_dir.join("actual.png"), false);

    // 3. Different body shapes (V8 compact vs tall/wide) with custom side/front views.
    let mut compact_doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    compact_doc.stage.camera.azimuth_degrees = 0.0;
    compact_doc.stage.camera.elevation_degrees = 0.0;
    for (k, v) in [
        ("torso_length", -1.0),
        ("thigh_length", -1.0),
        ("lower_leg_length", -1.0),
        ("hip_width", -0.5),
    ] {
        compact_doc.character.parameters.insert(k.into(), v);
    }
    let compact_work = t.work("shape-compact", &compact_doc);
    let compact_dir = t.0.join("shape-compact-fit");
    let compact_rec = success(run_render(
        "render-body-reference",
        &compact_work,
        &compact_dir,
        "320",
        "180",
        &[],
    ));
    assert_fitted_framing(&compact_rec, &compact_dir.join("actual.png"), false);

    let mut tall_doc =
        SceneDocument::from_profile(CharacterProfile::b1_character_hip_contour()).unwrap();
    tall_doc.stage.camera.azimuth_degrees = 0.0;
    tall_doc.stage.camera.elevation_degrees = 0.0;
    for (k, v) in [
        ("torso_length", 1.0),
        ("thigh_length", 1.0),
        ("lower_leg_length", 1.0),
        ("shoulder_span", 1.0),
        ("hip_width", 1.0),
    ] {
        tall_doc.character.parameters.insert(k.into(), v);
    }
    let tall_work = t.work("shape-tall", &tall_doc);
    let tall_dir = t.0.join("shape-tall-fit");
    let tall_rec = success(run_render(
        "render-body-reference",
        &tall_work,
        &tall_dir,
        "320",
        "180",
        &[],
    ));
    assert_fitted_framing(&tall_rec, &tall_dir.join("actual.png"), false);
    assert_ne!(compact_rec["geometry_sha256"], tall_rec["geometry_sha256"]);
    assert!(
        tall_rec["effective_camera"]["distance"].as_f64().unwrap()
            > compact_rec["effective_camera"]["distance"]
                .as_f64()
                .unwrap()
    );

    // Explicit saved-camera parity also holds on custom non-default cameras.
    let mut custom_doc = neutral();
    custom_doc.stage.camera.azimuth_degrees = 90.0;
    custom_doc.stage.camera.distance = 4.2;
    let custom_work = t.work("custom-side", &custom_doc);
    let custom_legacy = success(run_render(
        "render",
        &custom_work,
        &t.0.join("custom-legacy"),
        "200",
        "200",
        &["--mode", "body-reference"],
    ));
    let custom_saved = success(run_render(
        "render-body-reference",
        &custom_work,
        &t.0.join("custom-saved"),
        "200",
        "200",
        &["--framing", "saved"],
    ));
    assert_eq!(custom_saved["png_sha256"], custom_legacy["png_sha256"]);
    assert!(custom_saved.get("framing").is_none());

    // 4. Narrow-aspect wide limb spans: width-limited reduces height first and stays uncropped.
    let mut wide_pose_doc = neutral();
    wide_pose_doc.character.diagnostic_pose = Some("shoulder".into());
    let wide_pose_work = t.work("wide-limb-span", &wide_pose_doc);
    let narrow_dir = t.0.join("narrow-wide-limbs");
    let narrow_rec = success(run_render(
        "render-body-reference",
        &wide_pose_work,
        &narrow_dir,
        "96",
        "320",
        &[],
    ));
    assert_fitted_framing(&narrow_rec, &narrow_dir.join("actual.png"), true);

    // 5. Refusals on unrelated render modes and bad flags happen before output creation.
    let refused = t.0.join("framing-refused");
    reject(
        run_render(
            "render",
            &standing_path,
            &refused,
            "160",
            "160",
            &["--mode", "silhouette", "--framing", "fit-body"],
        ),
        "unsupported_render",
    );
    assert!(!refused.exists());
    reject(
        run_render(
            "render-body-reference",
            &standing_path,
            &refused,
            "160",
            "160",
            &["--mode", "silhouette"],
        ),
        "usage",
    );
    assert!(!refused.exists());
}
