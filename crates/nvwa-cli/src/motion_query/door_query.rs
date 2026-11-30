//! Observe a saved reference motion against a rectangular doorway footprint.
use super::{BELOW_CM, NEAR_CM, headless_app, seek, work_seconds};
use crate::{
    DOOR_QUERY_MAX_SAMPLES, DOOR_QUERY_MAX_SUPPORT_WINDOWS_PER_SOLE, DOOR_QUERY_MIN_STEP_S,
    DOOR_QUERY_USAGE, read, supports_door_query,
};
use nvwa_core::{CoreError, SceneDocument, appearance_sha256};
use nvwa_runtime::{B1DoorMeasurement, b1_door_measurement};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Passage {
    x_m: [f64; 2],
    z_m: [f64; 2],
    underside_y_m: f64,
    step_s: f64,
    support_s: Support,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Support {
    left: Vec<[f64; 2]>,
    right: Vec<[f64; 2]>,
}

fn invalid(message: impl Into<String>) -> CoreError {
    CoreError::new("invalid_door_passage", message)
}

impl Passage {
    fn from_json(raw: &str, duration_s: f64) -> Result<Self, CoreError> {
        // Serde structs also accept positional arrays. Require JSON objects;
        // typed decoding from the original bytes rejects duplicate fields.
        let shape: Value = serde_json::from_str(raw).map_err(|e| invalid(e.to_string()))?;
        if !shape.is_object() || !shape["support_s"].is_object() {
            return Err(invalid("Passage and support_s must be JSON objects"));
        }
        let passage: Self = serde_json::from_str(raw).map_err(|e| invalid(e.to_string()))?;
        for (axis, [lo, hi]) in [("x_m", passage.x_m), ("z_m", passage.z_m)] {
            if !lo.is_finite() || !hi.is_finite() || lo >= hi {
                return Err(invalid(format!(
                    "{axis} must contain finite increasing bounds"
                )));
            }
        }
        if passage.underside_y_m <= 0.0 || !(passage.underside_y_m * 100.0).is_finite() {
            return Err(invalid(
                "underside_y_m must be positive and finite in stage centimetres",
            ));
        }
        if !passage.step_s.is_finite() || passage.step_s < DOOR_QUERY_MIN_STEP_S {
            return Err(invalid(format!(
                "step_s must be at least {DOOR_QUERY_MIN_STEP_S}"
            )));
        }
        for (side, windows) in passage.support_windows() {
            if windows.len() > DOOR_QUERY_MAX_SUPPORT_WINDOWS_PER_SOLE {
                return Err(invalid(format!(
                    "support_s.{side} allows up to {DOOR_QUERY_MAX_SUPPORT_WINDOWS_PER_SOLE} windows"
                )));
            }
            let mut previous_end = 0.0;
            for &[start, end] in windows {
                if !start.is_finite()
                    || !end.is_finite()
                    || start >= end
                    || start < previous_end
                    || end > duration_s
                {
                    return Err(invalid(format!(
                        "support_s.{side} must contain ordered, nonoverlapping windows with 0 <= start < end <= {duration_s}"
                    )));
                }
                previous_end = end;
            }
        }
        Ok(passage)
    }

    fn support_windows(&self) -> [(&'static str, &[[f64; 2]]); 2] {
        [
            ("left", &self.support_s.left),
            ("right", &self.support_s.right),
        ]
    }
}

fn sample_times(duration: f32, step: f64) -> Result<Vec<f32>, CoreError> {
    let mut times = Vec::new();
    for index in 0..DOOR_QUERY_MAX_SAMPLES {
        let time = (f64::from(index) * step) as f32;
        if time >= duration {
            times.push(duration);
            return Ok(times);
        }
        times.push(time);
    }
    Err(CoreError::new(
        "door_query_range",
        format!(
            "At most {DOOR_QUERY_MAX_SAMPLES} samples including the Work endpoint; increase step_s"
        ),
    ))
}

struct Frame {
    seconds: f32,
    clearance_cm: Option<f64>,
    measurement: B1DoorMeasurement,
}

impl Frame {
    fn floor_cm(&self, side: usize) -> f64 {
        self.measurement.sole_min_y_m[side] * 100.0
    }

    fn collides(&self) -> bool {
        self.clearance_cm.is_some_and(|gap| gap <= 0.0)
    }

    fn value(&self) -> Value {
        json!({
            "t_s": work_seconds(self.seconds),
            "surface_top_y_m": self.measurement.surface_top_y_m,
            "clearance_cm": self.clearance_cm,
            "sole_centers_m": {"left":self.measurement.sole_centers_m[0], "right":self.measurement.sole_centers_m[1]},
            "sole_floor_cm": {"left":self.floor_cm(0), "right":self.floor_cm(1)},
        })
    }
}

fn sampled_runs(frames: &[Frame], is_match: impl Fn(&Frame) -> bool) -> Vec<[f64; 2]> {
    let mut runs = Vec::new();
    let mut start = None;
    for (index, frame) in frames.iter().enumerate() {
        if is_match(frame) {
            start.get_or_insert(frame.seconds);
        } else if let Some(first) = start.take() {
            runs.push([first, frames[index - 1].seconds].map(work_seconds));
        }
    }
    if let (Some(first), Some(last)) = (start, frames.last()) {
        runs.push([first, last.seconds].map(work_seconds));
    }
    runs
}

fn floor_extrema(frames: &[Frame], side: usize) -> Value {
    let height_order = |a: &&Frame, b: &&Frame| a.floor_cm(side).total_cmp(&b.floor_cm(side));
    let Some(min) = frames.iter().min_by(height_order) else {
        return Value::Null;
    };
    let max = frames.iter().max_by(height_order).expect("nonempty window");
    json!({
        "min_cm": min.floor_cm(side), "min_at_s": work_seconds(min.seconds),
        "max_cm": max.floor_cm(side), "max_at_s": work_seconds(max.seconds),
    })
}

fn max_horizontal_distance(frames: &[Frame], side: usize) -> Option<(f64, [f64; 2])> {
    let mut farthest = None;
    for (index, a) in frames.iter().enumerate() {
        let [ax, _, az] = a.measurement.sole_centers_m[side];
        for b in &frames[index + 1..] {
            let [bx, _, bz] = b.measurement.sole_centers_m[side];
            let squared = (bx - ax).powi(2) + (bz - az).powi(2);
            if farthest.is_none_or(|(best, _)| squared > best) {
                farthest = Some((squared, [a.seconds, b.seconds]));
            }
        }
    }
    farthest.map(|(squared, seconds)| (squared.sqrt() * 100.0, seconds.map(work_seconds)))
}

fn support_window(frames: &[Frame], side: usize, [start, end]: [f64; 2]) -> Value {
    // Authored window boundaries and runtime seeks use the same time precision.
    let first = frames.partition_point(|frame| frame.seconds < start as f32);
    let after = frames.partition_point(|frame| frame.seconds <= end as f32);
    let samples = &frames[first..after];
    let coverage = match samples.len() {
        0 => "unseen",
        1 => "undersampled",
        _ => "sampled",
    };
    let distance = max_horizontal_distance(samples, side);
    json!({
        "window_s": [start, end],
        "coverage": coverage,
        "sample_count": samples.len(),
        "sample_span_s": samples.first().zip(samples.last()).map(|(a,b)| [a.seconds,b.seconds].map(work_seconds)),
        "max_horizontal_pairwise_cm": distance.map(|(cm, _)| cm),
        "max_horizontal_pairwise_at_s": distance.map(|(_, times)| times),
        "floor": floor_extrema(samples, side),
        "below_floor_s": sampled_runs(samples, |frame| frame.floor_cm(side) < BELOW_CM),
        "above_near_floor_s": sampled_runs(samples, |frame| frame.floor_cm(side) > NEAR_CM),
    })
}

fn clearance_summary(frames: &[Frame]) -> Value {
    let occupied = frames
        .iter()
        .filter(|frame| frame.clearance_cm.is_some())
        .count();
    let worst = frames
        .iter()
        .filter_map(|frame| frame.clearance_cm.map(|gap| (gap, frame.seconds)))
        .min_by(|(a, _), (b, _)| a.total_cmp(b));
    let collisions = sampled_runs(frames, Frame::collides);
    let status = if occupied == 0 {
        "no_occupancy_sampled"
    } else if collisions.is_empty() {
        "clear_at_samples"
    } else {
        "collision_sampled"
    };
    json!({
        "status": status,
        "occupied_sample_count": occupied,
        "worst_clearance_cm": worst.map(|(gap,_)| gap),
        "worst_at_s": worst.map(|(_,time)| work_seconds(time)),
        "minimum_extra_lowering_cm": worst.map(|(gap,_)| (-gap).max(0.0)),
        "collision_s": collisions,
    })
}

pub(crate) fn run(args: &[String]) -> Result<Value, CoreError> {
    let usage = || CoreError::new("usage", DOOR_QUERY_USAGE);
    let ([work_path, assets, passage_path], extra) =
        args.split_first_chunk::<3>().ok_or_else(usage)?;
    let expand = match extra {
        [] => false,
        [flag] if flag == "--samples" => true,
        _ => return Err(usage()),
    };

    let raw_work = read(Path::new(work_path))?;
    let work = SceneDocument::from_json(&raw_work)?;
    if !supports_door_query(&work) {
        return Err(CoreError::new(
            "door_query_unsupported_work",
            "Door query requires a saved B1 V2 reference motion at a stage presentation scale of 0.001 through 100",
        ));
    }
    let duration = work.timeline_duration_seconds();
    let revision = work.revision;
    let raw_passage = read(Path::new(passage_path))?;
    let passage = Passage::from_json(&raw_passage, work_seconds(duration))?;
    let times = sample_times(duration, passage.step_s)?;

    let failure = |message| CoreError::new("door_query_failed", message);
    let mut app = headless_app(assets, work).map_err(failure)?;
    let mut frames = Vec::with_capacity(times.len());
    for seconds in times {
        let world = seek(&mut app, seconds).map_err(failure)?;
        let measurement = b1_door_measurement(world, passage.x_m, passage.z_m)
            .map_err(|message| failure(format!("At {}s: {message}", work_seconds(seconds))))?;
        let clearance_cm = measurement
            .surface_top_y_m
            .map(|top| (passage.underside_y_m - top) * 100.0);
        frames.push(Frame {
            seconds,
            clearance_cm,
            measurement,
        });
    }

    let mut soles = serde_json::Map::new();
    for (side, (name, windows)) in passage.support_windows().into_iter().enumerate() {
        soles.insert(name.into(), json!({
            "floor": floor_extrema(&frames, side),
            "below_floor_s": sampled_runs(&frames, |frame| frame.floor_cm(side) < BELOW_CM),
            "support_windows": windows.iter().map(|&window| support_window(&frames, side, window)).collect::<Vec<_>>(),
        }));
    }
    let mut result = json!({
        "schema_version": 1,
        "work": {"revision":revision, "sha256":appearance_sha256(raw_work.as_bytes())},
        "passage": {"sha256":appearance_sha256(raw_passage.as_bytes()),
                    "x_m":passage.x_m, "z_m":passage.z_m, "underside_y_m":passage.underside_y_m},
        "space": "stage_world_xyz",
        "surface": "published_level_0_body_and_garment_triangles",
        "floor_y_m": 0,
        "sampling": {"start_s":0, "end_s":work_seconds(duration), "step_s":passage.step_s,
                     "count":frames.len(), "runtime_time_precision":"f32_seconds",
                     "intervals":"inclusive first and last matching sample in each run",
                     "method":"regular grid with exact Work endpoint; authored interpolation sampled only at these times"},
        "clearance": clearance_summary(&frames),
        "sole_floor_thresholds_cm": {"below_floor":BELOW_CM, "near_floor_max":NEAR_CM},
        "soles": soles,
        "scope": "sampled stage geometry; lowering is a geometric deficit; between-sample events, visual fit and physical contact are unmeasured",
    });
    if expand {
        result["samples"] = json!(frames.iter().map(Frame::value).collect::<Vec<_>>());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID_PASSAGE: &str = r#"{
        "x_m": [-0.5, 0.5], "z_m": [0.3, 0.5], "underside_y_m": 1.5,
        "step_s": 0.01, "support_s": {"left": [[0.1, 0.2]], "right": [[0.15, 0.3]]}
    }"#;

    #[test]
    fn rejects_invalid_passage_bounds_schema_and_support_windows() {
        assert!(Passage::from_json(VALID_PASSAGE, 5.0).is_ok());
        for (old, new) in [
            ("[-0.5, 0.5]", "[0.5, -0.5]"),
            ("[0.3, 0.5]", "[0.3, 0.3]"),
            ("\"underside_y_m\": 1.5", "\"underside_y_m\": 0"),
            ("\"step_s\": 0.01", "\"step_s\": 0"),
            ("\"step_s\": 0.01", "\"step_s\": 0.01, \"step_s\": 0.01"),
            ("\"step_s\": 0.01", "\"step_s\": 0.01, \"unrecognized\": 0"),
            (
                "\"left\": [[0.1, 0.2]]",
                "\"left\": [], \"left\": [[0.1, 0.2]]",
            ),
            ("\"right\": [[0.15, 0.3]]", "\"right\": [], \"middle\": []"),
            (
                "{\"left\": [[0.1, 0.2]], \"right\": [[0.15, 0.3]]}",
                "[[], []]",
            ),
            ("[[0.1, 0.2]]", "[[0.1, 0.2], [0.19, 0.3]]"),
            ("[[0.1, 0.2]]", "[[0.1, 0.1]]"),
            ("[[0.1, 0.2]]", "[[-0.1, 0.2]]"),
            ("[[0.1, 0.2]]", "[[0.1, 5.1]]"),
        ] {
            let invalid_input = VALID_PASSAGE.replace(old, new);
            assert_ne!(invalid_input, VALID_PASSAGE);
            assert!(Passage::from_json(&invalid_input, 5.0).is_err(), "{new}");
        }
        let too_many = (0..=DOOR_QUERY_MAX_SUPPORT_WINDOWS_PER_SOLE)
            .map(|index| [index as f64 / 100.0, (index as f64 + 0.5) / 100.0])
            .collect::<Vec<_>>();
        let input = VALID_PASSAGE.replace("[[0.1, 0.2]]", &json!(too_many).to_string());
        assert!(Passage::from_json(&input, 5.0).is_err());
    }

    #[test]
    fn samples_full_duration_with_endpoint_and_enforces_cap() {
        let times = sample_times(5.0, 0.01).unwrap();
        assert_eq!(times.len(), 501);
        assert_eq!(times[0], 0.0);
        assert_eq!(times[500], 5.0);
        assert_eq!(sample_times(3.2, 1.0).unwrap(), [0.0, 1.0, 2.0, 3.0, 3.2]);
        assert_eq!(sample_times(5.0, 0.005).unwrap().len(), 1001);
        assert!(sample_times(5.0, 0.001).is_err());
    }

    fn frame(seconds: f32, clearance_cm: Option<f64>, left_x_m: f64, left_floor_m: f64) -> Frame {
        Frame {
            seconds,
            clearance_cm,
            measurement: B1DoorMeasurement {
                surface_top_y_m: clearance_cm.map(|gap| 1.5 - gap / 100.0),
                sole_centers_m: [[left_x_m, 0.0, 0.0], [0.0; 3]],
                sole_min_y_m: [left_floor_m, 0.0],
            },
        }
    }

    #[test]
    fn keeps_disjoint_collisions_and_reports_unoccupied_separately() {
        let frames = [
            frame(0.0, None, 0.0, 0.0),
            frame(0.1, Some(-1.0), 0.0, 0.0),
            frame(0.2, Some(-2.0), 0.0, 0.0),
            frame(0.3, Some(0.1), 0.0, 0.0),
            frame(0.4, Some(0.0), 0.0, 0.0),
            frame(0.5, None, 0.0, 0.0),
        ];
        let summary = clearance_summary(&frames);
        assert_eq!(summary["collision_s"], json!([[0.1, 0.2], [0.4, 0.4]]));
        assert_eq!(summary["status"], "collision_sampled");
        assert_eq!(summary["worst_clearance_cm"], -2.0);
        assert_eq!(summary["worst_at_s"], 0.2);
        assert_eq!(summary["minimum_extra_lowering_cm"], 2.0);
        assert_eq!(summary["occupied_sample_count"], 4);
        let clear = clearance_summary(&frames[3..4]);
        assert_eq!(clear["status"], "clear_at_samples");
        assert_eq!(clear["minimum_extra_lowering_cm"], 0.0);
        let vacant = clearance_summary(&frames[..1]);
        assert_eq!(vacant["status"], "no_occupancy_sampled");
        assert_eq!(vacant["occupied_sample_count"], 0);
        assert!(vacant["worst_clearance_cm"].is_null());
        assert!(vacant["minimum_extra_lowering_cm"].is_null());
    }

    #[test]
    fn detects_interior_slip_and_floor_anomalies_when_support_endpoints_match() {
        let frames = [
            frame(0.0, None, 0.0, 0.0),
            frame(0.1, None, 0.125, -0.01),
            frame(0.2, None, -0.125, 0.01),
            frame(0.3, None, 0.0, 0.0),
        ];
        let left = support_window(&frames, 0, [0.0, 0.3]);
        assert_eq!(left["coverage"], "sampled");
        assert_eq!(left["sample_count"], 4);
        assert_eq!(left["max_horizontal_pairwise_cm"], 25.0);
        assert_eq!(left["max_horizontal_pairwise_at_s"], json!([0.1, 0.2]));
        assert_eq!(left["below_floor_s"], json!([[0.1, 0.1]]));
        assert_eq!(left["above_near_floor_s"], json!([[0.2, 0.2]]));
        let right = support_window(&frames, 1, [0.1, 0.3]);
        assert_eq!(right["max_horizontal_pairwise_cm"], 0.0);
        for (window, status) in [([0.11, 0.19], "unseen"), ([0.09, 0.11], "undersampled")] {
            let sparse = support_window(&frames, 0, window);
            assert_eq!(sparse["coverage"], status);
            assert!(sparse["max_horizontal_pairwise_cm"].is_null());
        }
    }
}
