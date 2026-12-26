# S1007 same-pose residual breakdown (read-only in dynamics)

Preregistered before hosted execution. Reference: 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931,
https://github.com/Derek-X-Wang/nvwa/actions/runs/51990085324 — disposition FIT FAIL / HOLD, retained.
This is not a material, friction, schedule or threshold variant. Only the two already admitted
conditions run: coefficient 0 and .30. No phase switch, extra recovery time or perturbation.

## Question

Ticks 1200 (before lift) and 2040 (after lowering) have identical body, pose and rest targets, yet the
collar ends displaced in both conditions. Is there an identifiable non-friction correction back toward
the pre-lift position that friction opposes, or little restoring correction at all?

Existing logs do not answer this. The e952c145 breakdown covers coefficient 0 only, and the reference
run logged no breakdown by solver stage.

## Method

- Run the reference check source itself, changing only admission identity, output plumbing and two hooks.
- Advance the live state only through the reference function. Take each breakdown from a complete clone
  of the pre-step state; the clone must finish exactly equal to live, including multipliers and contact.
- Keep the solver's own classes: predictor (carried velocity and gravity), stretch, bend, self-contact,
  normal contact, friction. They must sum to the full step displacement within 1e-11.
- Quiet windows of 60 ticks: 241–300, 1141–1200, 1561–1620, 1981–2040, 2881–2940. Motion windows:
  raise 1291–1440 and lowering 1621–1860. Offsets are read every tick, with no clone.
- Residual direction: mean body-frame offset of the ten fixed side-collar vertices, 2040 minus 1200
  (2940 minus 300 for the final and reference windows). Positive restoring points the opposite way.

## Preregistered reading, .30 at 1981–2040, for the side collar and for the garment

- *Identifiable pull opposed by friction*: non-friction points back and friction points away on at least
  90% of ticks, net friction uses at least 10% of its budget (.30 times normal correction), and at least
  half of the non-friction value is new relative to 1141–1200.
- *Little restoring correction*: net friction uses under 2% of that budget.
- Otherwise *inconclusive*.

Coefficient 0 is the separate check: its actual motion toward pre-lift over the same window is reported.

Corrections are positions, not forces, and depend on projection order. At rest the classes must sum to
about zero, so cancellation alone proves no cause. A next hypothesis is offered only if both conditions
agree in sign on what moves the collar during the raise.

## Guards

- All 29 numeric lines of the reference run must match by SHA-256.
- A second pass without any observer must give the same complete-state hash chain on all 6960 ticks.
- Explicit landmarks: +.0003104 at 1620, +.0002718 at 1645, neck .0553462/.0548527, shape RMS .0401843.

A green job means the diagnostic reproduced the reference. It does not mean the garment passes.

One standard free hosted Linux job. Numeric aggregates in the log only: no artifacts, raw trajectory,
assets, installs, cache, secrets, Mac runtime, merge or deployment.
