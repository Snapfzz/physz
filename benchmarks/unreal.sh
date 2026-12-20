#!/bin/bash
set -euo pipefail
cargo build --locked --release -p physz-native
mkdir -p dist/PhysZ/ThirdParty
cp -R packages/unreal/{Source,PhysZ.uplugin} dist/PhysZ/
cp packages/native/include/physz.h "${CARGO_TARGET_DIR:-target}/release/libphysz_native.a" dist/PhysZ/ThirdParty/
clang++ -std=c++17 -Wall -Wextra -Werror -Idist/PhysZ/Source/PhysZ/Public -Idist/PhysZ/ThirdParty \
    benchmarks/unreal.cpp dist/PhysZ/ThirdParty/libphysz_native.a -framework Security -framework CoreFoundation -o dist/unreal-check
dist/unreal-check
