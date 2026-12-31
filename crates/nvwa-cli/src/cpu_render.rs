//! File boundary for the opt-in CPU exporter. Rendering consumes the exact
//! bounded bytes read here, not a second filesystem read after validation.
use super::*;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Write};

pub(super) const USAGE: &str = "  render <work.json> --assets <root> --output <new-directory> [--width 1280 --height 720] [--mode silhouette|body-reference] [--subdivision original|level1] [--seconds <t>] [--framing saved|fit-body]\nCPU export: B1 motion or static waist/leg/upper-body/hip-contour/arm-proportions/chest-placement/hand-size/shoulder-form/forearm-form/upper-arm-muscle/experimental-belly-shape profile, saved static diagnostic pose, appearance none. Default silhouette retains body + garment. Body-reference restores clothing-hidden body triangles and renders only the fitted, posed body with fixed neutral shading; it is a PNG, not a 3D/animation export. Level 1 opt-in refines only the rendered body surface; Work and 3D export geometry are unchanged. Opt-in --seconds <t> requires --mode body-reference and an already-valid built-in B1 V2 reference-motion Work with appearance none and finite in-range time (no clamping). Framing defaults to saved on render to preserve legacy Works; opt-in --framing fit-body requires --mode body-reference.";
pub(super) const BODY_REFERENCE_USAGE: &str = "  render-body-reference <work.json> --assets <root> --output <new-directory> [--width 1280 --height 720] [--subdivision original|level1] [--seconds <t>] [--framing fit-body|saved]\nBody-reference export with generic perspective framing default (~85% full projected body height, horizontal centering, edge margins, complete head/feet; wide spans reduce height first to stay uncropped) when no camera is deliberately chosen. Pass --framing saved to use the Work's saved perspective camera verbatim (matching render --mode body-reference). Work file, body geometry, pose, shading, and view orientation are unchanged.";
fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn error(code: &str, e: impl std::fmt::Display) -> CoreError {
    CoreError::new(code, e.to_string())
}

