#!/usr/bin/env bash
# Cross-builds iskra.exe (desktop app: hub + editor) from Linux/WSL with llvm-mingw.
# LLVM_MINGW=~/toolchains/llvm-mingw-... ./build-windows.sh  [куда_положить_exe]
set -euo pipefail
cd "$(dirname "$0")"
: "${LLVM_MINGW:=$(ls -d "$HOME"/toolchains/llvm-mingw-* 2>/dev/null | head -1)}"
if [ -z "${LLVM_MINGW}" ] || [ ! -x "${LLVM_MINGW}/bin/x86_64-w64-mingw32-clang" ]; then
  echo "Не найден llvm-mingw (https://github.com/mstorsjo/llvm-mingw/releases). Задайте LLVM_MINGW." >&2
  exit 1
fi
./build.sh >/dev/null   # wasm + runtime (embedded into the exe)
rustup target add x86_64-pc-windows-gnullvm >/dev/null 2>&1
export PATH="${LLVM_MINGW}/bin:${PATH}"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER=x86_64-w64-mingw32-clang
export RUSTFLAGS="-C target-feature=+crt-static"
cargo build -p iskra --release --target x86_64-pc-windows-gnullvm
mkdir -p dist
cp target/x86_64-pc-windows-gnullvm/release/iskra.exe dist/
if [ -n "${1:-}" ]; then cp dist/iskra.exe "$1"; echo "Скопировано: $1"; fi
echo "Готово: dist/iskra.exe ($(du -h dist/iskra.exe | cut -f1))"
