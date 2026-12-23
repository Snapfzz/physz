#pragma once
#include "physz.h"
#include <array>
#include <string>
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
inline PhysZStatus Basin(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_basin, input, 4, out);
}
inline PhysZStatus Melt(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_melt, input, 4, out);
}
inline PhysZStatus Patch(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_patch, input, 6, out);
}
inline PhysZStatus Hillside(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_hillside, input, input.size() < 13 ? 0 : input.size() - 12, out);
}
// Wind speed, wind x and z, rain mm, rain kg/m2, gust time left and drop fall speed for one tick.
inline PhysZStatus Forcing(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_forcing, input, 7, out);
}
// Sized for the full sample budget. The arrivals count says how many are used.
inline PhysZStatus Landscape(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() > 36 && input[3] >= 0 && input[3] <= 4096 && input[10] >= 0 && input[10] <= 64;
    const size_t bins = sized ? 2 * size_t(input[10]) : 0;
    return SolveSurface(physz_v1_landscape, input,
        sized && input.size() > 15 + bins ? input.size() - 15 - bins + 8 * size_t(input[3]) : 0, out);
}
inline PhysZStatus WindWaves(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() > 11 && input[6] >= 0 && input[6] <= 256;
    const size_t n = sized ? size_t(input[6]) : 0;
    return SolveSurface(physz_v1_wind_waves, input, sized ? input.size() - 7 + 3*n*n : 0, out);
}
inline PhysZStatus Breeze(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() == 4 && input[1] >= 1 && input[1] <= 32;
    return SolveSurface(physz_v1_breeze, input, sized ? 10 * size_t(input[1]) : 0, out);
}
// Released and radiated W, flame tops, puffs per second, then seven values per height.
inline PhysZStatus Flame(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_flame, input, input.size() < 9 ? 0 : 5 + 7 * (input.size() - 9), out);
}
// Steam kg/s, then seven values per height.
inline PhysZStatus Steam(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_steam, input, input.size() < 8 ? 0 : 1 + 7 * (input.size() - 8), out);
}
// Rain on a wood fire: released W, pot W, ember W, wetness, glow, steam and visible steam kg.
inline PhysZStatus Hearth(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_hearth, input, 7, out);
}
// Fire between pieces of fuel. Ten values per cell, then the flux at each point.
inline PhysZStatus Blaze(const std::vector<double>& input, std::vector<double>& out)
{
    const size_t cells = input.size() > 11 && input[11] >= 1 && input[11] <= 64 ? size_t(input[11]) : 0;
    return SolveSurface(physz_v1_blaze, input,
        cells && input.size() >= 12 + 13*cells ? 10*cells + (input.size() - 12 - 13*cells) / 3 : 0, out);
}
// Fire hose. 19 values, then X, Y and Z per point of the stream.
inline PhysZStatus Jet(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() >= 20 && input[13] >= 2 && input[13] <= 256;
    return SolveSurface(physz_v1_jet, input, sized ? 19 + 3 * size_t(input[13]) : 0, out);
}
// Water on a wall, roof or ground. Film and share taken up per cell, kg per column, kg elsewhere.
inline PhysZStatus Rinse(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() >= 12 && input[0] >= 1 && input[0] <= 256 && input[1] >= 1 && input[1] <= 256;
    return SolveSurface(physz_v1_rinse, input, sized ? (2 * size_t(input[1]) + 1) * size_t(input[0]) + 1 : 0, out);
}
// Raindrop on a thin film. Five header values, then ring radius, bead distance and height per time.
inline PhysZStatus Patter(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() == 7 && input[6] >= 2 && input[6] <= 256;
    return SolveSurface(physz_v1_patter, input, sized ? 5 + 3 * size_t(input[6]) : 0, out);
}
// Extinction per metre in rain, then the share of the view lost at each distance.
inline PhysZStatus Haze(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_haze, input, input.size(), out);
}
// How wet a surface looks and the share under standing water, per row of four.
inline PhysZStatus Gloss(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_gloss, input, input.size() / 2, out);
}
// Red, green and blue thermal radiance per temperature after the first.
inline PhysZStatus Incandescence(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_incandescence, input, input.size() < 2 ? 0 : 3 * (input.size() - 1), out);
}
// Water depth in a round vessel and its density.
inline PhysZStatus Pour(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_pour, input, 2, out);
}
// Rain that a cloth catches in this tick, from its shape and the slant of the drops.
inline PhysZStatus Drench(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_drench, input, 2, out);
}
// Slope of the wrinkles below the mesh of a cloth, two values per vertex.
inline PhysZStatus Wrinkles(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = !input.empty() && input[0] >= 3 && 8 * input[0] < input.size();
    return SolveSurface(physz_v1_wrinkles, input, sized ? 2 * size_t(input[0]) : 0, out);
}
inline PhysZStatus Wetness(const std::vector<double>& input, std::vector<double>& out)
{
    return SolveSurface(physz_v1_wetness, input, input.size() < 6 ? 0 : input.size() - 1, out);
}
// Raindrop entry. Nine header values, then spray r, y and elevations per time.
inline PhysZStatus Splash(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() == 6 && input[4] >= 2 && input[4] <= 256 && input[5] >= 2 && input[5] <= 256;
    return SolveSurface(physz_v1_splash, input, sized ? 9 + size_t(input[4]) * (size_t(input[5]) + 2) : 0, out);
}
// Stone entry. Thirteen header values, then centre y, speed, spray r, y and elevations per time.
inline PhysZStatus Plunge(const std::vector<double>& input, std::vector<double>& out)
{
    const bool sized = input.size() == 9 && input[7] >= 2 && input[7] <= 1024 && input[8] >= 2 && input[8] <= 256;
    return SolveSurface(physz_v1_plunge, input, sized ? 13 + size_t(input[7]) * (size_t(input[8]) + 4) : 0, out);
}
// Exact revision such as loose@1. SI values in the order listed in physz.h.
inline PhysZStatus Material(const std::string& profile, std::array<double, 4>& out)
{
    return physz_v1_material(reinterpret_cast<const uint8_t*>(profile.data()),
        static_cast<uint32_t>(profile.size()), out.data(), 4);
}
}
