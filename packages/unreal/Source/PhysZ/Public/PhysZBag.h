#pragma once

#include "PhysZWorld.h"

namespace PhysZ
{
// Pivot-local host coordinates. Apply swing at the pivot, then twist locally.
struct BagState
{
    Vector centerCm;
    double swingXRad, twistZRad, dentCm, peakCm, heightBelowPivotCm, offsetXCm;
};

// All operations, including destruction, belong to the creating game thread.
class SuspendedBag final
{
    PhysZHandle handle = 0;
public:
    SuspendedBag() = default;
    SuspendedBag(const SuspendedBag&) = delete;
    SuspendedBag& operator=(const SuspendedBag&) = delete;
    ~SuspendedBag() { Close(); }

    PhysZStatus Open(double massKg, double springPerS2, double dampingPerS)
    {
        if (handle) return PHYSZ_LIMIT;
        uint32_t selected = 0;
        if (physz_negotiate(1, 1, &selected) != PHYSZ_OK || selected != 1)
            return PHYSZ_VERSION;
        return physz_v1_bag_create(massKg, springPerS2, dampingPerS, &handle);
    }
    PhysZStatus Strike(double impulseNs, double heightBelowPivotCm, double offsetXCm)
    {
        const auto p = Meters({offsetXCm, 0, -heightBelowPivotCm});
        return physz_v1_bag_strike(handle, impulseNs, -p.y, p.z);
    }
    PhysZStatus Advance(int64_t ticks, BagState& state)
    {
        if (ticks < 0 || ticks > 240) return PHYSZ_LIMIT;
        double s[8];
        const auto status = physz_v1_bag_advance(handle, static_cast<uint32_t>(ticks), s);
        if (status == PHYSZ_OK) {
            const auto hit = Centimeters({0, -s[6], s[7]});
            state = {Centimeters({s[4], s[5], 0}), AngularToHost({0, 0, s[0]}).x,
                     AngularToHost({0, s[1], 0}).z, 100*s[2], 100*s[3], -hit.z, hit.x};
        }
        return status;
    }
    PhysZStatus Displacement(Vector pointCm, Vector& deltaCm) const
    {
        const auto p = Meters(pointCm);
        double dx;
        const auto status = physz_v1_bag_displacement(handle, p.x, p.y, p.z, &dx);
        if (status == PHYSZ_OK) deltaCm = Centimeters({dx, 0, 0});
        return status;
    }
    PhysZStatus Close()
    {
        if (!handle) return PHYSZ_OK;
        const auto status = physz_v1_bag_destroy(handle);
        if (status == PHYSZ_OK) handle = 0;
        return status;
    }
};
}
