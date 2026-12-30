#!/bin/sh
# Build the sound engine (dsp/, Rust) into public/bass.wasm.
#
# The built file is committed, so the site's build (npm run build, on
# Vercel) needs no Rust. Run this after changing anything under dsp/ and
# commit the new public/bass.wasm with it.
#
# Needs Rust with the WebAssembly target:
#   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
#   rustup target add wasm32-unknown-unknown
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
PATH="$HOME/.cargo/bin:$PATH"; export PATH
(cd "$root/dsp" && cargo build --release --target wasm32-unknown-unknown)
cp "$root/dsp/target/wasm32-unknown-unknown/release/walkingbass_dsp.wasm" "$root/public/bass.wasm"
echo "built public/bass.wasm ($(wc -c < "$root/public/bass.wasm") bytes)"
