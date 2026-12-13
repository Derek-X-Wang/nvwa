//! File boundary for the opt-in CPU exporter. Rendering consumes the exact
//! bounded bytes read here, not a second filesystem read after validation.
use super::*;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Write};

pub(super) const USAGE: &str = "  render <work.json> --assets <root> --output <new-directory> [--width 1280 --height 720] [--mode silhouette|body-reference] [--subdivision original|level1]\nCPU export: B1 motion or static waist/leg/upper-body/hip-contour/arm-proportions/chest-placement/hand-size/shoulder-form/forearm-form/upper-arm-muscle/experimental-belly-shape profile, saved static diagnostic pose, appearance none. Default silhouette retains body + garment. Body-reference restores clothing-hidden body triangles and renders only the fitted, posed body with fixed neutral shading; it is a PNG, not a 3D/animation export. Level 1 opt-in refines only the rendered body surface; Work and 3D export geometry are unchanged.";
fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn error(code: &str, e: impl std::fmt::Display) -> CoreError {
    CoreError::new(code, e.to_string())
}

pub(super) fn capabilities(doc: &SceneDocument) -> serde_json::Value {
    serde_json::json!({"schema_version":1,"compiled":true,"mode":"silhouette","modes":["silhouette","body-reference"],"subdivision":"original","subdivisions":["original","level1"],"current_work_supported":nvwa_runtime::validate_export_work(doc).is_ok(),"profile":"nvwa-mpfb-b1-motion-v2","profiles":["nvwa-mpfb-b1-motion-v2","nvwa-mpfb-b1-waist-v1","nvwa-mpfb-b1-legs-v1","nvwa-mpfb-b1-upper-body-v1","nvwa-mpfb-b1-hip-contour-v1","nvwa-mpfb-b1-arm-proportions-v1","nvwa-mpfb-b1-chest-placement-v1","nvwa-mpfb-b1-hand-size-v1","nvwa-mpfb-b1-shoulder-form-v1","nvwa-mpfb-b1-forearm-form-v1","nvwa-mpfb-b1-upper-arm-muscle-v1",nvwa_core::B1_BELLY_SHAPE_PROFILE_ID],"timeline":"empty_only","pose":"saved_diagnostic_pose","appearance":"none_only","camera":"saved_perspective","parts":["body","garment"],"dimensions_each":[64,2048],"output":"new_directory_work_png_receipt","not_rendered":["floor","lighting","materials","textures","hair","eyes","motion"],"usage":USAGE})
}

fn assets(doc: &SceneDocument, root: &Path) -> Result<BTreeMap<String, Vec<u8>>, CoreError> {
    // Use the exact same bounded reader and canonical core validators as validate.
    let version = doc
        .profile
        .backend
        .b1_asset_version()
        .ok_or_else(|| error("unsupported_render", "B1 required"))?;
    let manifest_path = Path::new(&doc.profile.asset_path);
    let manifest_bytes = read_asset(root, manifest_path, B1_MAX_MANIFEST_BYTES)?;
    doc.profile.validate_asset_bytes(&manifest_bytes)?;
    let manifest = B1AssetManifest::from_bytes_for(version, &manifest_bytes)?;
    let parent = manifest_path
        .parent()
        .ok_or_else(|| error("unsafe_asset_path", "Manifest parent absent"))?;
    let mut bytes = BTreeMap::new();
    let mut total = 0usize;
    for entry in &manifest.files {
        let path = parent.join(&entry.path);
        let payload = read_asset(root, &path, B1_MAX_ASSET_BYTES)?;
        total = total
            .checked_add(payload.len())
            .ok_or_else(|| error("invalid_asset", "Size overflow"))?;
        if total > B1_MAX_TOTAL_ASSET_BYTES {
            return Err(error("invalid_asset", "B1 assets exceed 8 MiB"));
        }
        manifest.validate_file_bytes(&entry.path, &payload)?;
        // Runtime authenticates this same immutable snapshot before fitting.
        bytes.insert(
            path.to_str()
                .ok_or_else(|| error("unsafe_asset_path", "Non-UTF8 asset path"))?
                .to_owned(),
            payload,
        );
    }
    bytes.insert(doc.profile.asset_path.clone(), manifest_bytes);
    Ok(bytes)
}

