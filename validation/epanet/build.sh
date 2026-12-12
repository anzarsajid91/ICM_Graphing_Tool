#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$root/../solver-sdk.sh"
revision=4d8d82ddc260fce216af9321fc3d9a4646ac6827
fetch_archive "https://codeload.github.com/OpenWaterAnalytics/EPANET/tar.gz/$revision" \
    "$archives/epanet.tar.gz" 054a9ee13426fb2d48be7c8b73749921520d9eadfb454da803374c4b4f02d24c
tar -xzf "$archives/epanet.tar.gz" -C "$stage/source" --strip-components=1
src="$stage/source/src"
sed 's/SWMM/EPANET/g' "$support/require-wasm-bytes.js" > "$stage/require-bytes.js"
"$sdk/emscripten/emcc" -O2 -I "$stage/source/include" "$src"/*.c "$src"/util/*.c \
    "-Wl,-Map,$stage/link.map" --no-entry --pre-js "$stage/require-bytes.js" -o "$stage/epanet.mjs" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createEpanet -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=0 -sINITIAL_MEMORY=33554432 -sDYNAMIC_EXECUTION=0 \
    -sWASM_ASYNC_COMPILATION=0 -sEMIT_EMSCRIPTEN_LICENSE=1 \
    '-sINCOMING_MODULE_JS_API=["wasmBinary","print","printErr"]' \
    '-sEXPORTED_RUNTIME_METHODS=["FS","ccall","HEAP32","HEAPF64"]' \
    '-sEXPORTED_FUNCTIONS=["_malloc","_free","_EN_createproject","_EN_deleteproject","_EN_open","_EN_close","_EN_getversion","_EN_getflowunits","_EN_getcount","_EN_getnodeindex","_EN_getlinkindex","_EN_getlinknodes","_EN_getnodevalue","_EN_getlinkvalue","_EN_openH","_EN_initH","_EN_runH","_EN_nextH","_EN_closeH"]'
if grep -oE '\b(fetch[[:space:]]*\(|XMLHttpRequest\b|importScripts[[:space:]]*\(|WebSocket\b|EventSource\b|sendBeacon\b)' "$stage/epanet.mjs"; then
    echo 'Unexpected network API in glue' >&2
    exit 1
fi
install -m 644 "$stage/epanet.mjs" "$stage/epanet.wasm" "$artifacts"
cd "$artifacts"
sha256sum epanet.mjs epanet.wasm
python3 "$support/inventory.py" "$sdk/emscripten" "$stage/source" "$stage/link.map" "$artifacts"
sha256sum --check "$root/expected.sha256"
cmp "$root/review/linked-members.txt" "$artifacts/linked-members.txt"
cmp "$root/review/notice-review.txt" "$artifacts/notice-review.txt"
