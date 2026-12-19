# Shared by the validation-only solver builds. Caller supplies root.
support=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/swmm" && pwd)
sdk_revision=cb2a69bce627bd2247624c71fc12907cb8785d2f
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
tar -xJf "$archives/wasm-binaries.tar.xz" -C "$stage"

sdk="$stage/install"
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
python3 "$support/remove-lazy-files.py" "$libfs"

"$sdk/emscripten/emcc" --version
