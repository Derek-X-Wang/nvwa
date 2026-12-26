mod contact;
mod math;
mod metrics;
mod snapshot;
mod solver;

use metrics::measure;
use solver::{H, Mode, SUBSTEPS, Scene};
use std::fs::OpenOptions;
use std::io::{BufWriter, Write};
use std::time::{Duration, Instant};

const HEADER: &str = "frame,time_s,body,growth_scale,volume_m3,target_m3,volume_error,min_elastic_j,compression,bulge_y,bulge_z,penetration_m,patch_m2,closest_sample_gap_m,inside_samples,crossing_pairs,inverted_tets,rest_displacement_p95_mm,rest_displacement_max_mm,interface_angle_p95_deg,interface_angle_max_deg,rim_angle_p95_deg,rim_angle_max_deg,other_angle_p95_deg,other_angle_max_deg";
const USAGE: &str = "usage: nvwa-s939-soft-xpbd growth|zero-growth|press [--snapshot PATH | --witness] | rest PATH | measure PATH";

fn save(scene: &Scene, path: &str) -> Result<(), Box<dyn std::error::Error>> {
    let file = OpenOptions::new().write(true).create_new(true).open(path)?;
    snapshot::write(scene, BufWriter::new(file))?;
    Ok(())
}

fn print_measurements(
    out: &mut impl Write,
    scene: &Scene,
    measured: &[metrics::BodyMetrics; 2],
) -> std::io::Result<()> {
    for (index, m) in measured.iter().enumerate() {
        write!(
            out,
            "{},{:.17e},{index}",
            scene.tick / SUBSTEPS,
            scene.tick as f64 * H
        )?;
        for value in [
            scene.scale(index, scene.tick),
            m.volume,
            m.target,
            m.volume_error,
            m.min_j,
            m.compression,
            m.bulge_y,
            m.bulge_z,
            m.penetration,
            m.patch,
            m.closest_sample_gap,
        ] {
            write!(out, ",{value:.17e}")?;
        }
        write!(
            out,
            ",{},{},{},{:.17e},{:.17e}",
            m.inside_samples,
            m.crossing_pairs,
            m.inverted_tets,
            m.recovery_p95_mm,
            m.recovery_max_mm
        )?;
        for region in 0..3 {
            write!(
                out,
                ",{:.17e},{:.17e}",
                m.face_angle_p95_deg[region], m.face_angle_max_deg[region]
            )?;
        }
        writeln!(out)?;
    }
    Ok(())
}

// A numeric coordinate witness in stderr, with no mesh files or artifacts.
// The canonical topology is reproducible from the published scene contract.
fn witness(scene: &Scene) {
    let (count, first) = metrics::crossing_witnesses(scene);
    eprintln!(
        "CROSSING {} {} pairs={count} first={first:?}",
        scene.mode.name(),
        scene.tick / SUBSTEPS
    );
    for (index, body) in scene.bodies.iter().enumerate() {
        for id in body.nodes.clone() {
            let math::V(x, y, z) = scene.nodes[id].x;
            eprintln!(
                "WITNESS {} {} {} {} {x:.17e} {y:.17e} {z:.17e}",
                scene.mode.name(),
                scene.tick / SUBSTEPS,
                index,
                id - body.nodes.start
            );
        }
    }
}

fn simulate(
    mode: Mode,
    output: Option<&str>,
    emit_witness: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut scene = Scene::new(mode);
    let frames = mode.frames();
    let mut solver_time = [Duration::ZERO; 5];
    let mut phase_frames = [0; 5];
    let mut metrics_time = Duration::ZERO;
    let mut worst_penetration: f64 = 0.0;
    let mut worst_volume_error: f64 = 0.0;
    let mut minimum_j = f64::INFINITY;
    let mut maximum_crossings = 0;
    let mut stdout = std::io::stdout().lock();
    writeln!(stdout, "{HEADER}")?;
    for frame in 0..=frames {
        if frame > 0 {
            let begin = Instant::now();
            for _ in 0..SUBSTEPS {
                scene.step()?;
            }
            let phase = mode.phase(frame);
            solver_time[phase] += begin.elapsed();
            phase_frames[phase] += 1;
        }
        let begin = Instant::now();
        let measured = measure(&scene)?;
        metrics_time += begin.elapsed();
        for m in measured {
            worst_penetration = worst_penetration.max(m.penetration);
            worst_volume_error = worst_volume_error.max(m.volume_error.abs());
            minimum_j = minimum_j.min(m.min_j);
            maximum_crossings = maximum_crossings.max(m.crossing_pairs);
        }
        print_measurements(&mut stdout, &scene, &measured)?;
        if emit_witness
            && ((mode == Mode::Growth && frame == frames) || (mode == Mode::Press && frame == 120))
        {
            witness(&scene);
        }
    }
    stdout.flush()?;
    if let Some(path) = output {
        save(&scene, path)?;
    }
    let elapsed: Duration = solver_time.iter().sum();
    for (phase, &frames) in phase_frames.iter().enumerate() {
        if frames > 0 {
            eprintln!(
                "PHASE {} {phase} physical_seconds={:.6} solver_seconds={:.9}",
                mode.name(),
                frames as f64 / 60.0,
                solver_time[phase].as_secs_f64()
            );
        }
    }
    eprintln!(
        "mode={} completed_frames={frames} valid_substeps={} worst_sampled_penetration_m={worst_penetration:.9e} worst_abs_volume_error={worst_volume_error:.9e} min_frame_elastic_j={minimum_j:.9e} max_crossing_pairs={maximum_crossings} inverted_tets=0 rejected_substeps=0 solver_ms={:.3} metrics_ms={:.3}",
        mode.name(),
        scene.tick,
        elapsed.as_secs_f64() * 1000.0,
        metrics_time.as_secs_f64() * 1000.0
    );
    Ok(())
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["rest", path] => save(&Scene::new(Mode::Growth), path),
        ["measure", path] => {
            let scene = snapshot::read(&std::fs::read_to_string(path)?)?;
            let mut stdout = std::io::stdout().lock();
            writeln!(stdout, "{HEADER}")?;
            print_measurements(&mut stdout, &scene, &measure(&scene)?)?;
            stdout.flush()?;
            Ok(())
        }
        [mode] => simulate(Mode::parse(mode).ok_or(USAGE)?, None, false),
        [mode, "--witness"] => simulate(Mode::parse(mode).ok_or(USAGE)?, None, true),
        [mode, "--snapshot", path] => simulate(Mode::parse(mode).ok_or(USAGE)?, Some(path), false),
        _ => Err(USAGE.into()),
    }
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("INVALID: {error}");
            std::process::ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests;
