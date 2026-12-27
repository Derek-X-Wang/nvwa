#!/bin/bash
# Usage: pins.sh <local nvwa repository> <new folder>
# Makes nine small read-only-source checkouts of the exact commits. Only git
# runs; the given repository, its settings and its worktrees are not changed.
set -euo pipefail
repo=$(cd "$1" && pwd -P)
mkdir -m 700 "$2"
base=$(cd "$2" && pwd -P)
pin() {
  local dir=$base/$1 sha=$2; shift 2
  git clone -q --shared --no-checkout "$repo" "$dir"
  git -C "$dir" sparse-checkout set --cone "$@"
  git -C "$dir" checkout -q --detach "$sha"
  test "$(git -C "$dir" rev-parse HEAD)" = "$sha"
  test -z "$(git -C "$dir" status --porcelain --untracked-files=all)"
}
pin source 24b196d27a4fad5c703a77a2b353511dd1274fc1 experiments/s1027-skirt-reference experiments/s1027-skirt-view
pin geometry c5b34abee73f15d262b835686c26ee80575093ab experiments/s1027-v15-drape experiments/63-b1-accessory-fit assets/characters/mpfb-b1-v15
pin first dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7 experiments/s1027-garment-preflight
pin proof b577886d149ed8c20d54553e659b51af5bf28df8 experiments/97-s1008-wall-cloth
pin audit 6ea5ba96c9600b7af8ddc610040915a1d09c6411 experiments/s939-cloth-touch experiments/s955-doll
pin cloth 49cb68572cadce25e15f17f3c31306a0f33c85d4 experiments/s939-cloth-touch
pin long 3135512129589155e1fc211eb7ecec4f1529292c experiments/101-s1008-long-swatch
pin player 73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3 experiments/s1027-v15-drape
pin launcher fc2ccb0e40a506eb33dc9574d2703660e6430366 experiments/s1027-v15-drape
echo "$base"