pub(super) fn capabilities(doc: &SceneDocument) -> serde_json::Value {
    let saved_duration = saved_reference_motion_duration(doc).ok().flatten();
    let ref_seconds_supported = saved_duration.is_some()
        && doc.profile == CharacterProfile::b1_character()
        && doc.reference_motion.is_some()
        && doc.character.appearance == CharacterAppearance::None
        && nvwa_runtime::validate_reference_motion_body_reference_work(doc, 0.0).is_ok();
    serde_json::json!({
        "schema_version": 1,
        "compiled": true,
        "mode": "silhouette",
        "modes": ["silhouette", "body-reference"],
        "subdivision": "original",
        "subdivisions": ["original", "level1"],
        "framing": "saved",
        "framings": ["saved", "fit-body"],
        "current_work_supported": nvwa_runtime::validate_export_work(doc).is_ok(),
        "body_reference_framing": {
            "default_route": "render-body-reference",
            "default_route_framing": "fit-body",
            "render_flag": "--framing",
            "render_default_framing": "saved",
            "values": ["saved", "fit-body"],
            "mode": "body-reference",
            "target_height_fraction": 0.85,
            "max_width_fraction": 0.85,
            "width_limited_policy": "reduce_height_first_keep_uncropped",
            "provenance_rule": "route_or_flag_only_never_stage_camera_default_value_equality",
            "legacy_work_limit": "work_schema_4_stage_camera_lacks_explicit_vs_default_provenance_so_render_without_framing_preserves_saved_camera",
            "usage": BODY_REFERENCE_USAGE
        },
        "reference_motion_seconds": {
            "opt_in_flag": "--seconds",
            "mode": "body-reference",
            "profile": nvwa_core::B1_CHARACTER_PROFILE_ID,
            "appearance": "none_only",
            "current_work_supported": ref_seconds_supported,
            "duration_seconds": saved_duration,
            "clamping": false
        },
        "profile": "nvwa-mpfb-b1-motion-v2",
        "profiles": [
            "nvwa-mpfb-b1-motion-v2",
            "nvwa-mpfb-b1-waist-v1",
            "nvwa-mpfb-b1-legs-v1",
            "nvwa-mpfb-b1-upper-body-v1",
            "nvwa-mpfb-b1-hip-contour-v1",
            "nvwa-mpfb-b1-arm-proportions-v1",
            "nvwa-mpfb-b1-chest-placement-v1",
            "nvwa-mpfb-b1-hand-size-v1",
            "nvwa-mpfb-b1-shoulder-form-v1",
            "nvwa-mpfb-b1-forearm-form-v1",
            "nvwa-mpfb-b1-upper-arm-muscle-v1",
            nvwa_core::B1_BELLY_SHAPE_PROFILE_ID
        ],
        "timeline": "empty_only",
        "pose": "saved_diagnostic_pose",
        "appearance": "none_only",
        "camera": "saved_perspective",
        "parts": ["body", "garment"],
        "dimensions_each": [64, 2048],
        "output": "new_directory_work_png_receipt",
        "not_rendered": ["floor", "lighting", "materials", "textures", "hair", "eyes", "motion"],
        "usage": USAGE
    })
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FramingSelection {
    SavedCamera,
    FitBody { provenance: &'static str },
}

struct Options {
    work: PathBuf,
    assets: PathBuf,
    output: PathBuf,
    width: u32,
    height: u32,
    body_reference: bool,
    level1: bool,
    seconds: Option<String>,
    framing: FramingSelection,
}

fn saved_reference_motion_duration(
    doc: &SceneDocument,
) -> Result<Option<serde_json::Number>, CoreError> {
    if doc.reference_motion.is_none() {
        return Ok(None);
    }
    // Derive the single authoritative public decimal endpoint directly from the
    // actual Work JSON serializer (`SceneDocument::to_json`), sharing it across
    // capability advertisement and pre-sampling CLI admission.
    let saved_json = doc.to_json()?;
    let saved: serde_json::Value =
        serde_json::from_str(&saved_json).map_err(|e| error("serialize", e))?;
    let number = saved
        .get("reference_motion")
        .and_then(|motion| motion.get("duration_seconds"))
        .and_then(serde_json::Value::as_number)
        .cloned()
        .ok_or_else(|| {
            error(
                "invalid_reference_motion",
                "Saved reference duration absent",
            )
        })?;
    Ok(Some(number))
}

fn parse_requested_seconds(raw: &str) -> Result<f64, CoreError> {
    let parsed = raw.parse::<f64>().map_err(|_| error("usage", USAGE))?;
    if !parsed.is_finite() || parsed.is_sign_negative() {
        return Err(error(
            "out_of_range",
            "Sample time must be finite and within the saved reference motion range",
        ));
    }
    Ok(parsed)
}

fn resolve_sample_seconds(raw: &str, doc: &SceneDocument) -> Result<(f64, f32), CoreError> {
    let requested = parse_requested_seconds(raw)?;
    let duration = doc
        .reference_motion
        .as_ref()
        .ok_or_else(|| error("unsupported_render", "Work has no saved reference motion"))?
        .duration_seconds;
    let saved_number = saved_reference_motion_duration(doc)?
        .ok_or_else(|| error("unsupported_render", "Work has no saved reference motion"))?;
    let saved_duration = saved_number
        .as_f64()
        .ok_or_else(|| error("out_of_range", "Saved reference duration is not finite"))?;
    if !saved_duration.is_finite() || requested > saved_duration {
        return Err(error(
            "out_of_range",
            format!("Sample time must be within 0..={saved_number} seconds"),
        ));
    }
    // Parse directly to f32 from the CLI string to match `reference-pose`
    // without f64->f32 double rounding.
    let effective = raw.parse::<f32>().map_err(|_| error("usage", USAGE))?;
    if !effective.is_finite()
        || effective.is_sign_negative()
        || !(0.0..=duration).contains(&effective)
    {
        return Err(error(
            "out_of_range",
            format!("Sample time must be within 0..={saved_number} seconds"),
        ));
    }
    Ok((requested, effective))
}
fn option_pairs<'a>(
    args: &'a [String],
    allowed: &[&str],
    usage: &str,
) -> Result<BTreeMap<&'a str, &'a str>, CoreError> {
    let mut opts = BTreeMap::new();
    for pair in args.chunks(2) {
        if pair.len() != 2
            || !allowed.contains(&pair[0].as_str())
            || opts.insert(pair[0].as_str(), pair[1].as_str()).is_some()
        {
            return Err(error("usage", usage));
        }
    }
    Ok(opts)
}

fn options(args: &[String]) -> Result<Options, CoreError> {
    let usage = || error("usage", USAGE);
    let work = args.get(1).ok_or_else(usage)?.into();
    let opts = option_pairs(
        &args[2..],
        &[
            "--assets",
            "--output",
            "--width",
            "--height",
            "--mode",
            "--subdivision",
            "--seconds",
            "--framing",
        ],
        USAGE,
    )?;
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
    let body_reference = opts.get("--mode") == Some(&"body-reference");
    let framing = match opts.get("--framing").copied() {
        None | Some("saved") => FramingSelection::SavedCamera,
        Some("fit-body") => {
            if !body_reference {
                return Err(error(
                    "unsupported_render",
                    "--framing fit-body is only supported with --mode body-reference",
                ));
            }
            FramingSelection::FitBody {
                provenance: "explicit_cli_flag",
            }
        }
        Some(_) => {
            return Err(error(
                "unsupported_render",
                "Only saved and fit-body framing are supported",
            ));
        }
    };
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
    let seconds = match opts.get("--seconds") {
        None => None,
        Some(raw) => {
            parse_requested_seconds(raw)?;
            Some((*raw).to_owned())
        }
    };
    if seconds.is_some() && !body_reference {
        return Err(error(
            "unsupported_render",
            "--seconds is only supported with --mode body-reference",
        ));
    }
    Ok(Options {
        work,
        assets: (*opts.get("--assets").ok_or_else(usage)?).into(),
        output: (*opts.get("--output").ok_or_else(usage)?).into(),
        width: dimensions("--width", 1280)?,
        height: dimensions("--height", 720)?,
        body_reference,
        level1: opts.get("--subdivision") == Some(&"level1"),
        seconds,
        framing,
    })
}

fn body_reference_options(args: &[String]) -> Result<Options, CoreError> {
    let usage = || error("usage", BODY_REFERENCE_USAGE);
    let work = args.get(1).ok_or_else(usage)?.into();
    let opts = option_pairs(
        &args[2..],
        &[
            "--assets",
            "--output",
            "--width",
            "--height",
            "--subdivision",
            "--seconds",
            "--framing",
        ],
        BODY_REFERENCE_USAGE,
    )?;
    if opts
        .get("--subdivision")
        .is_some_and(|v| !matches!(*v, "original" | "level1"))
    {
        return Err(error(
            "unsupported_render",
            "Only original and level1 subdivision are supported",
        ));
    }
    let framing = match opts.get("--framing").copied() {
        None => FramingSelection::FitBody {
            provenance: "implicit_route_default",
        },
        Some("fit-body") => FramingSelection::FitBody {
            provenance: "explicit_cli_flag",
        },
        Some("saved") => FramingSelection::SavedCamera,
        Some(_) => {
            return Err(error(
                "unsupported_render",
                "Only saved and fit-body framing are supported",
            ));
        }
    };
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
    let seconds = match opts.get("--seconds") {
        None => None,
        Some(raw) => {
            parse_requested_seconds(raw)?;
            Some((*raw).to_owned())
        }
    };
    Ok(Options {
        work,
        assets: (*opts.get("--assets").ok_or_else(usage)?).into(),
        output: (*opts.get("--output").ok_or_else(usage)?).into(),
        width: dimensions("--width", 1280)?,
        height: dimensions("--height", 720)?,
        body_reference: true,
        level1: opts.get("--subdivision") == Some(&"level1"),
        seconds,
        framing,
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

#[cfg(target_os = "macos")]
#[derive(Debug, PartialEq, Eq)]
enum ReceiptPublication {
    Renamed,
    Linked,
    Unsupported,
}

#[cfg(target_os = "macos")]
fn unsupported_publication(error: rustix::io::Errno) -> bool {
    use rustix::io::Errno;
    // On macOS these explicitly report an unsupported operation or syscall.
    // In particular, EEXIST, EACCES, EPERM, EIO and EINVAL are not permission
    // to try the legacy writer.
    error == Errno::NOTSUP || error == Errno::OPNOTSUPP || error == Errno::NOSYS
}

#[cfg(target_os = "macos")]
fn select_receipt_publication(
    rename: impl FnOnce() -> rustix::io::Result<()>,
    link: impl FnOnce() -> rustix::io::Result<()>,
) -> rustix::io::Result<ReceiptPublication> {
    match rename() {
        Ok(()) => Ok(ReceiptPublication::Renamed),
        Err(e) if unsupported_publication(e) => match link() {
            Ok(()) => Ok(ReceiptPublication::Linked),
            Err(e) if unsupported_publication(e) => Ok(ReceiptPublication::Unsupported),
            Err(e) => Err(e),
        },
        Err(e) => Err(e),
    }
}

#[cfg(target_os = "macos")]
fn publish_receipt_atomic(
    pending: &Path,
    receipt: &Path,
) -> rustix::io::Result<ReceiptPublication> {
    use rustix::fs::{AtFlags, CWD, RenameFlags, linkat, renameat_with};
    select_receipt_publication(
        || renameat_with(CWD, pending, CWD, receipt, RenameFlags::NOREPLACE),
        || linkat(CWD, pending, CWD, receipt, AtFlags::empty()),
    )
}

#[cfg(target_os = "macos")]
fn write_staged_receipt(
    receipt: &Path,
    stage: &Path,
    bytes: &[u8],
    publish: impl FnOnce(&Path, &Path) -> rustix::io::Result<ReceiptPublication>,
) -> Result<(), CoreError> {
    use std::os::unix::fs::DirBuilderExt;
    // An exclusive private directory keeps incomplete bytes and cleanup names
    // away from other writers to the visible output directory.
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(stage)
        .map_err(|e| error("file_create", e))?;
    let pending = stage.join("receipt.pending");
    let mut owns_pending = false;
    let mut publication_uncertain = false;
    let result = (|| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending)
            .map_err(|e| error("file_create", e))?;
        owns_pending = true;
        file.write_all(bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| error("file_write", e))?;
        drop(file);
        let publication = publish(&pending, receipt).map_err(|e| {
            use rustix::io::Errno;
            // A collision or access refusal did not transfer the staged name.
            // On any uncertain outcome retain the private stage rather than
            // risk deleting a name after an unconfirmed publication.
            publication_uncertain = !matches!(
                e,
                Errno::EXIST | Errno::NOTEMPTY | Errno::ACCESS | Errno::PERM
            );
            error("file_create", e)
        })?;
        if publication == ReceiptPublication::Renamed {
            owns_pending = false;
        }
        Ok(publication)
    })();
    if publication_uncertain {
        return result.map(|_| ());
    }
    let cleanup = (|| -> std::io::Result<()> {
        if owns_pending {
            std::fs::remove_file(&pending)?;
        }
        std::fs::remove_dir(stage)
    })();
    match (result, cleanup) {
        // Both atomic primitives explicitly reported unsupported. Preserve the
        // prior exclusive-create behavior on these volumes (e.g. macOS exFAT).
        (Ok(ReceiptPublication::Unsupported), Ok(())) => write_new(receipt, bytes),
        (Ok(_), Ok(())) => Ok(()),
        (Ok(_), Err(e)) => Err(error("file_write", e)),
        (Err(original), Ok(())) => Err(original),
        (Err(mut original), Err(cleanup)) => {
            original
                .message
                .push_str(&format!("; temporary cleanup failed: {cleanup}"));
            Err(original)
        }
    }
}

#[cfg(target_os = "macos")]
fn write_receipt(output: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| error("clock", e))?
        .as_nanos();
    let stage = output.join(format!(".receipt-{}-{nonce}.tmp", std::process::id()));
    write_staged_receipt(
        &output.join("receipt.json"),
        &stage,
        bytes,
        publish_receipt_atomic,
    )
}

#[cfg(not(target_os = "macos"))]
fn write_receipt(output: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    write_new(&output.join("receipt.json"), bytes)
}

fn ensure_new_output(output: &Path) -> Result<(), CoreError> {
    match std::fs::symlink_metadata(output) {
        Ok(_) => return Err(error("output_exists", "CPU output must be a new directory")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(error("file_metadata", e)),
    }
    Ok(())
}

pub(super) fn run(args: &[String]) -> Result<(), CoreError> {
    run_with_options(options(args)?)
}

pub(super) fn run_body_reference(args: &[String]) -> Result<(), CoreError> {
    run_with_options(body_reference_options(args)?)
}

fn run_with_options(opts: Options) -> Result<(), CoreError> {
    ensure_new_output(&opts.output)?;
    let raw = read(&opts.work)?;
    let doc = SceneDocument::from_json(&raw)?;
    let requested: serde_json::Value = serde_json::from_str(&raw).map_err(|e| error("parse", e))?;
    let sampled_seconds = if let Some(ref raw_seconds) = opts.seconds {
        if doc.profile != CharacterProfile::b1_character()
            || doc.reference_motion.is_none()
            || doc.character.appearance != CharacterAppearance::None
        {
            return Err(error(
                "unsupported_render",
                "Sampled CPU body-reference export requires the built-in B1 V2 profile with a saved reference motion and appearance none",
            ));
        }
        let (requested_seconds, effective_seconds) = resolve_sample_seconds(raw_seconds, &doc)?;
        nvwa_runtime::validate_reference_motion_body_reference_work(&doc, effective_seconds)
            .map_err(|e| error("unsupported_render", e))?;
        Some((requested_seconds, effective_seconds))
    } else {
        nvwa_runtime::validate_export_work(&doc).map_err(|e| error("unsupported_render", e))?;
        None
    };
    let bytes = assets(&doc, &opts.assets)?;
    let asset_hashes: BTreeMap<_, _> = bytes
        .iter()
        .map(|(path, bytes)| (path.clone(), sha(bytes)))
        .collect();
    let started = std::time::Instant::now();
    let image = if let FramingSelection::FitBody { .. } = opts.framing {
        nvwa_runtime::render_body_reference_with_framing(
            &doc,
            bytes,
            opts.width,
            opts.height,
            opts.level1,
            sampled_seconds.map(|(_, effective_seconds)| effective_seconds),
            nvwa_runtime::BodyReferenceFraming::FitBody,
        )
    } else if let Some((_, effective_seconds)) = sampled_seconds {
        if opts.level1 {
            nvwa_runtime::render_body_reference_level1_at(
                &doc,
                bytes,
                opts.width,
                opts.height,
                effective_seconds,
            )
        } else {
            nvwa_runtime::render_body_reference_at(
                &doc,
                bytes,
                opts.width,
                opts.height,
                effective_seconds,
            )
        }
    } else if opts.body_reference && opts.level1 {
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
    if let (FramingSelection::FitBody { provenance }, Some(report)) = (opts.framing, image.framing)
    {
        receipt["effective_camera"] = serde_json::json!({
            "azimuth_degrees": doc.stage.camera.azimuth_degrees,
            "elevation_degrees": doc.stage.camera.elevation_degrees,
            "fov_degrees": doc.stage.camera.fov_degrees,
            "translation": report.camera_translation,
            "target": report.target_point,
            "distance": report.distance,
            "framing": "fit_body"
        });
        receipt["framing"] = serde_json::json!({
            "mode": "fit_body",
            "provenance": provenance,
            "target_height_fraction": report.target_height_fraction,
            "max_width_fraction": report.max_width_fraction,
            "achieved_height_fraction": report.achieved_height_fraction,
            "achieved_width_fraction": report.achieved_width_fraction,
            "horizontal_center_ndc": report.horizontal_center_ndc,
            "vertical_center_ndc": report.vertical_center_ndc,
            "ndc_bounds": {
                "min_x": report.min_ndc_x,
                "max_x": report.max_ndc_x,
                "min_y": report.min_ndc_y,
                "max_y": report.max_ndc_y
            },
            "margins": {
                "top": report.top_margin_fraction,
                "bottom": report.bottom_margin_fraction,
                "left": report.left_margin_fraction,
                "right": report.right_margin_fraction
            },
            "width_limited": report.width_limited
        });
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
    if let Some((requested_seconds, effective_seconds)) = sampled_seconds {
        let evaluated_pose = doc.reference_pose_at(effective_seconds)?;
        receipt["diagnostic_pose"] = serde_json::Value::Null;
        receipt["pose_source"] = "sampled_reference_motion".into();
        receipt["clip_id"] = nvwa_core::reference_motion::REFERENCE_CLIP_ID.into();
        receipt["seconds"] = serde_json::json!(effective_seconds);
        receipt["requested_seconds"] = serde_json::json!(requested_seconds);
        receipt["effective_seconds"] = serde_json::json!(effective_seconds);
        // Serialize typed f32 fields directly via serde_json::json! so
        // `evaluated_reference_pose` matches `reference-pose`'s exact JSON contract.
        receipt["evaluated_reference_pose"] = serde_json::json!(evaluated_pose);
        receipt["not_rendered"] = serde_json::json!([
            "floor",
            "lighting",
            "materials",
            "textures",
            "hair",
            "eyes",
            "continuous_playback"
        ]);
        receipt["scope"] = if opts.level1 {
            "Opt-in Level 1 body surface at one exact sampled B1 V2 reference-motion time; static CPU PNG only, original Work and garment geometry unchanged, no chair/contact, continuous-animation, or artistic-quality certification"
        } else {
            "Single sampled frame from saved B1 V2 reference motion on full fitted body; no garment, no 3D mesh export, no chair/contact, continuous-animation, or artistic-quality certification"
        }
        .into();
    }
    let receipt_bytes = serde_json::to_vec_pretty(&receipt).map_err(|e| error("serialize", e))?;
    // Everything is prepared before claiming a new directory. A persistence
    // failure can leave partial files but never a successful receipt; no retry
    // overwrites an existing directory. The receipt is the completion marker.
    std::fs::create_dir(&opts.output).map_err(|e| error("file_create", e))?;
    write_new(&opts.output.join("work.nvwa.json"), raw.as_bytes())?;
    write_new(&opts.output.join("actual.png"), &png)?;
    write_receipt(&opts.output, &receipt_bytes)?;
    respond(serde_json::json!({"status":"rendered","output":opts.output,"receipt":receipt}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    fn receipt_trial() -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "nvwa-receipt-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        root
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn receipt_publication_preserves_late_final_and_unowned_stage() {
        let root = receipt_trial();
        let stage = root.join("stage");
        let receipt = root.join("receipt.json");
        let bytes = br#"{"status":"rendered"}"#;

        // The competing final file is created after the staged write completes.
        let failure = write_staged_receipt(&receipt, &stage, bytes, |pending, final_path| {
            assert_eq!(std::fs::read(pending).unwrap(), bytes);
            write_new(final_path, b"other writer").unwrap();
            publish_receipt_atomic(pending, final_path)
        })
        .unwrap_err();
        assert_eq!(failure.code, "file_create");
        assert_eq!(std::fs::read(&receipt).unwrap(), b"other writer");
        assert!(!stage.exists());
        std::fs::remove_file(&receipt).unwrap();

        // A failed exclusive stage acquisition must not clean someone else's files.
        std::fs::create_dir(&stage).unwrap();
        let pending = stage.join("receipt.pending");
        write_new(&pending, b"unowned").unwrap();
        assert_eq!(
            write_staged_receipt(&receipt, &stage, bytes, publish_receipt_atomic)
                .unwrap_err()
                .code,
            "file_create"
        );
        assert_eq!(std::fs::read(&pending).unwrap(), b"unowned");
        assert!(!receipt.exists());
        std::fs::remove_file(&pending).unwrap();
        std::fs::remove_dir(&stage).unwrap();

        // After a successful rename we no longer own the source name even if
        // another writer creates it again before cleanup.
        let failure = write_staged_receipt(&receipt, &stage, bytes, |source, final_path| {
            let publication = publish_receipt_atomic(source, final_path)?;
            assert_eq!(publication, ReceiptPublication::Renamed);
            write_new(source, b"new owner").unwrap();
            Ok(publication)
        })
        .unwrap_err();
        assert_eq!(failure.code, "file_write");
        assert_eq!(std::fs::read(&receipt).unwrap(), bytes);
        assert_eq!(std::fs::read(&pending).unwrap(), b"new owner");
        std::fs::remove_file(&pending).unwrap();
        std::fs::remove_dir(&stage).unwrap();
        std::fs::remove_file(&receipt).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn receipt_compatibility_requires_two_explicit_unsupported_results() {
        use rustix::io::Errno;
        let root = receipt_trial();
        let stage = root.join("stage");
        let receipt = root.join("receipt.json");
        let bytes = br#"{"status":"rendered"}"#;

        // The selection policy is exercised with explicit syscall results;
        // the compatibility writer itself is the actual exclusive-create writer.
        for e in [Errno::NOTSUP, Errno::OPNOTSUPP, Errno::NOSYS] {
            write_staged_receipt(&receipt, &stage, bytes, |_, _| {
                select_receipt_publication(|| Err(e), || Err(Errno::NOTSUP))
            })
            .unwrap();
            assert_eq!(std::fs::read(&receipt).unwrap(), bytes);
            assert!(!stage.exists());
            std::fs::remove_file(&receipt).unwrap();
        }
        let failure = write_staged_receipt(&receipt, &stage, bytes, |_, final_path| {
            write_new(final_path, b"other writer").unwrap();
            select_receipt_publication(|| Err(Errno::NOTSUP), || Err(Errno::NOTSUP))
        })
        .unwrap_err();
        assert_eq!(failure.code, "file_create");
        assert_eq!(std::fs::read(&receipt).unwrap(), b"other writer");
        assert!(!stage.exists());
        std::fs::remove_file(&receipt).unwrap();
        assert_eq!(
            select_receipt_publication(|| Err(Errno::NOTSUP), || Ok(())),
            Ok(ReceiptPublication::Linked)
        );
        for e in [
            Errno::EXIST,
            Errno::ACCESS,
            Errno::PERM,
            Errno::IO,
            Errno::INVAL,
            Errno::INTR,
        ] {
            assert_eq!(
                select_receipt_publication(|| Err(e), || panic!("unexpected link")),
                Err(e)
            );
            let failure = write_staged_receipt(&receipt, &stage, bytes, |_, _| {
                select_receipt_publication(|| Err(Errno::NOTSUP), || Err(e))
            })
            .unwrap_err();
            assert_eq!(failure.code, "file_create");
            assert!(!receipt.exists());
            if stage.exists() {
                // Ambiguous publication results deliberately retain their stage.
                assert!(matches!(e, Errno::IO | Errno::INVAL | Errno::INTR));
                assert_eq!(std::fs::read(stage.join("receipt.pending")).unwrap(), bytes);
                std::fs::remove_file(stage.join("receipt.pending")).unwrap();
                std::fs::remove_dir(&stage).unwrap();
            }
        }
        std::fs::remove_dir(root).unwrap();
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
        assert_eq!(
            options(&args(
                "render a --assets b --output c --mode body-reference --seconds 1.5"
            ))
            .unwrap()
            .seconds
            .as_deref(),
            Some("1.5")
        );
        assert_eq!(
            options(&args(
                "render a --assets b --output c --mode body-reference --seconds 0"
            ))
            .unwrap()
            .seconds
            .as_deref(),
            Some("0")
        );
        for (s, code) in [
            (
                "render a --assets b --output c --seconds 1.5",
                "unsupported_render",
            ),
            (
                "render a --assets b --output c --mode silhouette --seconds 1.5",
                "unsupported_render",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds -0.1",
                "out_of_range",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds -0.0",
                "out_of_range",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds NaN",
                "out_of_range",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds inf",
                "out_of_range",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds -inf",
                "out_of_range",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds abc",
                "usage",
            ),
            (
                "render a --assets b --output c --mode body-reference --seconds 1 --seconds 1",
                "usage",
            ),
        ] {
            assert_eq!(options(&args(s)).err().unwrap().code, code, "{s}");
        }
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

    #[test]
    fn body_reference_framing_options_and_discovery_provenance() {
        fn args(s: &str) -> Vec<String> {
            s.split_whitespace().map(str::to_owned).collect()
        }
        // Legacy `render` route defaults to saved camera even for body-reference.
        assert_eq!(
            options(&args(
                "render a --assets b --output c --mode body-reference"
            ))
            .unwrap()
            .framing,
            FramingSelection::SavedCamera
        );
        assert_eq!(
            options(&args(
                "render a --assets b --output c --mode body-reference --framing saved"
            ))
            .unwrap()
            .framing,
            FramingSelection::SavedCamera
        );
        assert_eq!(
            options(&args(
                "render a --assets b --output c --mode body-reference --framing fit-body"
            ))
            .unwrap()
            .framing,
            FramingSelection::FitBody {
                provenance: "explicit_cli_flag"
            }
        );
        for (s, code) in [
            (
                "render a --assets b --output c --framing fit-body",
                "unsupported_render",
            ),
            (
                "render a --assets b --output c --mode silhouette --framing fit-body",
                "unsupported_render",
            ),
            (
                "render a --assets b --output c --mode body-reference --framing auto",
                "unsupported_render",
            ),
            (
                "render a --assets b --output c --mode body-reference --framing fit-body --framing fit-body",
                "usage",
            ),
        ] {
            assert_eq!(options(&args(s)).err().unwrap().code, code, "{s}");
        }
        // Distinguishable `render-body-reference` route defaults to generic fit-body.
        let implicit =
            body_reference_options(&args("render-body-reference a --assets b --output c")).unwrap();
        assert!(implicit.body_reference);
        assert_eq!(
            implicit.framing,
            FramingSelection::FitBody {
                provenance: "implicit_route_default"
            }
        );
        assert_eq!(
            body_reference_options(&args(
                "render-body-reference a --assets b --output c --framing fit-body"
            ))
            .unwrap()
            .framing,
            FramingSelection::FitBody {
                provenance: "explicit_cli_flag"
            }
        );
        assert_eq!(
            body_reference_options(&args(
                "render-body-reference a --assets b --output c --framing saved"
            ))
            .unwrap()
            .framing,
            FramingSelection::SavedCamera
        );
        assert_eq!(
            body_reference_options(&args(
                "render-body-reference a --assets b --output c --seconds 1.5 --subdivision level1"
            ))
            .unwrap()
            .seconds
            .as_deref(),
            Some("1.5")
        );
        for (s, code) in [
            (
                "render-body-reference a --assets b --output c --mode silhouette",
                "usage",
            ),
            (
                "render-body-reference a --assets b --output c --framing auto",
                "unsupported_render",
            ),
            (
                "render-body-reference a --assets b --output c --framing saved --framing saved",
                "usage",
            ),
        ] {
            assert_eq!(
                body_reference_options(&args(s)).err().unwrap().code,
                code,
                "{s}"
            );
        }
        let doc = SceneDocument::from_profile(CharacterProfile::b1_character()).unwrap();
        let caps = capabilities(&doc);
        assert_eq!(caps["framing"], "saved");
        assert_eq!(caps["framings"], serde_json::json!(["saved", "fit-body"]));
        assert_eq!(
            caps["body_reference_framing"]["default_route"],
            "render-body-reference"
        );
        assert_eq!(
            caps["body_reference_framing"]["default_route_framing"],
            "fit-body"
        );
        assert_eq!(
            caps["body_reference_framing"]["render_default_framing"],
            "saved"
        );
    }

    #[test]
    fn resolve_sample_seconds_preserves_saved_endpoints_and_rejects_overshoot() {
        let make_doc = |duration: f32| {
            let mut base = SceneDocument::from_profile(CharacterProfile::b1_character()).unwrap();
            base.timeline.clear();
            let motion: nvwa_core::reference_motion::ReferenceMotion =
                serde_json::from_value(serde_json::json!({
                    "duration_seconds": duration,
                    "rotations": {
                        "calf_l": {"axis": [1, 0, 0], "keys": [{"seconds": 0, "degrees": 0}, {"seconds": duration, "degrees": 45}]}
                    },
                    "pelvis_offsets": [
                        {"seconds": 0, "offset_metres": [0, 0, 0]},
                        {"seconds": duration, "offset_metres": [0, 0, 0]}
                    ]
                }))
                .unwrap();
            let mut editor = Editor::new(base).unwrap();
            editor
                .apply(CommandEnvelope {
                    command_id: "unit-motion".into(),
                    expected_revision: 0,
                    command: Command::SetReferenceMotion { motion },
                })
                .unwrap();
            editor.document().clone()
        };

        // Tie witnesses where Rust Display differs from the actual Work JSON
        // serializer (serde_json / zmij), plus 3.1, 3.2, 3.0, and 5.0.
        for (duration, expected_saved, overshoots) in [
            (
                3.003_906_25_f32,
                "3.0039062",
                ["3.0039063", "3.00390625"].as_slice(),
            ),
            (
                3.019_531_25_f32,
                "3.0195312",
                ["3.0195313", "3.01953125"].as_slice(),
            ),
            (
                3.035_156_25_f32,
                "3.0351562",
                ["3.0351563", "3.03515625"].as_slice(),
            ),
            (
                3.050_781_25_f32,
                "3.0507812",
                ["3.0507813", "3.05078125"].as_slice(),
            ),
            (3.1_f32, "3.1", ["3.10000001", "3.1000001"].as_slice()),
            (
                3.2_f32,
                "3.2",
                ["3.20000001", "3.200000047683716"].as_slice(),
            ),
            (3.0_f32, "3.0", ["3.00000001"].as_slice()),
            (5.0_f32, "5.0", ["5.00000001"].as_slice()),
        ] {
            let doc = make_doc(duration);
            let caps = capabilities(&doc);
            let advertised = &caps["reference_motion_seconds"]["duration_seconds"];
            assert_eq!(advertised.to_string(), expected_saved, "{duration}");
            assert_eq!(
                caps["reference_motion_seconds"]["current_work_supported"],
                true
            );
            let saved_json: serde_json::Value =
                serde_json::from_str(&doc.to_json().unwrap()).unwrap();
            assert_eq!(
                advertised, &saved_json["reference_motion"]["duration_seconds"],
                "advertised endpoint must equal saved Work JSON"
            );
            let (req, eff) = resolve_sample_seconds(expected_saved, &doc).unwrap();
            assert_eq!(req, expected_saved.parse::<f64>().unwrap());
            assert_eq!(eff, duration);
            for over in overshoots {
                let err = resolve_sample_seconds(over, &doc).unwrap_err();
                assert_eq!(err.code, "out_of_range", "{over} on {expected_saved}");
                assert!(
                    err.message.contains(expected_saved),
                    "error should report saved endpoint {expected_saved}, got: {}",
                    err.message
                );
            }
        }
        let doc_31 = make_doc(3.1_f32);
        assert_eq!(
            resolve_sample_seconds("0", &doc_31).unwrap(),
            (0.0_f64, 0.0_f32)
        );
        assert_eq!(
            resolve_sample_seconds("0.3", &doc_31).unwrap(),
            (0.3_f64, 0.3_f32)
        );
        for bad in ["-0.0", "-0.00000001", "NaN", "inf", "-inf"] {
            assert_eq!(
                resolve_sample_seconds(bad, &doc_31).unwrap_err().code,
                "out_of_range",
                "{bad}"
            );
        }
    }

    #[cfg(all(
        feature = "motion-query",
        any(target_os = "macos", target_os = "linux")
    ))]
    #[test]
    fn interrupted_stage_and_late_empty_destination() {
        use std::fs;
        let root = std::env::temp_dir().join(format!(
            "nvwa-fixture-publication-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        let output = root.join("output");
        let mut interrupted = FixtureStage::new(&output).unwrap();
        drop(interrupted.open_pending().unwrap());
        let pending = interrupted.bundle.join(".character.pending");
        assert!(pending.is_file() && !output.exists());

        // Leave the first stage exactly as an interrupted process would. A
        // retry publishes its own complete bundle without touching that stage.
        let bytes = b"publication test payload";
        publish_fixture_glb(&output, bytes).unwrap();
        assert_eq!(fs::read(output.join("character.glb")).unwrap(), bytes);
        assert_eq!(fs::read_dir(&output).unwrap().count(), 1);
        assert_eq!(fs::metadata(&pending).unwrap().len(), 0);
        interrupted.cleanup().unwrap();

        // A contender that passed the initial absence check still may not
        // replace even an empty directory claimed before the final rename.
        let late = root.join("late");
        let mut contender = FixtureStage::new(&late).unwrap();
        fs::create_dir(&late).unwrap();
        assert_eq!(contender.publish(bytes).unwrap_err().code, "file_create");
        contender.cleanup().unwrap();
        assert_eq!(fs::read_dir(&late).unwrap().count(), 0);
        fs::remove_dir(late).unwrap();
        fs::remove_file(output.join("character.glb")).unwrap();
        fs::remove_dir(output).unwrap();
        fs::remove_dir(root).unwrap();
    }
}

pub(super) const GLB_USAGE: &str = "  export-body-glb <work.json> --assets <root> --output <new-directory>\nStatic GLB: canonical B1 waist profile, empty timeline, appearance none, saved diagnostic pose. Original full body, right-handed model metres (X lateral, Y up, +Z forward, original CCW), with saved stage placement in the node matrix; no materials, rig or motion. Writes body.glb.";

pub(super) fn glb_capabilities(doc: &SceneDocument) -> serde_json::Value {
    serde_json::json!({"schema_version":1,"compiled":true,"current_work_supported":nvwa_runtime::validate_static_body_work(doc).is_ok(),"profile":"nvwa-mpfb-b1-waist-v1","output":"new_directory_body_glb","usage":GLB_USAGE})
}

pub(super) fn run_glb(args: &[String]) -> Result<(), CoreError> {
    let usage = || error("usage", GLB_USAGE);
    let work = Path::new(args.get(1).ok_or_else(usage)?);
    let opts = option_pairs(&args[2..], &["--assets", "--output"], GLB_USAGE)?;
    let root = Path::new(opts.get("--assets").ok_or_else(usage)?);
    let output = Path::new(opts.get("--output").ok_or_else(usage)?);
    ensure_new_output(output)?;
    let raw = read(work)?;
    let doc = SceneDocument::from_json(&raw)?;
    nvwa_runtime::validate_static_body_work(&doc).map_err(|e| error("unsupported_render", e))?;
    let bytes = assets(&doc, root)?;
    let asset_hashes: BTreeMap<_, _> = bytes
        .iter()
        .map(|(path, data)| (path.clone(), sha(data)))
        .collect();
    let snapshot =
        nvwa_runtime::evaluate_static_body(&doc, bytes).map_err(|e| error("render_failed", e))?;
    let glb = encode_glb(&snapshot)?;
    let receipt = serde_json::json!({
        "schema_version":1,"status":"exported","profile":doc.profile.id,"document_revision":doc.revision,
        "work_sha256":sha(raw.as_bytes()),"asset_sha256":asset_hashes,"diagnostic_pose":doc.character.diagnostic_pose,
        "parameters":doc.character.parameters,"glb_sha256":sha(&glb),"vertices":snapshot.positions.len(),
        "triangles":snapshot.indices.len()/3,"stage_transform":snapshot.stage_transform,
        "coordinate_system":"model_metres_right_handed_x_lateral_y_up_z_forward_ccw; node_matrix_maps_to_saved_stage"
    });
    // The existing directory claim never replaces an output or edits a Work.
    // Publish the synced complete GLB under its final name atomically, without
    // overwriting even a concurrently created file. A partial file has no GLB
    // filename and cannot be mistaken for the completed output.
    publish_glb(output, ".body.pending", "body.glb", &glb)?;
    respond(serde_json::json!({"status":"exported","output":output,"receipt":receipt}))
}

fn publish_glb(output: &Path, pending_name: &str, name: &str, glb: &[u8]) -> Result<(), CoreError> {
    std::fs::create_dir(output).map_err(|e| error("file_create", e))?;
    let pending = output.join(pending_name);
    write_new(&pending, glb)?;
    std::fs::hard_link(&pending, output.join(name)).map_err(|e| error("file_create", e))?;
    std::fs::remove_file(pending).map_err(|e| error("file_write", e))
}

#[cfg(all(
    feature = "motion-query",
    any(target_os = "macos", target_os = "linux")
))]
struct FixtureStage {
    root: PathBuf,
    bundle: PathBuf,
    destination: PathBuf,
    owns_bundle: bool,
    owned_file: Option<PathBuf>,
}

#[cfg(all(
    feature = "motion-query",
    any(target_os = "macos", target_os = "linux")
))]
impl FixtureStage {
    fn new(output: &Path) -> Result<Self, CoreError> {
        use std::os::unix::fs::DirBuilderExt;
        let parent = output
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let name = output
            .file_name()
            .ok_or_else(|| error("file_create", "Missing output name"))?;
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| error("clock", e))?
            .as_nanos();
        // A different leading digit keeps the stage distinct even if the requested
        // basename itself resembles a stage name, on case-insensitive volumes too.
        let prefix = if name.as_encoded_bytes().starts_with(b".0") {
            ".1"
        } else {
            ".0"
        };
        let root = parent.join(format!(
            "{prefix}-nvwa-fixture-{}-{nonce}.tmp",
            std::process::id()
        ));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&root)
            .map_err(|e| error("file_create", e))?;
        let bundle = root.join("bundle");
        // Joining the basename normalizes a trailing slash, which create_dir
        // accepted on the old publication path.
        let destination = parent.join(name);
        Ok(Self {
            root,
            bundle,
            destination,
            owns_bundle: false,
            owned_file: None,
        })
    }

    fn open_pending(&mut self) -> Result<std::fs::File, CoreError> {
        // The private outer directory hides the incomplete bundle while this
        // inner directory retains the usual output-directory permissions (umask).
        std::fs::create_dir(&self.bundle).map_err(|e| error("file_create", e))?;
        self.owns_bundle = true;
        let pending = self.bundle.join(".character.pending");
        let file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending)
            .map_err(|e| error("file_create", e))?;
        self.owned_file = Some(pending);
        Ok(file)
    }

    fn publish(&mut self, glb: &[u8]) -> Result<(), CoreError> {
        use rustix::fs::{CWD, RenameFlags, renameat_with};
        let mut file = self.open_pending()?;
        file.write_all(glb)
            .and_then(|()| file.sync_all())
            .map_err(|e| error("file_write", e))?;
        drop(file);
        let complete = self.bundle.join("character.glb");
        renameat_with(
            CWD,
            self.bundle.join(".character.pending"),
            CWD,
            &complete,
            RenameFlags::NOREPLACE,
        )
        .map_err(|e| error("file_create", e))?;
        self.owned_file = Some(complete);
        // macOS uses RENAME_EXCL, Linux uses RENAME_NOREPLACE. Never fall
        // back to an overwriting rename, including on unsupported filesystems.
        renameat_with(
            CWD,
            &self.bundle,
            CWD,
            &self.destination,
            RenameFlags::NOREPLACE,
        )
        .map_err(|e| error("file_create", e))?;
        self.owns_bundle = false;
        self.owned_file = None;
        Ok(())
    }

    fn cleanup(self) -> std::io::Result<()> {
        // Only entries this invocation successfully created. Never scan or
        // remove an older staging directory, nor recursively remove contents.
        if let Some(path) = self.owned_file {
            std::fs::remove_file(path)?;
        }
        if self.owns_bundle {
            std::fs::remove_dir(self.bundle)?;
        }
        std::fs::remove_dir(self.root)
    }
}

