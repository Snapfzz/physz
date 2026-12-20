#pragma once

#include "physz.h"

namespace PhysZ
{
struct Vector
{
    double x, y, z;
};

inline Vector Centimeters(Vector v) { return {-100*v.z, 100*v.x, 100*v.y}; }
inline Vector Meters(Vector v) { return {v.y/100, v.z/100, -v.x/100}; }

// Angular quantities are axial vectors. The basis change reverses handedness.
inline Vector AngularToHost(Vector v) { return {v.z, -v.x, -v.y}; }
inline Vector AngularToCore(Vector v) { return {-v.y, -v.z, v.x}; }

// Create, step and release the world on the same game thread.
class World final
{
    PhysZHandle handle = 0;
public:
    World() = default;
    World(const World&) = delete;
    World& operator=(const World&) = delete;
    ~World() { Close(); }

    PhysZStatus Open(const uint8_t* data, uint32_t size)
    {
        if (handle) return PHYSZ_LIMIT;
        uint32_t selected = 0;
        if (physz_negotiate(1, 1, &selected) != PHYSZ_OK || selected != 1)
            return PHYSZ_VERSION;
        return physz_v1_create(data, size, &handle);
    }
    PhysZStatus Step() { return physz_v1_step(handle); }
    PhysZStatus Read(double* kelvin, uint32_t capacity, uint32_t& count, uint64_t& tick) const
    {
        return physz_v1_read(handle, kelvin, capacity, &count, &tick);
    }
    PhysZStatus Close()
    {
        if (!handle) return PHYSZ_OK;
        const auto status = physz_v1_destroy(handle);
        if (status == PHYSZ_OK) handle = 0;
        return status;
    }
};
}
