#pragma once
#include "PhysZWorld.h"
#include <array>
#include <vector>

namespace PhysZ
{
// Host coordinates in centimetres. Masses, heat and summary stay in SI units.
struct ClothPose
{
    std::vector<Vector> pinsCm;
    bool hasWind = false, hasSphere = false;
    Vector windCmPerS{}, sphereCm{};
    double sphereRadiusCm = 0, rainKg = 0, heatJ = 0;
};

struct ClothPattern
{
    uint32_t fabric = 0;
    double gravityCmPerS2 = 981, thicknessCm = 1;
    uint32_t substeps = 3, flags = 0;
    std::vector<Vector> verticesCm;
    std::vector<uint32_t> triangles, pins, seams;
};

// All operations, including destruction, belong to the creating game thread.
class Cloth final
{
    PhysZHandle handle = 0;
    size_t vertexCount = 0, faceCount = 0;

    static void Append(std::vector<double>& row, Vector v) { row.insert(row.end(), {v.x, v.y, v.z}); }
public:
    Cloth() = default;
    Cloth(const Cloth&) = delete;
    Cloth& operator=(const Cloth&) = delete;
    ~Cloth() { Close(); }

    PhysZStatus Open(const ClothPattern& p)
    {
        if (handle) return PHYSZ_LIMIT;
        uint32_t selected = 0;
        if (physz_negotiate(1, 1, &selected) != PHYSZ_OK || selected != 1) return PHYSZ_VERSION;
        std::vector<double> row(7);
        PhysZStatus status = physz_v1_cloth_fabric(p.fabric, row.data());
        if (status != PHYSZ_OK) return status;
        if (p.verticesCm.size() > 4225 || p.triangles.size() > 3 * 8192 || p.pins.size() > 4225 ||
            p.seams.size() > 3 * 8192) return PHYSZ_PRESET;
        for (double word : {p.gravityCmPerS2 / 100, p.thicknessCm / 100, double(p.substeps), double(p.flags),
                double(p.verticesCm.size()), p.triangles.size() / 3.0, double(p.pins.size()), p.seams.size() / 2.0})
            row.push_back(word);
        for (Vector v : p.verticesCm) Append(row, Meters(v));
        for (const auto* ids : {&p.triangles, &p.pins, &p.seams}) row.insert(row.end(), ids->begin(), ids->end());
        status = physz_v1_cloth_create(row.data(), static_cast<uint32_t>(row.size()), &handle);
        if (status == PHYSZ_OK) {
            vertexCount = p.verticesCm.size();
            faceCount = p.triangles.size();
        }
        return status;
    }
    PhysZStatus Stage(const ClothPose& p)
    {
        if (p.pinsCm.size() > vertexCount) return PHYSZ_PRESET;
        std::vector<double> row{double(p.hasWind)};
        Append(row, Meters(p.windCmPerS));
        row.push_back(p.hasSphere);
        Append(row, Meters(p.sphereCm));
        row.insert(row.end(), {p.sphereRadiusCm / 100, p.rainKg, p.heatJ});
        for (Vector v : p.pinsCm) Append(row, Meters(v));
        return physz_v1_cloth_stage(handle, row.data(), static_cast<uint32_t>(row.size()));
    }
    struct Limb { Vector fromCm, toCm; double fromRadiusCm = 0, toRadiusCm = 0; };
    // Up to 64 tapered capsules. They stay until replaced.
    PhysZStatus Limbs(const std::vector<Limb>& body)
    {
        if (body.size() > 64) return PHYSZ_PRESET;
        std::vector<double> rows;
        for (const Limb& limb : body) {
            Append(rows, Meters(limb.fromCm));
            rows.push_back(limb.fromRadiusCm / 100);
            Append(rows, Meters(limb.toCm));
            rows.push_back(limb.toRadiusCm / 100);
        }
        return physz_v1_cloth_limbs(handle, rows.data(), static_cast<uint32_t>(body.size()));
    }
    PhysZStatus Step(double seconds) { return physz_v1_cloth_step(handle, seconds); }
    // Summary order follows physz_v1_cloth_read.
    PhysZStatus Read(std::vector<Vector>& verticesCm, std::array<double, 19>& summary) const
    {
        if (!handle) return PHYSZ_INVALID_HANDLE;
        std::vector<double> xyz(3 * vertexCount);
        const auto status = physz_v1_cloth_read(handle, xyz.data(), static_cast<uint32_t>(xyz.size()), summary.data());
        if (status != PHYSZ_OK) return status;
        verticesCm.resize(vertexCount);
        for (size_t i = 0; i < vertexCount; ++i)
            verticesCm[i] = Centimeters({xyz[3*i], xyz[3*i + 1], xyz[3*i + 2]});
        return status;
    }
    // Counterclockwise fronts on screen, before any host winding rule.
    PhysZStatus Triangles(std::vector<uint32_t>& faces) const
    {
        if (!handle) return PHYSZ_INVALID_HANDLE;
        faces.resize(faceCount);
        return physz_v1_cloth_triangles(handle, faces.data(), static_cast<uint32_t>(faceCount));
    }
    PhysZStatus Close()
    {
        if (!handle) return PHYSZ_OK;
        const auto status = physz_v1_cloth_destroy(handle);
        if (status == PHYSZ_OK) handle = 0;
        return status;
    }
};
}