struct Options {
    work: PathBuf,
    assets: PathBuf,
    output: PathBuf,
    width: u32,
    height: u32,
    body_reference: bool,
    level1: bool,
}
fn options(args: &[String]) -> Result<Options, CoreError> {
    let usage = || error("usage", USAGE);
    let work = args.get(1).ok_or_else(usage)?.into();
    let mut opts = BTreeMap::new();
    for pair in args[2..].chunks(2) {
        if pair.len() != 2
            || ![
                "--assets",
                "--output",
                "--width",
                "--height",
                "--mode",
                "--subdivision",
            ]
            .contains(&pair[0].as_str())
            || opts.insert(pair[0].as_str(), pair[1].as_str()).is_some()
        {
            return Err(usage());
        }
    }
    if opts
        .get("--mode")
        .is_some_and(|m| !matches!(*m, "silhouette" | "body-reference"))
    {
        return Err(error(
            "unsupported_render",
            "Only silhouette and body-reference modes are supported",
        ));
    }
    if opts
        .get("--subdivision")
        .is_some_and(|v| !matches!(*v, "original" | "level1"))
    {
        return Err(error(
            "unsupported_render",
            "Only original and level1 subdivision are supported",
        ));
    }
    let dimensions = |key, default| -> Result<u32, CoreError> {
        let n = opts
            .get(key)
            .map_or(Ok(default), |s| s.parse::<u32>().map_err(|_| usage()))?;
        if !(64..=2048).contains(&n) {
            return Err(error(
                "out_of_range",
                "Width and height must each be 64..=2048",
            ));
        }
        Ok(n)
    };
    Ok(Options {
        work,
        assets: (*opts.get("--assets").ok_or_else(usage)?).into(),
        output: (*opts.get("--output").ok_or_else(usage)?).into(),
        width: dimensions("--width", 1280)?,
        height: dimensions("--height", 720)?,
        body_reference: opts.get("--mode") == Some(&"body-reference"),
        level1: opts.get("--subdivision") == Some(&"level1"),
    })
}
fn write_new(path: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| error("file_create", e))?;
    file.write_all(bytes)
        .and_then(|()| file.sync_all())
        .map_err(|e| error("file_write", e))
}
/// The receipt marks a completed export, so its final name only ever holds all
/// of `bytes`: they are written and synced under a temporary name first.
fn write_receipt(path: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let temp = path.with_file_name(format!(".receipt-{}.tmp", std::process::id()));
    let result = write_new(&temp, bytes).and_then(|()| publish_new(&temp, path));
    // A published receipt is complete even if this removal fails.
    let _ = std::fs::remove_file(&temp);
    result
}
/// Give the complete `temp` file the name `path` without replacing anything.
fn publish_new(temp: &Path, path: &Path) -> Result<(), CoreError> {
    match std::fs::hard_link(temp, path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(error("file_create", e)),
        // Some filesystems, such as exFAT, have no hard links. A rename also
        // publishes the whole file; check first, since it would replace one.
        Err(_) => rename_new(temp, path),
    }
}
fn rename_new(temp: &Path, path: &Path) -> Result<(), CoreError> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Err(error("file_create", "Receipt already exists")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            std::fs::rename(temp, path).map_err(|e| error("file_write", e))
        }
        Err(e) => Err(error("file_metadata", e)),
    }
}
pub(super) fn run(args: &[String]) -> Result<(), CoreError> {
    let opts = options(args)?;
    match std::fs::symlink_metadata(&opts.output) {
        Ok(_) => return Err(error("output_exists", "CPU output must be a new directory")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(error("file_metadata", e)),
    }
    let raw = read(&opts.work)?;
    let doc = SceneDocument::from_json(&raw)?;
    let requested: serde_json::Value = serde_json::from_str(&raw).map_err(|e| error("parse", e))?;
    nvwa_runtime::validate_export_work(&doc).map_err(|e| error("unsupported_render", e))?;
    let bytes = assets(&doc, &opts.assets)?;
    let asset_hashes: BTreeMap<_, _> = bytes
        .iter()
        .map(|(path, bytes)| (path.clone(), sha(bytes)))
        .collect();
    let started = std::time::Instant::now();
    let image = if opts.body_reference && opts.level1 {
        nvwa_runtime::render_body_reference_level1(&doc, bytes, opts.width, opts.height)
    } else if opts.body_reference {
        nvwa_runtime::render_body_reference(&doc, bytes, opts.width, opts.height)
    } else if opts.level1 {
        nvwa_runtime::render_silhouette_level1(&doc, bytes, opts.width, opts.height)
    } else {
        nvwa_runtime::render_silhouette(&doc, bytes, opts.width, opts.height)
    }
    .map_err(|e| error("render_failed", e))?;
    let render_seconds = started.elapsed().as_secs_f64();
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, opts.width, opts.height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| error("png_encode", e))?;
        writer
            .write_image_data(&image.pixels)
            .map_err(|e| error("png_encode", e))?;
        writer.finish().map_err(|e| error("png_encode", e))?;
    }
    let executable = std::env::current_exe().map_err(|e| error("executable_identity", e))?;
    let executable_sha =
        sha(&std::fs::read(executable).map_err(|e| error("executable_identity", e))?);
    let mut receipt = serde_json::json!({
        "schema_version":1,"status":"rendered","renderer":"nvwa-cpu-silhouette-v1","mode":"silhouette",
        "work_sha256":sha(raw.as_bytes()),"document_revision":doc.revision,"profile":doc.profile.id,"backend":doc.profile.backend,
        "asset_sha256":asset_hashes,"executable_sha256":executable_sha,"package_version":env!("CARGO_PKG_VERSION"),
        "parameters":doc.character.parameters,"diagnostic_pose":doc.character.diagnostic_pose,"seconds":0,"playing":false,
        "camera":requested["stage"]["camera"],"effective_camera":doc.stage.camera,"projection":"perspective_reverse_z","view_matrix":image.view,"projection_matrix":image.projection,"near":image.near,"far":image.far,
        "width":opts.width,"height":opts.height,"covered_pixels":image.covered_pixels,"parts":image.parts,
        "geometry_sha256":sha(&image.geometry_bytes),"png_sha256":sha(&png),"pixels_sha256":sha(&image.pixels),
        "render_seconds":render_seconds,"timing_scope":"runtime preparation and CPU rasterization; excludes filesystem snapshot, PNG encoding and executable hashing",
        "foreground_rgb":[65,72,80],"background_rgb":[255,255,255],"antialiasing":"none_pixel_centers",
        "not_rendered":["floor","lighting","materials","textures","hair","eyes","motion"],
        "scope":"Actual production body and garment CPU geometry; silhouette only, not Web/PBR parity or clothing quality acceptance"
    });
    if image.body_reference {
        receipt["renderer"] = "nvwa-cpu-body-reference-v1".into();
        receipt["mode"] = "body_reference".into();
        receipt["foreground_rgb"] = serde_json::Value::Null;
        receipt["shading"] = "fixed_neutral_flat_not_scene_lighting".into();
        receipt["body_topology"] =
            "full_fitted_body_restored_clothing_hidden_triangles_same_skinned_frame".into();
        receipt["scope"] = "Static full-body image reference from actual fitted and posed B1 body; no garment, no 3D mesh export, no continuous-animation or artistic-quality certification".into();
    }
    if opts.level1 {
        receipt["renderer"] = if opts.body_reference {
            "nvwa-cpu-body-reference-level1-v1"
        } else {
            "nvwa-cpu-silhouette-level1-v1"
        }
        .into();
        receipt["subdivision"] = "level1".into();
        receipt["subdivision_scope"] = "rendered_body_surface_only".into();
        receipt["scope"] = "Opt-in Level 1 body surface derived from the validated fitted and skinned B1 frame; static CPU PNG only, original Work and garment geometry unchanged".into();
        if opts.body_reference {
            receipt["body_topology"] =
                "level1_full_fitted_body_from_restored_clothing_hidden_source_quads".into();
        }
    }
    let receipt_bytes = serde_json::to_vec_pretty(&receipt).map_err(|e| error("serialize", e))?;
    // Everything is prepared before claiming a new directory. A persistence
    // failure can leave partial files but never a receipt; no retry overwrites
    // an existing directory. The receipt is the completion marker.
    std::fs::create_dir(&opts.output).map_err(|e| error("file_create", e))?;
    write_new(&opts.output.join("work.nvwa.json"), raw.as_bytes())?;
    write_new(&opts.output.join("actual.png"), &png)?;
    write_receipt(&opts.output.join("receipt.json"), &receipt_bytes)?;
    respond(serde_json::json!({"status":"rendered","output":opts.output,"receipt":receipt}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn receipt_publication_is_whole_and_never_replaces_a_file() {
        let dir = std::env::temp_dir().join(format!("nvwa-receipt-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let receipt = dir.join("receipt.json");
        let temp = dir.join("complete.tmp");
        let entries = || std::fs::read_dir(&dir).unwrap().count();

        write_receipt(&receipt, b"first").unwrap();
        assert_eq!(std::fs::read(&receipt).unwrap(), b"first");
        assert_eq!(entries(), 1);
        for _ in 0..2 {
            assert_eq!(
                write_receipt(&receipt, b"second").unwrap_err().code,
                "file_create"
            );
            assert_eq!(std::fs::read(&receipt).unwrap(), b"first");
            assert_eq!(entries(), 1);
        }

        // The path for filesystems without hard links keeps the same rules.
        write_new(&temp, b"second").unwrap();
        assert_eq!(rename_new(&temp, &receipt).unwrap_err().code, "file_create");
        assert_eq!(std::fs::read(&receipt).unwrap(), b"first");
        let renamed = dir.join("renamed.json");
        rename_new(&temp, &renamed).unwrap();
        assert_eq!(std::fs::read(&renamed).unwrap(), b"second");
        assert!(!temp.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn bounded_options_reject_duplicates_unknown_modes_and_bad_dimensions() {
        fn args(s: &str) -> Vec<String> {
            s.split_whitespace().map(str::to_owned).collect()
        }
        assert!(options(&args("render a --assets b --output c")).is_ok());
        assert!(
            !options(&args(
                "render a --assets b --output c --subdivision original"
            ))
            .unwrap()
            .level1
        );
        assert!(
            options(&args("render a --assets b --output c --subdivision level1"))
                .unwrap()
                .level1
        );
        assert!(
            options(&args(
                "render a --assets b --output c --mode body-reference"
            ))
            .unwrap()
            .body_reference
        );
        for s in [
            "render a --assets b --output c --width 0",
            "render a --assets b --output c --height 2049",
            "render a --assets b --output c --mode depth",
            "render a --assets b --output c --subdivision level2",
            "render a --assets b --output c --subdivision level1 --subdivision level1",
            "render a --assets b --output c --width 100 --width 100",
            "render a --assets b --output c --unknown x",
        ] {
            assert!(options(&args(s)).is_err());
        }
    }
}