#[cfg(all(
    feature = "motion-query",
    any(target_os = "macos", target_os = "linux")
))]
fn publish_fixture_glb(output: &Path, glb: &[u8]) -> Result<(), CoreError> {
    let mut stage = FixtureStage::new(output)?;
    let result = stage.publish(glb);
    match (result, stage.cleanup()) {
        (result, Ok(())) => result,
        (Ok(()), Err(e)) => Err(error("file_write", e)),
        (Err(mut original), Err(cleanup)) => {
            original
                .message
                .push_str(&format!("; temporary cleanup failed: {cleanup}"));
            Err(original)
        }
    }
}

// The no-replace fixture protocol targets macOS and Linux. Other source
// targets retain the prior protocol until a no-replace primitive is adopted.
#[cfg(all(
    feature = "motion-query",
    not(any(target_os = "macos", target_os = "linux"))
))]
fn publish_fixture_glb(output: &Path, glb: &[u8]) -> Result<(), CoreError> {
    publish_glb(output, ".character.pending", "character.glb", glb)
}

/// Encode the snapshot without remapping, welding, recomputing or transforming
/// vertices. The node matrix preserves the published stage transform separately.
fn encode_glb(body: &nvwa_runtime::StaticBodySnapshot) -> Result<Vec<u8>, CoreError> {
    let mut geometry = GlbGeometry::default();
    let primitive = geometry.primitive(&body.positions, Some(&body.texcoords), &body.indices);
    let doc = serde_json::json!({
        "asset":{"version":"2.0","generator":"Nvwa static body export"},
        "scene":0,"scenes":[{"nodes":[0]}],
        "nodes":[{"name":"body","mesh":0,"matrix":body.stage_transform}],
        "meshes":[{"name":"body","primitives":[primitive],
            "extras":{"source_ids":body.source_ids,"render_slots":body.render_slots,
                "coordinate_system":"right_handed_model_metres_x_lateral_y_up_z_forward_original_ccw",
                "source_id_base":0,"render_slot_base":0}}]
    });
    geometry.finish(doc)
}

