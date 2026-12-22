#pragma once
#include "physz.h"
#include <vector>

namespace PhysZ
{
// Packed SI rows: ID, owner, xyz, radius, mass, velocity xyz.
inline PhysZStatus StepSphereContacts(std::vector<double>& rows, uint32_t hz, uint32_t maxPairs)
{
    if (rows.empty() || rows.size() > UINT32_MAX || rows.size() % 10 != 0)
        return PHYSZ_PRESET;
    return physz_v1_contact_step(rows.data(), static_cast<uint32_t>(rows.size()), hz, maxPairs);
}
}
