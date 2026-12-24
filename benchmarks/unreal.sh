#!/bin/bash
set -euo pipefail
cargo build --locked --release -p physz-native
mkdir -p dist/PhysZ/ThirdParty
cp -R packages/unreal/{Source,PhysZ.uplugin} dist/PhysZ/
cp packages/native/include/physz.h "${CARGO_TARGET_DIR:-target}/release/libphysz_native.a" dist/PhysZ/ThirdParty/
fixture=dist/PhysZPlayerTest/PhysZ
mkdir -p "$fixture"
cp -R dist/PhysZ/{Source,ThirdParty,PhysZ.uplugin} "$fixture/"
private="$fixture/Source/PhysZ/Private"
cp benchmarks/PhysZPlayerCheck.h "$private/"
cp benchmarks/UnrealPlayer.cpp "$private/PhysZ.cpp"
{
    echo 'static constexpr unsigned char PhysZFixture[] = {'
    od -An -v -tu1 benchmarks/fixtures/world.json | awk '{for(i=1;i<=NF;i++) printf "%s,", $i}'
    echo '};'
    echo 'static constexpr double PhysZFieldFixture[] = {'
    awk '{for(i=1;i<=NF;i++) printf "%s,", $i}' benchmarks/fixtures/field-v1.txt
    echo '};'
    echo 'static constexpr double PhysZContactFixture[] = {'
    bun benchmarks/mixed.ts | tr ' ' ',' | sed 's/$/,/'
    echo '};'
    # Kind, value count, values. 0 pattern, 1 pose, 2 summary, 3 positions, 4 limbs.
    echo 'static constexpr double PhysZClothFixture[] = {'
    awk '{k = index("patt pose summ posi limb", substr($1,1,4)); printf "%d,%d,", (k-1)/5, NF-1; for(i=2;i<=NF;i++) printf "%s,", $i; print ""}' benchmarks/fixtures/cloth-world-v1.txt benchmarks/fixtures/cloth-limbs-v1.txt
    echo '};'
    echo 'static constexpr double PhysZ_storage[] = {'
    awk -F= '{n=split($1,a," "); m=split($2,b," "); printf "%d,%d,", (index("basi melt patc hill forc land bree wind flam stea hear patt glos inca haze pour dren wrin blaz jet  rins",substr(a[1],1,4))-1)/5, n-1; for(i=2;i<=n;i++) printf "%s,",a[i]; printf "%d,",m; for(i=1;i<=m;i++) printf "%s,",b[i]; print ""}' benchmarks/fixtures/storage-world-v1.txt benchmarks/fixtures/environment-v1.txt | sed s/NaN/NAN/g
    echo '};'
    for name in waves ripple runoff erosion; do
        echo "static constexpr double PhysZ_${name}[] = {"
        head -1 "benchmarks/fixtures/$name-v1.txt" | tr -s ' ' ','
        echo '};'
    done
} > "$private/PhysZFixture.h"
clang++ -std=c++17 -DNDEBUG -I"$private" -Wall -Wextra -Werror -Idist/PhysZ/Source/PhysZ/Public -Idist/PhysZ/ThirdParty \
    benchmarks/unreal.cpp dist/PhysZ/ThirdParty/libphysz_native.a -framework Security -framework CoreFoundation -o dist/unreal-check
dist/unreal-check
