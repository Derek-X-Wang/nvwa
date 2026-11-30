use super::{
    B1DisplaySubdivisionStatus, EditorState, Playback, PublishedSurface,
    foot_clearance::published_body, published_motion_frame, published_surface,
    sole_measurement::measure_published,
};
use bevy::{math::DVec3, prelude::*};
use nvwa_core::{B1_CHARACTER_PROFILE_ID, B1_V2_ASSET_ID, reference_motion::REFERENCE_CLIP_ID};

/// Level 0 body and garment geometry at one published reference-motion frame.
#[derive(Debug, Clone, Copy)]
pub struct B1DoorMeasurement {
    /// Highest Y in the closed door footprint, or None if no triangle intersects it.
    pub surface_top_y_m: Option<f64>,
    /// Anatomical sole centroids in stage XYZ metres, left then right.
    pub sole_centers_m: [[f64; 3]; 2],
    /// Lowest anchored sole vertex Y in stage metres, left then right.
    pub sole_min_y_m: [f64; 2],
}

/// Measure the published B1 V2 editable reference frame with no renderer.
/// X and Z bounds are finite, increasing pairs in stage metres.
pub fn b1_door_measurement(
    world: &World,
    x_bounds: [f64; 2],
    z_bounds: [f64; 2],
) -> Result<B1DoorMeasurement, String> {
    let footprint = Footprint::new(x_bounds, z_bounds)?;
    if world
        .get_resource::<B1DisplaySubdivisionStatus>()
        .is_some_and(|display| display.active)
    {
        return Err("B1 door measurement requires the Level 0 display".into());
    }
    let (active, doc, sample, binding) = published_motion_frame(world)?;
    if doc.profile.id != B1_CHARACTER_PROFILE_ID
        || active.selection.base.asset_id() != B1_V2_ASSET_ID
        || doc.reference_motion.is_none()
        || sample.clip_id != REFERENCE_CLIP_ID
        || sample.reference_pose.is_none()
    {
        return Err("B1 door measurement requires an authored B1 V2 reference motion".into());
    }
    if world.resource::<EditorState>().pending_open.is_some() {
        return Err("B1 door measurement requires a settled Work".into());
    }
    if let Some(error) = &world.resource::<Playback>().error {
        return Err(error.clone());
    }
    if active.parts[0].name != "body"
        || active.parts[1].name != "garment"
        || active
            .displays
            .iter()
            .any(|entity| world.get::<Visibility>(*entity) == Some(&Visibility::Hidden))
    {
        return Err("B1 door measurement requires visible body and garment displays".into());
    }
    let body = published_body(world, active, binding)?;
    let garment = published_surface(world, active, binding, 1)?;
    let body_top = footprint.surface_top(&body.surface)?;
    let garment_top = footprint.surface_top(&garment)?;
    let soles = measure_published(world, &body)?;
    Ok(B1DoorMeasurement {
        surface_top_y_m: body_top.into_iter().chain(garment_top).reduce(f64::max),
        sole_centers_m: soles.map(|sole| sole.centroid_metres),
        sole_min_y_m: soles.map(|sole| sole.sole_clearance_metres),
    })
}

struct Footprint {
    x: [f64; 2],
    z: [f64; 2],
}

impl Footprint {
    fn new(x: [f64; 2], z: [f64; 2]) -> Result<Self, String> {
        for bounds in [x, z] {
            if !bounds.iter().all(|value| value.is_finite()) || bounds[0] >= bounds[1] {
                return Err("Door X and Z bounds must be finite and strictly increasing".into());
            }
        }
        Ok(Self { x, z })
    }