/// Internal packing of already validated indexed triangle geometry. Scene and
/// coordinate metadata belong to the caller, as does geometry admission.
#[derive(Default)]
pub(super) struct GlbGeometry {
    bin: Vec<u8>,
    views: Vec<serde_json::Value>,
    accessors: Vec<serde_json::Value>,
}

impl GlbGeometry {
    fn view(&mut self, offset: usize, target: u32) -> usize {
        let index = self.views.len();
        self.views.push(serde_json::json!({
            "buffer":0,"byteOffset":offset,"byteLength":self.bin.len()-offset,"target":target
        }));
        index
    }

    pub(super) fn primitive(
        &mut self,
        positions: &[[f32; 3]],
        texcoords: Option<&[[f32; 2]]>,
        indices: &[u32],
    ) -> serde_json::Value {
        let offset = self.bin.len();
        let mut minimum = [f32::INFINITY; 3];
        let mut maximum = [f32::NEG_INFINITY; 3];
        for p in positions {
            for axis in 0..3 {
                minimum[axis] = minimum[axis].min(p[axis]);
                maximum[axis] = maximum[axis].max(p[axis]);
                self.bin.extend_from_slice(&p[axis].to_le_bytes());
            }
        }
        let position_view = self.view(offset, 34962);
        let mut attributes = serde_json::json!({"POSITION":self.accessors.len()});
        self.accessors.push(serde_json::json!({
            "bufferView":position_view,"componentType":5126,"count":positions.len(),"type":"VEC3","min":minimum,"max":maximum
        }));
        if let Some(texcoords) = texcoords {
            let offset = self.bin.len();
            for uv in texcoords {
                for component in uv {
                    self.bin.extend_from_slice(&component.to_le_bytes());
                }
            }
            let uv_view = self.view(offset, 34962);
            attributes["TEXCOORD_0"] = serde_json::json!(self.accessors.len());
            self.accessors.push(serde_json::json!({
                "bufferView":uv_view,"componentType":5126,"count":texcoords.len(),"type":"VEC2"
            }));
        }
        let offset = self.bin.len();
        for index in indices {
            self.bin.extend_from_slice(&index.to_le_bytes());
        }
        let index_view = self.view(offset, 34963);
        let index_accessor = self.accessors.len();
        self.accessors.push(serde_json::json!({
            "bufferView":index_view,"componentType":5125,"count":indices.len(),"type":"SCALAR"
        }));
        serde_json::json!({"attributes":attributes,"indices":index_accessor,"mode":4})
    }

