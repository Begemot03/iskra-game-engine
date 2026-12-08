#!/usr/bin/env bash
# Builds the engine (wasm) and the iskra CLI with everything embedded.
set -euo pipefail
cd "$(dirname "$0")"
cargo build -p iskra-engine --target wasm32-unknown-unknown --release
wasm-bindgen --target web --no-typescript --remove-name-section --remove-producers-section --out-dir runtime --out-name iskra_engine target/wasm32-unknown-unknown/release/iskra_engine.wasm
if command -v wasm-opt >/dev/null; then wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals -o runtime/iskra_engine_bg.wasm runtime/iskra_engine_bg.wasm; fi
cargo build -p iskra --release
echo
echo "wasm: $(wc -c < runtime/iskra_engine_bg.wasm) байт ($(gzip -9 -c runtime/iskra_engine_bg.wasm | wc -c) gzip)"
echo "cli:  target/release/iskra"
