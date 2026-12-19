#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export TMPDIR="$PWD"
export PYTHONDONTWRITEBYTECODE=1

hydra_tree=${1:?Provide a Hydra Bench checkout at the recorded revision}
pilot_python=${2:-python3}
expected_hydra=7866c921b5b9256ae3e6cbdc0be4b89bd5767057
[[ $(git -C "$hydra_tree" rev-parse HEAD) == "$expected_hydra" ]]
git -C "$hydra_tree" diff --quiet HEAD -- src/icm_workbench
export PYTHONPATH="$hydra_tree/src"

archive=swmm-v5.2.4.tar.gz
swmm_commit=7952ca837988b1c32f791812eccc9fd64547e093
repository=https://github.com/USEPA/Stormwater-Management-Model
if [[ ! -f "$archive" ]]; then
    [[ $(git ls-remote "$repository.git" refs/tags/v5.2.4 | cut -f1) == "$swmm_commit" ]]
    curl -fsSL --max-time 60 \
        https://codeload.github.com/USEPA/Stormwater-Management-Model/tar.gz/refs/tags/v5.2.4 \
        -o "$archive"
fi
printf '%s  %s\n' 2671c29306c6e59d94296a0a3f2173dc4e396a3a08ade18ae35dbe111b9af8b8 "$archive" |
    sha256sum --check

build_dir=$(mktemp -d "$PWD/swmm-build.XXXXXX")
tar -xzf "$archive" -C "$build_dir"
solver="$build_dir/Stormwater-Management-Model-5.2.4/src/solver"
gcc -O2 -fopenmp -fPIC -shared -I "$solver/include" "$solver"/*.c -lm -o libswmm5.so
gcc -O2 -fopenmp -I "$solver/include" "$solver"/*.c "$solver/../run/main.c" -lm -o runswmm
./runswmm --version | tee swmm-version.txt
rg -qx '5\.2\.4' swmm-version.txt
./runswmm circular-steady.inp cli.rpt cli.out > swmm-cli.log
"$pilot_python" run-case.py > results.json
cat results.json
