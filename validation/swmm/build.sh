#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
sdk_revision=cb2a69bce627bd2247624c71fc12907cb8785d2f
swmm_revision=7952ca837988b1c32f791812eccc9fd64547e093
archives="$root/toolchain"
artifacts="$root/artifacts"
mkdir -p "$archives" "$artifacts" "$root/tmp"
stage=$(mktemp -d "$root/tmp/build.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
export TMPDIR="$stage/tmp"
export EM_CONFIG="$stage/emscripten-config"
mkdir -p "$TMPDIR" "$stage/source"

fetch_archive() {
    local url=$1 file=$2 sha256=$3
    if [[ ! -f "$file" ]]; then
        curl --fail --location --silent --show-error --retry 2 "$url" -o "$stage/archive"
        printf '%s  %s\n' "$sha256" "$stage/archive" | sha256sum --check --status
        mv -- "$stage/archive" "$file"
    fi
    printf '%s  %s\n' "$sha256" "$file" | sha256sum --check
}

fetch_archive "https://storage.googleapis.com/webassembly/emscripten-releases-builds/linux/$sdk_revision/wasm-binaries.tar.xz" \
    "$archives/wasm-binaries.tar.xz" c6fd245138e6bbdd8349963cb4045c557d657e4be0ea44155375633c689c8be9
fetch_archive "https://codeload.github.com/USEPA/Stormwater-Management-Model/tar.gz/$swmm_revision" \
    "$archives/swmm.tar.gz" 0c882c315b64d5236b3569f891e9ad71421bc5b7d92a5710ceb1ae3b7f34c6cf

tar -xJf "$archives/wasm-binaries.tar.xz" -C "$stage"
tar -xzf "$archives/swmm.tar.gz" -C "$stage/source" --strip-components=1

sdk="$stage/install"
solver="$stage/source/src/solver"
export EM_CACHE="$sdk/emscripten/cache"
printf "LLVM_ROOT = '%s/bin'\nBINARYEN_ROOT = '%s'\nNODE_JS = '%s'\n" \
    "$sdk" "$sdk" "$(command -v node)" > "$EM_CONFIG"

# The caller provides the WebAssembly bytes. Remove both browser resource readers.
reader="$sdk/emscripten/src/web_or_worker_shell_read.js"
printf '%s  %s\n' cd90708a2e1f9897f4d3827c37412d4821c9da0277ac7f30127edfac1f23cba0 "$reader" | sha256sum --check
printf '%s\n' 'readAsync = async () => { throw new Error("File URLs are disabled in the SWMM runtime"); };' > "$reader"

# The solver uses only locally supplied files. Omit the URL-backed lazy file methods.
libfs="$sdk/emscripten/src/lib/libfs.js"
printf '%s  %s\n' c9d9f68826abb34d69b73d4722817a90362e8d7a8baff0143767ad5d5a6b4e54 "$libfs" | sha256sum --check
python3 "$root/remove-lazy-files.py" "$libfs"

"$sdk/emscripten/emcc" --version
"$sdk/emscripten/emcc" -O2 -I "$solver/include" "$solver"/*.c "$root/diagnostics.c" \
    "-Wl,-Map,$stage/link.map" --no-entry --pre-js "$root/require-wasm-bytes.js" -o "$stage/swmm-5.2.4.mjs" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createSwmm -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sDYNAMIC_EXECUTION=0 \
    -sWASM_ASYNC_COMPILATION=0 -sEMIT_EMSCRIPTEN_LICENSE=1 \
    '-sINCOMING_MODULE_JS_API=["wasmBinary","print","printErr"]' \
    '-sEXPORTED_RUNTIME_METHODS=["FS","ccall","HEAPF32","HEAPF64","UTF8ToString"]' \
    '-sEXPORTED_FUNCTIONS=["_hb_steps","_hb_unconverged","_free","_malloc","_swmm_close","_swmm_end","_swmm_getCount","_swmm_getError","_swmm_getIndex","_swmm_getMassBalErr","_swmm_getSavedValue","_swmm_getValue","_swmm_getVersion","_swmm_getWarnings","_swmm_open","_swmm_report","_swmm_run","_swmm_start","_swmm_step"]'

if grep -oE '\b(fetch[[:space:]]*\(|XMLHttpRequest\b|importScripts[[:space:]]*\(|WebSocket\b|EventSource\b|sendBeacon\b)' "$stage/swmm-5.2.4.mjs"; then
    echo 'Generated glue contains an unexpected network API' >&2
    exit 1
fi

install -m 644 "$stage/swmm-5.2.4.mjs" "$stage/swmm-5.2.4.wasm" "$artifacts"
cd -- "$artifacts"
sha256sum swmm-5.2.4.mjs swmm-5.2.4.wasm > SHA256SUMS
cat SHA256SUMS
sha256sum --check "$root/expected.sha256"
python3 "$root/inventory.py" "$sdk/emscripten" "$stage/source" "$stage/link.map" "$artifacts"
cmp "$root/review/linked-members.txt" "$artifacts/linked-members.txt"
cmp "$root/review/notice-review.txt" "$artifacts/notice-review.txt"
