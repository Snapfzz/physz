#pragma once
#include "physz.h"
#include <array>
#include <vector>

namespace PhysZ
{
class FieldFrame
{
    std::array<double, 6> Parameters{};
    bool Ready = false;
public:
    // field-v1 header in PhysZ units. One coefficient update per frame.
    PhysZStatus Open(const std::array<double, 12>& header)
    {
        if (Ready) return PHYSZ_LIMIT;
        uint32_t version = 0;
        if (physz_negotiate(1, 1, &version) || version != 1) return PHYSZ_VERSION;
        double pair[2];
        const auto status = physz_v1_field(header.data(), 12, pair, 2);
        if (status == PHYSZ_OK) {
            Parameters = {header[6], header[7], header[8], header[9], pair[0], pair[1]};
            Ready = true;
        }
        return status;
    }

    PhysZStatus Coefficients(std::array<double, 2>& out) const
    {
        if (!Ready) return PHYSZ_INVALID_HANDLE;
        out = {Parameters[4], Parameters[5]};
        return PHYSZ_OK;
    }

    // Alternating PhysZ x,z coordinates in metres.
    PhysZStatus Sample(const std::vector<double>& xz, std::vector<double>& out) const
    {
        if (!Ready) return PHYSZ_INVALID_HANDLE;
        if (xz.empty() || xz.size() % 2 || xz.size() > UINT32_MAX - 6) return PHYSZ_PRESET;
        std::vector<double> input(Parameters.begin(), Parameters.end());
        input.insert(input.end(), xz.begin(), xz.end());
        std::vector<double> values(xz.size()/2);
        const auto status = physz_v1_field_sample(input.data(), static_cast<uint32_t>(input.size()),
            values.data(), static_cast<uint32_t>(values.size()));
        if (status == PHYSZ_OK) out.swap(values);
        return status;
    }
};
}
