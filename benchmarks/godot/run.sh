#!/bin/bash
# run.sh: headless player check. run.sh scene <dir>: render the yard to PNG files.
set -euo pipefail
mode=${1:-check}
cpp=${GODOT_CPP:?Set GODOT_CPP to the built godot-cpp directory}
mkdir -p dist
out=$(mktemp -d "$PWD/dist/godot.XXXXXX")
project="$out/project"
mkdir "$project"
cp benchmarks/godot/export_presets.cfg packages/godot/physz.gdextension "$project"
if [ "$mode" = scene ]; then
    captures=$(mkdir -p "$2" && cd "$2" && pwd)
    cp benchmarks/godot/scene/* "$project"
    for file in packages/playground/assets/*.{webp,glb,hdr} packages/playground/models/shot.glb; do
        cp "$file" "$project/$(basename "$file").bin"
    done
else
    bun benchmarks/mixed.ts > "$project/mixed.txt"
    cp benchmarks/godot/{project.godot,main.tscn,check.gd} benchmarks/fixtures/{world.json,field-v1.txt,cloth-world-v1.txt,waves-v1.txt,ripple-v1.txt,runoff-v1.txt,erosion-v1.txt,storage-world-v1.txt,environment-v1.txt} "$project"
fi
cargo build --locked --release -p physz-native
clang++ -std=c++17 -dynamiclib -arch arm64 -fvisibility=hidden -O2 -Ipackages/native/include \
    -I"$cpp/include" -I"$cpp/gen/include" -I"$cpp/gdextension" packages/godot/thermal.cpp \
    "$cpp/bin/libgodot-cpp.macos.template_release.arm64.a" "${CARGO_TARGET_DIR:-target}/release/libphysz_native.a" \
    -framework Security -framework CoreFoundation -o "$project/physz.dylib"
# The official archive ships universal binaries only.
unzip -q "$GODOT_TEMPLATE" -d "$out/template"
for kind in release debug; do
    base="$out/template/macos_template.app/Contents/MacOS/godot_macos_$kind"
    lipo "$base.universal" -thin arm64 -output "$base.arm64"
    rm "$base.universal"
done
GODOT_TEMPLATE="$out/arm64.zip"
(cd "$out/template" && zip -qry "$GODOT_TEMPLATE" macos_template.app)
echo "custom_template/release=\"$GODOT_TEMPLATE\"" >> "$project/export_presets.cfg"
echo "custom_template/debug=\"$GODOT_TEMPLATE\"" >> "$project/export_presets.cfg"
"$GODOT_EDITOR" --headless --path "$project" --import
"$GODOT_EDITOR" --headless --path "$project" --export-release macOS "$out/PhysZCheck.app"
if [ "$mode" = scene ]; then
    "$out"/PhysZCheck.app/Contents/MacOS/* --fixed-fps 60 -- "$captures" 2>&1 | tee "$out/player.log"
    [ "$(grep -c "^PHYSZ_SCENE " "$out/player.log")" = 12 ]
    exit
fi
"$out/PhysZCheck.app/Contents/MacOS/PhysZCheck" --headless --quit-after 60 2>&1 | tee "$out/player.log"
grep -Fxq 'PHYSZ_GODOT_PASS 100 worlds 30000 steps unloaded' "$out/player.log"
grep -Fxq 'PHYSZ_BAG_PASS mirrored strikes and recovery' "$out/player.log"
grep -Fxq 'PHYSZ_SCHEDULE_PASS' "$out/player.log"
grep -Fxq 'PHYSZ_FIELD_PASS' "$out/player.log"
grep -Fxq 'PHYSZ_FIELD_RELOAD_PASS' "$out/player.log"
grep -Fxq 'PHYSZ_CONTACT_PASS 80 networks' "$out/player.log"
grep -Fxq 'PHYSZ_CLOTH_PASS 90 steps' "$out/player.log"
grep -Fxq 'PHYSZ_SURFACE_PASS water soil sand' "$out/player.log"
