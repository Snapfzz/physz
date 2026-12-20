#pragma once
#include "PhysZWorld.h"
#include "PhysZFixture.h"
#include <cmath>


#define PHYSZ_REQUIRE(expr) do { if (!(expr)) return __LINE__; } while (false)
inline int PhysZPlayerCheck()
{
    using namespace PhysZ;
    const Vector p{1,2,3};
    const auto cm = Centimeters(p);
    PHYSZ_REQUIRE(cm.x == -300 && cm.y == 100 && cm.z == 200);
    const auto m = Meters(cm);
    PHYSZ_REQUIRE(m.x == p.x && m.y == p.y && m.z == p.z);
    PHYSZ_REQUIRE(AngularToHost({0,1,0}).z == -1);
    const auto spin = AngularToCore(AngularToHost(p));
    PHYSZ_REQUIRE(spin.x == p.x && spin.y == p.y && spin.z == p.z);
    for (int i=0; i<100; i++) {
        World world;
        PHYSZ_REQUIRE(world.Open(PhysZFixture, sizeof(PhysZFixture)) == PHYSZ_OK);
        for (int t=0; t<300; t++) PHYSZ_REQUIRE(world.Step() == PHYSZ_OK);
        double values[2];
        uint32_t count;
        uint64_t tick;
        PHYSZ_REQUIRE(world.Read(values,1,count,tick) == PHYSZ_SHORT_BUFFER && count == 2);
        PHYSZ_REQUIRE(world.Read(values,2,count,tick) == PHYSZ_OK && tick == 300);
        PHYSZ_REQUIRE(std::abs(values[0]-318.394)<.001 && std::abs(values[1]-281.606)<.001);
        if (i%2 == 0) {
            PHYSZ_REQUIRE(world.Close() == PHYSZ_OK && world.Close() == PHYSZ_OK);
            PHYSZ_REQUIRE(world.Step() == PHYSZ_INVALID_HANDLE);
        }
    }
    return 0;
}
#undef PHYSZ_REQUIRE
