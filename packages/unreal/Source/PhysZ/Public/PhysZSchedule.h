#pragma once

#include "physz.h"
#include <string>
#include <vector>

namespace PhysZ
{
struct ScheduleDiagnostic
{
    uint32_t Kind = PHYSZ_SCHEDULE_VALID;
    std::vector<std::string> Path;
};

// IDs follow registration order. A successful query can describe an invalid plan.
inline PhysZStatus DiagnoseSchedule(const std::vector<std::string>& ids,
                                    const std::vector<uint8_t>& graph,
                                    ScheduleDiagnostic& out)
{
    const auto count = ids.size();
    if (!count || count > 256 || graph.size() != count * (count + 1))
        return PHYSZ_PRESET;
    for (size_t i = 0; i < count; ++i) {
        if (ids[i].find_first_not_of(" \t\r\n\f\v") == std::string::npos)
            return PHYSZ_PRESET;
        for (size_t j = 0; j < i; ++j)
            if (ids[i] == ids[j]) return PHYSZ_PRESET;
    }
    uint32_t abi = 0;
    if (physz_negotiate(1, 1, &abi) != PHYSZ_OK || abi != 1) return PHYSZ_VERSION;
    uint32_t words[259];
    const auto status = physz_v1_schedule_diagnose(static_cast<uint32_t>(count),
        graph.data(), static_cast<uint32_t>(graph.size()), words, 259);
    if (status != PHYSZ_OK) return status;
    out.Kind = words[0];
    out.Path.clear();
    for (uint32_t i = 0; i < words[1]; ++i) out.Path.push_back(ids[words[2 + i]]);
    return PHYSZ_OK;
}
}
