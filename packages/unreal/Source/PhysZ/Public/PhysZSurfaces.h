#pragma once
#include "physz.h"
#include <vector>

// Water and soil grids as packed SI rows in PhysZ axes, listed in physz.h.
// Grid x maps to host Y and grid z to host -X. Output is unchanged on failure.
namespace PhysZ
{
using SurfaceKernel = PhysZStatus (*)(const double*, uint32_t, double*, uint32_t);
inline PhysZStatus SolveSurface(SurfaceKernel kernel, const std::vector<double>& input, size_t size,
    std::vector<double>& out)
{
    if (!size || size > (1u << 24) || input.size() > UINT32_MAX) return PHYSZ_PRESET;
    std::vector<double> values(size);
    const auto status = kernel(input.data(), static_cast<uint32_t>(input.size()), values.data(),
        static_cast<uint32_t>(size));
    if (status == PHYSZ_OK) out.swap(values);
    return status;
}
// Sample count per axis or radius. Zero outside the kernel limits.
inline size_t SurfaceSamples(const std::vector<double>& input)
{
    return input.size() > 5 && input[5] >= 0 && input[5] <= 4096 ? static_cast<size_t>(input[5]) : 0;
}
inline PhysZStatus Waves(const std::vector<double>& input, std::vector<double>& out)
{
    const size_t n = SurfaceSamples(input);
    return SolveSurface(physz_v1_waves, input, input.size() < 6 ? 0 : input.size() - 6 + 3*n*n, out);
}
inline PhysZStatus Ripple(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_ripple, input, 2 * SurfaceSamples(input), out);
}
inline PhysZStatus Runoff(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_runoff, input, input.size() < 8 ? 0 : input.size() - 7, out);
}
inline PhysZStatus Erosion(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_erosion, input, input.size() < 9 ? 0 : input.size() - 8, out);
}
}
