#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
swmm_revision=7952ca837988b1c32f791812eccc9fd64547e093
source "$root/../solver-sdk.sh"
fetch_archive "https://codeload.github.com/USEPA/Stormwater-Management-Model/tar.gz/$swmm_revision" \
    "$archives/swmm.tar.gz" 0c882c315b64d5236b3569f891e9ad71421bc5b7d92a5710ceb1ae3b7f34c6cf

tar -xzf "$archives/swmm.tar.gz" -C "$stage/source" --strip-components=1
solver="$stage/source/src/solver"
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