    pub(super) fn finish(self, mut doc: serde_json::Value) -> Result<Vec<u8>, CoreError> {
        let Self {
            bin,
            views,
            accessors,
        } = self;
        doc["buffers"] = serde_json::json!([{"byteLength":bin.len()}]);
        doc["bufferViews"] = serde_json::json!(views);
        doc["accessors"] = serde_json::json!(accessors);
        let mut json = serde_json::to_vec(&doc).map_err(|e| error("serialize", e))?;
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        // Every BIN element is already 4-byte aligned. The admitted asset bounds
        // limit the entire file to a small fraction of the GLB u32 length field.
        let total = u32::try_from(12 + 8 + json.len() + 8 + bin.len())
            .map_err(|e| error("serialize", e))?;
        let mut glb = Vec::with_capacity(total as usize);
        glb.extend_from_slice(b"glTF");
        glb.extend_from_slice(&2u32.to_le_bytes());
        glb.extend_from_slice(&total.to_le_bytes());
        glb.extend_from_slice(&(json.len() as u32).to_le_bytes());
        glb.extend_from_slice(b"JSON");
        glb.extend_from_slice(&json);
        glb.extend_from_slice(&(bin.len() as u32).to_le_bytes());
        glb.extend_from_slice(b"BIN\0");
        glb.extend_from_slice(&bin);
        Ok(glb)
    }
}

