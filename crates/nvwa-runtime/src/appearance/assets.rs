//! Immutable admitted asset set. No path execution, external resolution, or network access.
use bevy::{
    asset::RenderAssetUsages,
    image::{CompressedImageFormats, ImageSampler, ImageType},
    prelude::*,
    render::render_resource::TextureFormat,
};
use nvwa_core::{B1AppearanceManifest, B1AppearanceSet};
#[cfg(test)]
pub(super) const SKIN_PNG: &[u8] = include_bytes!(
    "../../../../assets/appearances/mpfb-b1-cc0-v1/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
);
const FIXED_V1: &[(&str, &[u8])] = &[
    (
        "SOURCE.json",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/SOURCE.json"),
    ),
    (
        "eyes/low-poly/low-poly.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/eyes/low-poly/low-poly.mhclo"
        ),
    ),
    (
        "eyes/low-poly/low-poly.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/eyes/low-poly/low-poly.obj"),
    ),
    (
        "eyes/materials/brown.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/eyes/materials/brown.mhmat"),
    ),
    (
        "eyes/materials/brown_eye.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/eyes/materials/brown_eye.png"
        ),
    ),
    (
        "hair/short04/short04.mhclo",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/hair/short04/short04.mhclo"),
    ),
    (
        "hair/short04/short04.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/hair/short04/short04.mhmat"),
    ),
    (
        "hair/short04/short04.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/hair/short04/short04.obj"),
    ),
    (
        "hair/short04/short04_diffuse.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/hair/short04/short04_diffuse.png"
        ),
    ),
    (
        "licenses/CC0-1.0.txt",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v1/licenses/CC0-1.0.txt"),
    ),
    (
        "provenance/selected-items.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/provenance/selected-items.json"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_caucasian_female2.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/skins/young_caucasian_female2/young_caucasian_female2.mhmat"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v1/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
        ),
    ),
];
const FIXED_V2: &[(&str, &[u8])] = &[
    (
        "SOURCE.json",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/SOURCE.json"),
    ),
    (
        "eyes/low-poly/low-poly.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/eyes/low-poly/low-poly.mhclo"
        ),
    ),
    (
        "eyes/low-poly/low-poly.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/eyes/low-poly/low-poly.obj"),
    ),
    (
        "eyes/materials/brown.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/eyes/materials/brown.mhmat"),
    ),
    (
        "eyes/materials/brown_eye.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/eyes/materials/brown_eye.png"
        ),
    ),
    (
        "hair/short04/short04.mhclo",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/hair/short04/short04.mhclo"),
    ),
    (
        "hair/short04/short04.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/hair/short04/short04.mhmat"),
    ),
    (
        "hair/short04/short04.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/hair/short04/short04.obj"),
    ),
    (
        "hair/short04/short04_diffuse.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/hair/short04/short04_diffuse.png"
        ),
    ),
    (
        "licenses/CC0-1.0.txt",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2/licenses/CC0-1.0.txt"),
    ),
    (
        "provenance/selected-items.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/provenance/selected-items.json"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_caucasian_female2.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/skins/young_caucasian_female2/young_caucasian_female2.mhmat"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
        ),
    ),
];
const FIXED_V2_SHORT01: &[(&str, &[u8])] = &[
    (
        "SOURCE.json",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/SOURCE.json"),
    ),
    (
        "eyes/low-poly/low-poly.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/eyes/low-poly/low-poly.mhclo"
        ),
    ),
    (
        "eyes/low-poly/low-poly.obj",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/eyes/low-poly/low-poly.obj"
        ),
    ),
    (
        "eyes/materials/brown.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/eyes/materials/brown.mhmat"
        ),
    ),
    (
        "eyes/materials/brown_eye.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/eyes/materials/brown_eye.png"
        ),
    ),
    (
        "hair/short01/short01.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/hair/short01/short01.mhclo"
        ),
    ),
    (
        "hair/short01/short01.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/hair/short01/short01.mhmat"
        ),
    ),
    (
        "hair/short01/short01.obj",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/hair/short01/short01.obj"
        ),
    ),
    (
        "hair/short01/short01_diffuse.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/hair/short01/short01_diffuse.png"
        ),
    ),
    (
        "licenses/CC0-1.0.txt",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/licenses/CC0-1.0.txt"
        ),
    ),
    (
        "provenance/makehuman_system_assets.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/provenance/makehuman_system_assets.json"
        ),
    ),
    (
        "provenance/selected-items.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/provenance/selected-items.json"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_caucasian_female2.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/skins/young_caucasian_female2/young_caucasian_female2.mhmat"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v2-short01-v1/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
        ),
    ),
];
const FIXED_V3: &[(&str, &[u8])] = &[
    (
        "SOURCE.json",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/SOURCE.json"),
    ),
    (
        "eyes/low-poly/low-poly.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/eyes/low-poly/low-poly.mhclo"
        ),
    ),
    (
        "eyes/low-poly/low-poly.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/eyes/low-poly/low-poly.obj"),
    ),
    (
        "eyes/materials/brown.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/eyes/materials/brown.mhmat"),
    ),
    (
        "eyes/materials/brown_eye.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/eyes/materials/brown_eye.png"
        ),
    ),
    (
        "hair/short04/short04.mhclo",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/hair/short04/short04.mhclo"),
    ),
    (
        "hair/short04/short04.mhmat",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/hair/short04/short04.mhmat"),
    ),
    (
        "hair/short04/short04.obj",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/hair/short04/short04.obj"),
    ),
    (
        "hair/short04/short04_diffuse.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/hair/short04/short04_diffuse.png"
        ),
    ),
    (
        "licenses/CC0-1.0.txt",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3/licenses/CC0-1.0.txt"),
    ),
    (
        "provenance/selected-items.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/provenance/selected-items.json"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_caucasian_female2.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/skins/young_caucasian_female2/young_caucasian_female2.mhmat"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
        ),
    ),
];
const FIXED_V3_SHORT01: &[(&str, &[u8])] = &[
    (
        "SOURCE.json",
        include_bytes!("../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/SOURCE.json"),
    ),
    (
        "eyes/low-poly/low-poly.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/eyes/low-poly/low-poly.mhclo"
        ),
    ),
    (
        "eyes/low-poly/low-poly.obj",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/eyes/low-poly/low-poly.obj"
        ),
    ),
    (
        "eyes/materials/brown.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/eyes/materials/brown.mhmat"
        ),
    ),
    (
        "eyes/materials/brown_eye.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/eyes/materials/brown_eye.png"
        ),
    ),
    (
        "hair/short01/short01.mhclo",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/hair/short01/short01.mhclo"
        ),
    ),
    (
        "hair/short01/short01.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/hair/short01/short01.mhmat"
        ),
    ),
    (
        "hair/short01/short01.obj",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/hair/short01/short01.obj"
        ),
    ),
    (
        "hair/short01/short01_diffuse.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/hair/short01/short01_diffuse.png"
        ),
    ),
    (
        "licenses/CC0-1.0.txt",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/licenses/CC0-1.0.txt"
        ),
    ),
    (
        "provenance/makehuman_system_assets.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/provenance/makehuman_system_assets.json"
        ),
    ),
    (
        "provenance/selected-items.json",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/provenance/selected-items.json"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_caucasian_female2.mhmat",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/skins/young_caucasian_female2/young_caucasian_female2.mhmat"
        ),
    ),
    (
        "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png",
        include_bytes!(
            "../../../../assets/appearances/mpfb-b1-cc0-v3-short01-v1/skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png"
        ),
    ),
];
pub(super) fn fixed(set: B1AppearanceSet) -> &'static [(&'static str, &'static [u8])] {
    match set {
        B1AppearanceSet::V1 => FIXED_V1,
        B1AppearanceSet::V2 => FIXED_V2,
        B1AppearanceSet::V2Short01 => FIXED_V2_SHORT01,
        B1AppearanceSet::V3 | B1AppearanceSet::V4 => FIXED_V3,
        B1AppearanceSet::V3Short01 | B1AppearanceSet::V4Short01 => FIXED_V3_SHORT01,
    }
}
pub(super) fn payload(set: B1AppearanceSet, path: &str) -> Result<&'static [u8], String> {
    fixed(set)
        .iter()
        .find(|(candidate, _)| *candidate == path)
        .map(|(_, bytes)| *bytes)
        .ok_or_else(|| format!("appearance: missing fixed payload {path}"))
}
pub(super) fn authenticate_file(
    set: B1AppearanceSet,
    path: &str,
    bytes: &[u8],
) -> Result<(), String> {
    B1AppearanceManifest::from_bytes_for(set, set.manifest_bytes())
        .and_then(|m| m.validate_file_bytes(path, bytes))
        .map_err(|e| e.to_string())
}
pub(super) fn authenticate(set: B1AppearanceSet) -> Result<(), String> {
    let manifest = B1AppearanceManifest::from_bytes_for(set, set.manifest_bytes())
        .map_err(|e| e.to_string())?;
    let fixed = fixed(set);
    if fixed
        .iter()
        .map(|(path, _)| *path)
        .ne(manifest.files.keys().map(String::as_str))
    {
        return Err("appearance: embedded payload coverage mismatch".into());
    }
    for (path, bytes) in fixed {
        manifest
            .validate_file_bytes(path, bytes)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
pub(super) fn decode(bytes: &[u8], size: u32) -> Result<Image, String> {
    let image = Image::from_buffer(
        bytes,
        ImageType::Extension("png"),
        CompressedImageFormats::NONE,
        true,
        ImageSampler::default(),
        RenderAssetUsages::default(),
    )
    .map_err(|e| format!("appearance PNG decode: {e}"))?;
    if image.width() != size
        || image.height() != size
        || image.texture_descriptor.format != TextureFormat::Rgba8UnormSrgb
        || image
            .data
            .as_ref()
            .is_none_or(|d| d.len() != size as usize * size as usize * 4)
    {
        return Err("appearance decoded sRGB RGBA image domain mismatch".into());
    }
    Ok(image)
}
/// Tint the two iris rings of the authenticated 1024 x 1024 brown-eye atlas in place.
/// The median sRGB tone (43.765) was measured over 49 < radius < 103 on this atlas.
/// The study stored mask and detail in two UNORM8 channels before mixing in linear light.
pub(super) fn tint_brown_iris(rgba: &mut [u8], color: [u8; 3]) {
    fn smooth(value: f64) -> f64 {
        let t = value.clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    }

    let linear: [f64; 256] = std::array::from_fn(|byte| {
        let value = byte as f64 / 255.0;
        if value <= 0.04045 {
            value / 12.92
        } else {
            ((value + 0.055) / 1.055).powf(2.4)
        }
    });
    let target = color.map(|c| linear[c as usize]);
    for (cx, cy) in [(298.4, 726.5), (724.1, 304.5)] {
        for y in cy as usize - 112..=cy as usize + 112 {
            for x in cx as usize - 112..=cx as usize + 112 {
                let radius = (x as f64 - cx).hypot(y as f64 - cy);
                if radius <= 40.0 || radius >= 112.0 {
                    continue;
                }
                let mask = smooth((radius - 40.0) / 7.0) * smooth((112.0 - radius) / 7.0);
                let mask = (mask * 255.0).round_ties_even() / 255.0;
                let offset = 4 * (1024 * y + x);
                let rgb = &mut rgba[offset..offset + 3];
                let tone =
                    0.55 * f64::from(rgb[0]) + 0.32 * f64::from(rgb[1]) + 0.13 * f64::from(rgb[2]);
                let detail = (tone / 43.765).powf(1.35).min(2.0);
                let detail = (detail * 127.5).round_ties_even() / 127.5;
                for (byte, target) in rgb.iter_mut().zip(target) {
                    let mixed = (1.0 - mask) * linear[*byte as usize] + mask * target * detail;
                    let srgb = if mixed <= 0.0031308 {
                        12.92 * mixed
                    } else {
                        1.055 * mixed.powf(1.0 / 2.4) - 0.055
                    };
                    *byte = (srgb * 255.0).round_ties_even() as u8;
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn iris_tint_preserves_alpha_pupils_and_sclera_byte_for_byte() {
        let bytes = payload(B1AppearanceSet::V4, "eyes/materials/brown_eye.png").unwrap();
        let original = decode(bytes, 1024).unwrap().data.unwrap();
        let mut tinted = original.clone();
        tint_brown_iris(&mut tinted, [118, 128, 67]);
        let mut changed = [0; 2];
        for (i, (source, output)) in original
            .chunks_exact(4)
            .zip(tinted.chunks_exact(4))
            .enumerate()
        {
            assert_eq!(source[3], output[3], "changed alpha at {i}");
            let (x, y) = ((i % 1024) as f64, (i / 1024) as f64);
            let left = (x - 298.4).hypot(y - 726.5);
            let right = (x - 724.1).hypot(y - 304.5);
            let radius = left.min(right);
            if radius <= 40.0 || radius >= 112.0 {
                assert_eq!(source, output, "changed pupil or sclera at {i}");
            } else if source != output {
                changed[usize::from(right < left)] += 1;
            }
        }
        assert!(changed.iter().all(|count| *count > 0));
    }
    #[test]
    fn every_fixed_byte_is_authenticated() {
        for set in [
            B1AppearanceSet::V1,
            B1AppearanceSet::V2,
            B1AppearanceSet::V2Short01,
        ] {
            authenticate(set).unwrap();
            assert_eq!(
                fixed(set).len(),
                if set == B1AppearanceSet::V2Short01 {
                    14
                } else {
                    13
                }
            );
            for (path, bytes) in fixed(set) {
                let mut bad = bytes.to_vec();
                bad[0] ^= 1;
                assert!(authenticate_file(set, path, &bad).is_err(), "{path}");
                assert!(
                    authenticate_file(set, path, &bytes[..bytes.len() - 1]).is_err(),
                    "{path}"
                );
            }
            assert!(authenticate_file(set, "../arbitrary", b"x").is_err());
        }
    }
}

#[cfg(test)]
mod contour_tests {
    use super::*;
    #[test]
    fn contour_fixed_payloads_use_exact_new_bindings_and_authenticate_every_byte() {
        for (set, old) in [
            (B1AppearanceSet::V3, B1AppearanceSet::V2),
            (B1AppearanceSet::V3Short01, B1AppearanceSet::V2Short01),
        ] {
            authenticate(set).unwrap();
            assert_eq!(fixed(set), fixed(old));
            for (path, bytes) in fixed(set) {
                let mut bad = bytes.to_vec();
                bad[0] ^= 1;
                assert!(authenticate_file(set, path, &bad).is_err());
                assert!(authenticate_file(set, path, &bytes[..bytes.len() - 1]).is_err());
            }
        }
    }
}
