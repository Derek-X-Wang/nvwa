//! Optional eyebrow001 on the standard V4 appearance. All geometry is in the
//! character's fitted rest space (Y up, +Z toward the front of the face).
use crate::b1::AppearanceFit;
use bevy::math::{DVec2, DVec3};

pub(super) fn files() -> Result<(&'static str, &'static str, &'static [u8]), String> {
    macro_rules! verified {
        ($file:literal) => {{
            const PATH: &str = concat!("appearances/eyebrow001/", $file);
            let bytes =
                include_bytes!(concat!("../../../../assets/appearances/eyebrow001/", $file));
            if !nvwa_core::verify_b1_eyebrow_file(PATH, bytes) {
                return Err(format!("appearance: invalid eyebrow001 asset {PATH}"));
            }
            bytes
        }};
    }
    let map = std::str::from_utf8(verified!("eyebrow001.mhclo")).map_err(|e| e.to_string())?;
    let obj = std::str::from_utf8(verified!("eyebrow001.obj")).map_err(|e| e.to_string())?;
    verified!("eyebrow001.mhmat");
    Ok((map, obj, verified!("eyebrow001.png")))
}

/// Intersection with the frontmost visible skin triangle at this (x, y).
fn skin_depth(triangles: &[[DVec3; 3]], xy: DVec2) -> Result<f64, String> {
    triangles
        .iter()
        .filter_map(|&[a, b, c]| {
            let ab = b - a;
            let ac = c - a;
            let offset = xy - a.truncate();
            let det = ab.truncate().perp_dot(ac.truncate());
            if det.abs() < 1e-16 {
                return None;
            }
            let u = offset.perp_dot(ac.truncate()) / det;
            let v = ab.truncate().perp_dot(offset) / det;
            (u >= -1e-9 && v >= -1e-9 && u + v <= 1. + 1e-9).then_some(a.z + u * ab.z + v * ac.z)
        })
        .reduce(f64::max)
        .ok_or_else(|| "appearance: eyebrow sample missed the fitted skin".into())
}

pub(super) fn shape(rest: &mut [[f64; 3]], fit: &AppearanceFit, amount: u8) -> Result<(), String> {
    if amount == 0 {
        return Ok(());
    }
    let (mut inner, mut outer) = (f64::INFINITY, 0.0_f64);
    let (mut bottom, mut top) = (f64::INFINITY, f64::NEG_INFINITY);
    for &[x, y, _] in rest.iter() {
        inner = inner.min(x.abs());
        outer = outer.max(x.abs());
        bottom = bottom.min(y);
        top = top.max(y);
    }
    if inner >= outer {
        return Err("appearance: invalid fitted eyebrow span".into());
    }
    // Only triangles in the brows' vertical band can contribute. The authored
    // key moves less than 4 mm down or 7 mm up. Exclude garment and helpers
    // through the actual displayed body's triangle indices.
    let triangles: Vec<_> = fit
        .visible_indices
        .chunks_exact(3)
        .filter_map(|face| {
            let triangle =
                [face[0], face[1], face[2]].map(|i| DVec3::from_array(fit.rest[i].map(f64::from)));
            (!triangle.iter().all(|p| p.y < bottom - 0.004)
                && !triangle.iter().all(|p| p.y > top + 0.007))
            .then_some(triangle)
        })
        .collect();
    let fraction = f64::from(amount) / 100.;
    for p in rest {
        let u = (p[0].abs() - inner) / (outer - inner);
        let dy =
            -0.0013 * (1. - u) - 0.0026 * (std::f64::consts::PI * u).sin().powi(2) + 0.0061 * u * u;
        let xy = DVec2::new(p[0], p[1]);
        // Interpolate the authored endpoint exactly like a Blender shape key.
        let dz = skin_depth(&triangles, xy + DVec2::Y * dy)? - skin_depth(&triangles, xy)?;
        p[1] += fraction * dy;
        p[2] += fraction * dz;
    }
    Ok(())
}

/// Mix the source RGB with the judged cool gray in linear light. Keep texture
/// alpha continuous and byte-identical, including at both endpoints.
pub(super) fn tint(rgba: &mut [u8], amount: u8) {
    if amount == 0 {
        return;
    }
    let mix = 0.17 * f64::from(amount) / 100.;
    let channels: [[u8; 256]; 3] = [0.58, 0.62, 0.68].map(|gray| {
        std::array::from_fn(|byte| {
            let s = byte as f64 / 255.;
            let linear = if s <= 0.04045 {
                s / 12.92
            } else {
                ((s + 0.055) / 1.055).powf(2.4)
            };
            let result = linear * (1. - mix) + gray * mix;
            let srgb = if result <= 0.0031308 {
                12.92 * result
            } else {
                1.055 * result.powf(1. / 2.4) - 0.055
            };
            (srgb * 255.).round() as u8
        })
    });
    for pixel in rgba.chunks_exact_mut(4) {
        for (byte, channel) in pixel[..3].iter_mut().zip(&channels) {
            *byte = channel[*byte as usize];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn straight_shape_follows_the_front_surface_and_interpolates_the_authored_key() {
        let fit = AppearanceFit {
            // Two overlapping surfaces with opposite slopes along Y.
            rest: vec![
                [-1., 0., 0.],
                [1., 0., 0.],
                [0., 1., -0.5],
                [-1., 0., 1.],
                [1., 0., 1.],
                [0., 1., 1.25],
            ],
            visible_indices: vec![0, 1, 2, 3, 4, 5],
            source_ids: vec![],
            uv: vec![],
        };
        let rest = [
            [-0.05, 0.5, 1.127],
            [-0.03, 0.5, 1.127],
            [-0.01, 0.5, 1.127],
            [0.01, 0.5, 1.127],
            [0.03, 0.5, 1.127],
            [0.05, 0.5, 1.127],
        ];
        // At u = 0, 1/2, 1 the full key moves by -1.3, -1.725, +6.1 mm.
        let heights = [0.0061, -0.001725, -0.0013, -0.0013, -0.001725, 0.0061];
        for amount in [0, 50, 100] {
            let mut adjusted = rest;
            shape(&mut adjusted, &fit, amount).unwrap();
            for ((point, start), dy) in adjusted.iter().zip(&rest).zip(heights) {
                let dy = dy * f64::from(amount) / 100.;
                assert_eq!(point[0], start[0]);
                assert!((point[1] - start[1] - dy).abs() < 1e-12);
                assert!((point[2] - start[2] - 0.25 * dy).abs() < 1e-12);
            }
        }
    }
}
