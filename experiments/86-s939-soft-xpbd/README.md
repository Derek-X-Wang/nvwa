# Synthetic tetrahedral soft-body A

Standalone Rust standard-library experiment for two synthetic cuboids. It uses a decoupled compressible Neo-Hookean energy, scalar XPBD projections, growth-relative elastic reference volumes, and frictionless contact between opposing deforming faces. The fixed-rest press extends the growth and zero-growth controls with compress, hold, release and recovery phases.

See [BENCHMARK.md](BENCHMARK.md) for the exact scene, constitutive law, contact and validity limitations, numeric measurement definitions and snapshot format. The prepared ordinary tests cover topology/mass, elastic gradients and invariances, analytic overlap, invalid input and rollback, zero growth, growth contact and deterministic replay, and snapshot validation.

```sh
cargo test --manifest-path experiments/86-s939-soft-xpbd/Cargo.toml --release --locked --offline
cargo run --manifest-path experiments/86-s939-soft-xpbd/Cargo.toml --release --locked --offline -- zero-growth
cargo run --manifest-path experiments/86-s939-soft-xpbd/Cargo.toml --release --locked --offline -- growth
cargo run --manifest-path experiments/86-s939-soft-xpbd/Cargo.toml --release --locked --offline -- press
```

All geometry is generated from the synthetic contract at runtime. No material calibration, production integration or general-purpose collision guarantee is claimed.