#[cfg(feature = "motion-query")]
pub(super) const FIXTURE_GLB_USAGE: &str = "  export-fixture-glb <work.json> --assets <root> --output <new-directory>\nStatic CPU GLB for the exact built-in CC0 authored fixture, at unit-scale rest with appearance none and no reference motion or diagnostic pose. Requires an empty timeline; explicitly save a separate Work with set_timeline clips: [] before exporting rest. Writes character.glb with nine baked indexed meshes and one rough nonmetallic double-sided neutral gray material.";

#[cfg(feature = "motion-query")]
pub(super) fn fixture_glb_capabilities(doc: &SceneDocument) -> serde_json::Value {
    serde_json::json!({
        "schema_version":1,"compiled":true,
        "current_work_supported":crate::motion_query::fixture_static::admit(doc).is_ok(),
        "profile":"nvwa-original-humanoid-v1","timeline":"empty_only","scale":1,
        "output":"new_directory_character_glb","material":"neutral_gray","usage":FIXTURE_GLB_USAGE
    })
}

#[cfg(feature = "motion-query")]
pub(super) fn run_fixture_glb(args: &[String]) -> Result<(), CoreError> {
    use crate::motion_query::fixture_static::{admit, static_geometry};
    use serde_json::json;
    let usage = || error("usage", FIXTURE_GLB_USAGE);
    let work = Path::new(args.get(1).ok_or_else(usage)?);
    let opts = option_pairs(&args[2..], &["--assets", "--output"], FIXTURE_GLB_USAGE)?;
    let root = Path::new(opts.get("--assets").ok_or_else(usage)?);
    let output = Path::new(opts.get("--output").ok_or_else(usage)?);
    ensure_new_output(output)?;
    let raw = read(work)?;
    let doc = SceneDocument::from_json(&raw)?;
    admit(&doc)?;
    let bytes = read_asset(root, Path::new(&doc.profile.asset_path), 64 * 1024 * 1024)?;
    let asset_sha = sha(&bytes);
    let parts = static_geometry(&doc, bytes)?;
    let mut geometry = GlbGeometry::default();
    let mut nodes = Vec::new();
    let mut meshes = Vec::new();
    for (i, part) in parts.iter().enumerate() {
        let indices: Vec<u32> = part
            .indices
            .iter()
            .map(|&n| u32::try_from(n))
            .collect::<Result<_, _>>()
            .map_err(|e| error("invalid_fixture_geometry", e))?;
        let mut primitive = geometry.primitive(&part.positions, None, &indices);
        primitive["material"] = json!(0);
        nodes.push(json!({"name":part.name,"mesh":i}));
        meshes.push(json!({"name":part.name,"primitives":[primitive]}));
    }
    let glb = geometry.finish(json!({
        "asset":{"version":"2.0"}, "scene":0,
        "scenes":[{"nodes":(0..nodes.len()).collect::<Vec<_>>()}],
        "nodes":nodes,"meshes":meshes,
        "materials":[{
            "name":"Neutral gray","doubleSided":true,"alphaMode":"OPAQUE",
            "pbrMetallicRoughness":{"baseColorFactor":[0.5,0.5,0.5,1.0],"metallicFactor":0.0,"roughnessFactor":1.0}
        }]
    }))?;
    let receipt = json!({
        "schema_version":1,"status":"exported","profile":doc.profile.id,
        "document_revision":doc.revision,"work_sha256":sha(raw.as_bytes()),
        "asset_sha256":{doc.profile.asset_path.clone():asset_sha},
        "parameters":doc.character.parameters,"glb_sha256":sha(&glb),
        "parts":parts.len(),"vertices":parts.iter().map(|p| p.positions.len()).sum::<usize>(),
        "triangles":parts.iter().map(|p| p.indices.len()/3).sum::<usize>(),
        "coordinate_system":"evaluated_world_metres_right_handed_y_up_original_ccw_identity_nodes",
        "timeline":"empty","seconds":0,"material":"neutral_gray"
    });
    publish_fixture_glb(output, &glb)?;
    respond(json!({"status":"exported","output":output,"receipt":receipt}))
}
