#include "PhysZWorld.h"
#include <cassert>
#include <cmath>
#include <cstdio>

int main()
{
    using namespace PhysZ;
    const Vector p{1,2,3};
    const auto cm = Centimeters(p);
    assert(cm.x == -300 && cm.y == 100 && cm.z == 200);
    const auto m = Meters(cm);
    assert(m.x == p.x && m.y == p.y && m.z == p.z);
    assert(AngularToHost({0,1,0}).z == -1);
    const auto spin = AngularToCore(AngularToHost(p));
    assert(spin.x == p.x && spin.y == p.y && spin.z == p.z);
    auto file = std::fopen("benchmarks/fixtures/world.json", "rb");
    assert(file);
    uint8_t data[4096];
    const auto size = std::fread(data,1,sizeof(data),file);
    assert(size && std::feof(file));
    std::fclose(file);
    for (int i=0; i<100; i++) {
        World world;
        assert(world.Open(data,size) == PHYSZ_OK);
        for (int t=0; t<300; t++) assert(world.Step() == PHYSZ_OK);
        double values[2];
        uint32_t count;
        uint64_t tick;
        assert(world.Read(values,1,count,tick) == PHYSZ_SHORT_BUFFER && count == 2);
        assert(world.Read(values,2,count,tick) == PHYSZ_OK && tick == 300);
        assert(std::abs(values[0]-318.394)<.001 && std::abs(values[1]-281.606)<.001);
        if (i%2 == 0) {
            assert(world.Close() == PHYSZ_OK && world.Close() == PHYSZ_OK);
            assert(world.Step() == PHYSZ_INVALID_HANDLE);
        }
    }
    std::puts("C++ adapter passed (no Unreal host)");
}
