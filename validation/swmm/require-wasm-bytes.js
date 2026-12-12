if (!(Module["wasmBinary"] instanceof ArrayBuffer) &&
    !(Module["wasmBinary"] instanceof Uint8Array)) {
    throw new TypeError("Supply the SWMM WebAssembly bytes as an ArrayBuffer or Uint8Array");
}
