#pragma once
#include "PhysZWorld.h"
#include <array>

namespace PhysZ
{
struct ShotState
{
    // Sphere bottom, travel along host Y.
    Vector bottomCm, velocityCmPerS;
    double rotationXRad, spinXRadPerS, firstContactYCm;
    int impacts;
    bool resting;
};

// Thrown sphere and its crater. Belongs to the creating game thread.
class SphereShot final
{
    PhysZHandle handle = 0;
public:
    SphereShot() = default;
    SphereShot(const SphereShot&) = delete;
    SphereShot& operator=(const SphereShot&) = delete;
    ~SphereShot() { Close(); }

    // Ten SI launch values in the order of physz_v1_shot_create.
    PhysZStatus Open(const std::array<double, 10>& launch)
    {
        if (handle) return PHYSZ_LIMIT;
        uint32_t selected = 0;
        if (physz_negotiate(1, 1, &selected) != PHYSZ_OK || selected != 1) return PHYSZ_VERSION;
        return physz_v1_shot_create(launch.data(), &handle);
    }
    // Nine SI values: the direction becomes one elevation angle in degrees.
    PhysZStatus Aim(const std::array<double, 9>& launch)
    {
        if (handle) return PHYSZ_LIMIT;
        uint32_t selected = 0;
        if (physz_negotiate(1, 1, &selected) != PHYSZ_OK || selected != 1) return PHYSZ_VERSION;
        return physz_v1_shot_aim(launch.data(), &handle);
    }
    // Sphere centre above the undisturbed plane, lowered by its own imprint.
    PhysZStatus Center(double depthCm, double& heightCm) const
    {
        double height;
        const auto status = physz_v1_shot_center(handle, depthCm / 100, &height);
        if (status == PHYSZ_OK) heightCm = 100*height;
        return status;
    }
    PhysZStatus Advance(int64_t ticks, ShotState& state)
    {
        if (ticks < 0 || ticks > 120) return PHYSZ_LIMIT;
        double s[11];
        const auto status = physz_v1_shot_advance(handle, static_cast<uint32_t>(ticks), s);
        if (status == PHYSZ_OK)
            state = {Centimeters({s[0], s[1], 0}), Centimeters({s[3], s[4], 0}), AngularToHost({0, 0, s[2]}).x,
                     AngularToHost({0, 0, s[5]}).x, Centimeters({s[6], 0, 0}).y, static_cast<int>(s[7]), s[10] != 0};
        return status;
    }
    PhysZStatus SandDepth(double stoppingMps2, double& depthCm) const
    {
        double depth;
        const auto status = physz_v1_shot_depth(handle, stoppingMps2, &depth);
        if (status == PHYSZ_OK) depthCm = 100*depth;
        return status;
    }
    // Signed height change of the sand below a host point.
    PhysZStatus SandOffset(double depthCm, Vector pointCm, double& offsetCm) const
    {
        const auto p = Meters(pointCm);
        double offset;
        const auto status = physz_v1_shot_offset(handle, depthCm / 100, p.x, p.z, &offset);
        if (status == PHYSZ_OK) offsetCm = 100*offset;
        return status;
    }
    PhysZStatus Close()
    {
        if (!handle) return PHYSZ_OK;
        const auto status = physz_v1_shot_destroy(handle);
        if (status == PHYSZ_OK) handle = 0;
        return status;
    }
};
}
