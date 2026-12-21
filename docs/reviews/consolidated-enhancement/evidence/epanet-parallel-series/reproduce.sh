#!/usr/bin/env bash
set -euo pipefail

repo="$(cd -- "${1:?Pass the Hydra Bench checkout.}" && pwd)"
python="${2:?Pass a Python executable with Hydra Bench dependencies.}"
evidence="$(cd -- "$(dirname -- "$0")" && pwd)"
revision=4d8d82ddc260fce216af9321fc3d9a4646ac6827
archive_sha=054a9ee13426fb2d48be7c8b73749921520d9eadfb454da803374c4b4f02d24c
test_root="$(mktemp -d)"
trap 'rm -rf -- "$test_root"' EXIT

curl --proto '=https' --fail --silent --show-error --location \
  "https://codeload.github.com/OpenWaterAnalytics/EPANET/tar.gz/$revision" \
  -o "$test_root/source.tar.gz"
printf '%s  %s\n' "$archive_sha" "$test_root/source.tar.gz" | sha256sum --check --status
tar -xf "$test_root/source.tar.gz" -C "$test_root"
(
  cd -- "$test_root/EPANET-$revision"
  gcc -O2 -shared -fPIC -Iinclude src/*.c src/util/*.c -lm -o "$test_root/libepanet2.so"
)
PYTHONPATH="$repo/src" "$python" "$evidence/run-case.py" \
  "$test_root/libepanet2.so" "$evidence/parallel-series.inp"