    fn surface_top(&self, surface: &PublishedSurface<'_>) -> Result<Option<f64>, String> {
        let (triangles, remainder) = surface.indices.as_chunks::<3>();
        if triangles.is_empty() || !remainder.is_empty() {
            return Err("B1 door surface lacks a complete triangle list".into());
        }
        let points = surface
            .positions
            .iter()
            .map(|position| {
                let stage = surface
                    .transform
                    .transform_point3(Vec3::from_array(*position));
                stage
                    .is_finite()
                    .then(|| stage.as_dvec3())
                    .ok_or("B1 door surface has a nonfinite stage vertex")
            })
            .collect::<Result<Vec<_>, _>>()?;

        let mut top = f64::NEG_INFINITY;
        let mut polygon = Vec::with_capacity(7);
        let mut scratch = Vec::with_capacity(7);
        for &[a, b, c] in triangles {
            let point = |index| {
                points
                    .get(index)
                    .copied()
                    .ok_or("B1 door triangle index is out of bounds")
            };
            let (a, b, c) = (point(a)?, point(b)?, point(c)?);
            let min = a.min(b).min(c);
            let max = a.max(b).max(c);
            if max.y <= top
                || max.x < self.x[0]
                || min.x > self.x[1]
                || max.z < self.z[0]
                || min.z > self.z[1]
            {
                continue;
            }
            polygon.clear();
            polygon.extend([a, b, c]);
            for (axis, [lower, upper]) in [(0, self.x), (2, self.z)] {
                clip_polygon(&polygon, &mut scratch, axis, lower, true);
                clip_polygon(&scratch, &mut polygon, axis, upper, false);
            }
            for vertex in &polygon {
                top = top.max(vertex.y);
            }
        }
        Ok(top.is_finite().then_some(top))
    }
}

// Clip against one closed, axis-aligned half-plane and interpolate stage height
// at every crossing. Successive clips can create a vertex inside the triangle.
fn clip_polygon(
    polygon: &[DVec3],
    output: &mut Vec<DVec3>,
    axis: usize,
    bound: f64,
    keep_above: bool,
) {
    output.clear();
    let Some(&last) = polygon.last() else {
        return;
    };
    let inside = |point: DVec3| {
        if keep_above {
            point[axis] >= bound
        } else {
            point[axis] <= bound
        }
    };
    let mut prior = last;
    let mut prior_inside = inside(prior);
    for &point in polygon {
        let point_inside = inside(point);
        if prior_inside != point_inside {
            let amount = (bound - prior[axis]) / (point[axis] - prior[axis]);
            let mut crossing = prior + amount * (point - prior);
            crossing[axis] = bound;
            output.push(crossing);
        }
        if point_inside {
            output.push(point);
        }
        prior = point;
        prior_inside = point_inside;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn measure_triangle(points: &[[f32; 3]; 3], x: [f64; 2], z: [f64; 2]) -> Option<f64> {
        let surface = PublishedSurface {
            positions: points,
            indices: &[0, 1, 2],
            transform: Mat4::IDENTITY,
        };
        Footprint::new(x, z).unwrap().surface_top(&surface).unwrap()
    }

    #[test]
    fn finds_lintel_maximum_in_the_triangle_interior() {
        let triangle = [[-1.0, 0.0, -1.0], [1.0, 0.0, -1.0], [0.0, 1.0, 1.0]];
        let top = measure_triangle(&triangle, [-0.05, 0.05], [0.0, 0.2]).unwrap();
        assert!((top - 0.6).abs() < 1e-12);
    }

    #[test]
    fn finds_lintel_maximum_on_a_clipped_triangle_edge() {
        let triangle = [[-1.0, 0.0, 0.0], [1.0, 2.0, 0.0], [-1.0, 0.0, 2.0]];
        assert_eq!(
            measure_triangle(&triangle, [-0.5, 0.5], [0.75, 1.75]),
            Some(1.25)
        );
    }

    #[test]
    fn counts_a_triangle_touching_only_the_lintel_corner() {
        let triangle = [[0.0, -1.0, 0.0], [-1.0, -2.0, 0.0], [0.0, -2.0, -1.0]];
        assert_eq!(
            measure_triangle(&triangle, [0.0, 1.0], [0.0, 1.0]),
            Some(-1.0)
        );
    }

    #[test]
    fn reports_empty_footprint_when_only_triangle_bounds_overlap() {
        let triangle = [[-1.0, 0.0, 0.0], [1.0, 2.0, 0.0], [-1.0, 0.0, 2.0]];
        assert_eq!(
            measure_triangle(&triangle, [0.75, 1.25], [0.75, 1.25]),
            None
        );
    }
}
