#pragma once
#include "PhysZField.h"
#include "PhysZContacts.h"
#include <algorithm>
#include <limits>
#include "PhysZBag.h"
#include "PhysZCloth.h"
#include "PhysZSchedule.h"
#include "PhysZShot.h"
#include "PhysZSurfaces.h"
#include "PhysZFixture.h"
#include <cmath>


#define PHYSZ_REQUIRE(expr) do { if (!(expr)) return __LINE__; } while (false)
inline int PhysZClothCheck()
{
    using namespace PhysZ;
    Cloth cloth;
    int compared = 0;
    std::vector<Vector> vertices;
    std::array<double, 19> summary;
    const double* cursor = PhysZClothFixture;
    const double* end = cursor + sizeof(PhysZClothFixture) / sizeof(double);
    while (cursor < end) {
        const int kind = static_cast<int>(*cursor++);
        const auto count = static_cast<size_t>(*cursor++);
        const double* row = cursor;
        cursor += count;
        PHYSZ_REQUIRE(cursor <= end);
        const auto point = [&](size_t i) { return Centimeters({row[i], row[i+1], row[i+2]}); };
        if (kind == 0) {
            ClothPattern p;
            p.fabric = 2;
            p.gravityCmPerS2 = 100*row[7];
            p.thicknessCm = 100*row[8];
            p.substeps = static_cast<uint32_t>(row[9]);
            p.flags = static_cast<uint32_t>(row[10]);
            size_t at = 15;
            for (int i = 0; i < row[11]; ++i, at += 3) p.verticesCm.push_back(point(at));
            const auto take = [&](std::vector<uint32_t>& ids, double n) {
                for (int i = 0; i < n; ++i) ids.push_back(static_cast<uint32_t>(row[at++]));
            };
            take(p.triangles, 3*row[12]);
            take(p.pins, row[13]);
            take(p.seams, 2*row[14]);
            PHYSZ_REQUIRE(at == count);
            if (compared) PHYSZ_REQUIRE(cloth.Close() == PHYSZ_OK);
            PHYSZ_REQUIRE(cloth.Read(vertices, summary) == PHYSZ_INVALID_HANDLE);
            PHYSZ_REQUIRE(cloth.Open(p) == PHYSZ_OK && cloth.Open(p) == PHYSZ_LIMIT);
            std::vector<uint32_t> faces;
            PHYSZ_REQUIRE(cloth.Triangles(faces) == PHYSZ_OK && faces.size() == p.triangles.size());
        } else if (kind == 1) {
            ClothPose p;
            p.hasWind = row[0] != 0;
            p.windCmPerS = point(1);
            p.hasSphere = row[4] != 0;
            p.sphereCm = point(5);
            p.sphereRadiusCm = 100*row[8];
            p.rainKg = row[9];
            p.heatJ = row[10];
            for (size_t i = 11; i < count; i += 3) p.pinsCm.push_back(point(i));
            PHYSZ_REQUIRE(cloth.Stage(p) == PHYSZ_OK);
            PHYSZ_REQUIRE(cloth.Step(1) == PHYSZ_STEP && cloth.Step(1./60) == PHYSZ_OK);
        } else if (kind == 4) {
            std::vector<Cloth::Limb> body;
            for (size_t i = 0; i < count; i += 8) body.push_back({point(i), point(i+4), 100*row[i+3], 100*row[i+7]});
            PHYSZ_REQUIRE(cloth.Limbs(std::vector<Cloth::Limb>(65)) == PHYSZ_PRESET);
            PHYSZ_REQUIRE(cloth.Limbs(body) == PHYSZ_OK);
        } else if (kind == 2) {
            PHYSZ_REQUIRE(cloth.Read(vertices, summary) == PHYSZ_OK);
            // Centimetres round the input by 1e-17 m. A loose swinging sheet
            // grows that to 6e-7 m in 90 ticks.
            for (size_t i = 0; i < count; ++i) PHYSZ_REQUIRE(std::abs(summary[i] - row[i]) < 1e-6);
            ++compared;
        } else {
            PHYSZ_REQUIRE(cloth.Read(vertices, summary) == PHYSZ_OK && 3*vertices.size() == count);
            for (size_t i = 0; i < vertices.size(); ++i) {
                const auto expected = point(3*i);
                PHYSZ_REQUIRE(std::abs(vertices[i].x - expected.x) < 1e-4);
                PHYSZ_REQUIRE(std::abs(vertices[i].y - expected.y) < 1e-4);
                PHYSZ_REQUIRE(std::abs(vertices[i].z - expected.z) < 1e-4);
            }
            ++compared;
        }
    }
    PHYSZ_REQUIRE(compared == 12 && cloth.Close() == PHYSZ_OK && cloth.Step(1./60) == PHYSZ_INVALID_HANDLE);
    const auto surface = [](PhysZStatus (*solve)(const std::vector<double>&, std::vector<double>&),
        const double* row, size_t inputs, const std::vector<size_t>& picked) {
        std::vector<double> out;
        if (solve({row, row + inputs - 1}, out) == PHYSZ_OK || !out.empty()) return false;
        if (solve({row, row + inputs}, out) != PHYSZ_OK) return false;
        for (size_t i = 0; i < picked.size(); ++i)
            if (!(std::abs(out.at(picked[i]) - row[inputs + i]) < 1e-12)) return false;
        return true;
    };
    PHYSZ_REQUIRE(surface(Waves, PhysZ_waves, 11, {5,6,7,8,9,10}));
    PHYSZ_REQUIRE(surface(Ripple, PhysZ_ripple, 9, {0,1,2,3}));
    PHYSZ_REQUIRE(surface(Runoff, PhysZ_runoff, 17, {0,5,8}));
    PHYSZ_REQUIRE(surface(Erosion, PhysZ_erosion, 20, {7,8,9,10,11}));
    std::vector<double> drop;
    PHYSZ_REQUIRE(Splash({2, 9.81, 0.4, 0.08, 9, 5}, drop) == PHYSZ_OK && drop.size() == 72 && drop[3] > 0.006);
    PHYSZ_REQUIRE(Splash({2, 9.81, 0.4, 0.08, 9}, drop) != PHYSZ_OK);
    // Kernel, input count, inputs, output count (0 when rejected), outputs.
    for (const double* at = PhysZ_storage; at != std::end(PhysZ_storage);) {
        const int kernel = static_cast<int>(*at++);
        const std::vector<double> input(at + 1, at + 1 + static_cast<int>(*at));
        at += 1 + input.size();
        const std::vector<double> expected(at + 1, at + 1 + static_cast<int>(*at));
        at += 1 + expected.size();
        std::vector<double> out;
        constexpr decltype(&Basin) solve[] = {Basin, Melt, Patch, Hillside, Forcing, Landscape, Breeze, WindWaves, Flame, Steam,
            Hearth, Patter, Gloss, Incandescence, Haze, Pour, Drench, Wrinkles, Blaze, Jet, Rinse};
        const auto status = solve[kernel](input, out);
        PHYSZ_REQUIRE((status == PHYSZ_OK) == !expected.empty());
        // A dry landscape leaves the rest of its sample budget at zero.
        PHYSZ_REQUIRE(kernel == 5 ? out.size() >= expected.size() : out.size() == expected.size());
        for (size_t i = 0; i < out.size(); ++i)
        {
            const double want = i < expected.size() ? expected[i] : 0;
            PHYSZ_REQUIRE(std::abs(out[i] - want) < 1e-9 || (std::isnan(out[i]) && std::isnan(want)));
        }
    }
    std::array<double, 4> sand{};
    PHYSZ_REQUIRE(Material("loose@1", sand) == PHYSZ_OK && sand[3] == 1400);
    PHYSZ_REQUIRE(Material("loose@2", sand) == PHYSZ_PRESET && sand[3] == 1400);
    SphereShot level;
    ShotState leveled;
    double center = 0;
    PHYSZ_REQUIRE(level.Aim({8, 0, 0.25, 0.125, 2, 0.5, 1, 0, 14}) == PHYSZ_OK);
    PHYSZ_REQUIRE(level.Center(4, center) == PHYSZ_OK && std::abs(center - 150) < 1e-9);
    PHYSZ_REQUIRE(level.Advance(90, leveled) == PHYSZ_OK && std::abs(leveled.firstContactYCm - 350) < 1e-7);
    SphereShot shot;
    ShotState state;
    double depth = 0, offset = 1;
    PHYSZ_REQUIRE(shot.Open({8, 0, 0.25, 0.125, 2, 0.5, 1, 1, 0, 14}) == PHYSZ_OK);
    PHYSZ_REQUIRE(shot.SandDepth(200, depth) == PHYSZ_OK && std::abs(depth - 4) < 1e-12);
    PHYSZ_REQUIRE(shot.SandOffset(depth, {0,350,0}, offset) == PHYSZ_OK && offset == 0);
    PHYSZ_REQUIRE(shot.Advance(121, state) == PHYSZ_LIMIT && shot.Advance(90, state) == PHYSZ_OK);
    PHYSZ_REQUIRE(std::abs(state.firstContactYCm - 350) < 1e-7 && std::abs(state.bottomCm.y - 493.75) < 1e-7 && state.impacts == 1);
    PHYSZ_REQUIRE(shot.SandOffset(depth, {0,350,0}, offset) == PHYSZ_OK && offset < -3);
    PHYSZ_REQUIRE(shot.Close() == PHYSZ_OK && shot.Advance(0, state) == PHYSZ_INVALID_HANDLE);
    return 0;
}

inline int PhysZPlayerCheck()
{
    using namespace PhysZ;
    if (const int failure = PhysZClothCheck()) return failure;
    const double* cursor = PhysZContactFixture;
    const double* end = cursor + sizeof(PhysZContactFixture) / sizeof(double);
    for (int i = 0; i < 80; ++i) {
        PHYSZ_REQUIRE(cursor < end);
        const auto count = static_cast<int>(*cursor++);
        PHYSZ_REQUIRE(count > 0 && count <= (end - cursor) / 2);
        std::vector<double> bodies(cursor, cursor + count);
        PHYSZ_REQUIRE(StepSphereContacts(bodies, 60, 0) == PHYSZ_STEP);
        PHYSZ_REQUIRE(std::equal(bodies.begin(), bodies.end(), cursor));
        cursor += count;
        PHYSZ_REQUIRE(StepSphereContacts(bodies, 60, 65536) == PHYSZ_OK);
        for (double value : bodies)
            PHYSZ_REQUIRE(std::abs(value - *cursor++) < 1e-10);
    }
    PHYSZ_REQUIRE(cursor == end);
    static_assert(sizeof(PhysZFieldFixture) == 20 * sizeof(double));
    const auto& row = PhysZFieldFixture;
    std::array<double, 12> header;
    std::copy_n(row, header.size(), header.begin());
    const std::vector<double> points{row[12],row[13],row[14],row[15]};
    std::vector<double> original, following;
    for (int pass = 0; pass < 2; ++pass) {
        FieldFrame field;
        std::array<double, 2> pair;
        std::vector<double> tile;
        PHYSZ_REQUIRE(field.Sample({0,0}, tile) == PHYSZ_INVALID_HANDLE);
        PHYSZ_REQUIRE(field.Open(header) == PHYSZ_OK);
        PHYSZ_REQUIRE(field.Coefficients(pair) == PHYSZ_OK);
        PHYSZ_REQUIRE(std::abs(pair[0]-row[16]) <= 1e-12 && std::abs(pair[1]-row[17]) <= 1e-12);
        PHYSZ_REQUIRE(field.Sample(points, tile) == PHYSZ_OK);
        PHYSZ_REQUIRE(std::abs(tile[0]-row[18]) <= 1e-12 && std::abs(tile[1]-row[19]) <= 1e-12);
        const auto first = tile;
        PHYSZ_REQUIRE(field.Sample({-2,1}, tile) == PHYSZ_OK);
        const auto prior = tile;
        PHYSZ_REQUIRE(field.Sample({std::numeric_limits<double>::quiet_NaN(),0}, tile) == PHYSZ_STEP);
        PHYSZ_REQUIRE(tile == prior);
        PHYSZ_REQUIRE(field.Sample({row[14],row[15],row[12],row[13]}, tile) == PHYSZ_OK);
        PHYSZ_REQUIRE(tile[0] == first[1] && tile[1] == first[0]);
        auto next = header;
        next[2] += 1;
        next[10] = pair[0];
        next[11] = pair[1];
        FieldFrame successor;
        PHYSZ_REQUIRE(successor.Open(next) == PHYSZ_OK);
        PHYSZ_REQUIRE(successor.Sample(points, tile) == PHYSZ_OK);
        if (pass == 0) {
            original = first;
            following = tile;
        } else {
            PHYSZ_REQUIRE(first == original && tile == following);
        }
    }
    ScheduleDiagnostic diag;
    PHYSZ_REQUIRE(DiagnoseSchedule({"view","wind","cloth"},
        {2,0,1,0, 1,0,0,1, 1,0,1,0}, diag) == PHYSZ_OK);
    PHYSZ_REQUIRE(diag.Kind == PHYSZ_SCHEDULE_CYCLE);
    PHYSZ_REQUIRE(diag.Path == std::vector<std::string>({"wind","cloth","wind"}));
    PHYSZ_REQUIRE(DiagnoseSchedule({"load","hit"}, {0,0,1, 1,0,0}, diag) == PHYSZ_OK);
    PHYSZ_REQUIRE(diag.Kind == PHYSZ_SCHEDULE_PHASE);
    PHYSZ_REQUIRE(diag.Path == std::vector<std::string>({"load","hit"}));
    PHYSZ_REQUIRE(DiagnoseSchedule({"x","x"}, {0,0,0, 0,0,0}, diag) == PHYSZ_PRESET);
    PHYSZ_REQUIRE(DiagnoseSchedule({"load"}, {0,2}, diag) == PHYSZ_PRESET);
    PHYSZ_REQUIRE(DiagnoseSchedule({"load"}, {0}, diag) == PHYSZ_PRESET);
    PHYSZ_REQUIRE(diag.Kind == PHYSZ_SCHEDULE_PHASE);
    PHYSZ_REQUIRE(diag.Path == std::vector<std::string>({"load","hit"}));
    PHYSZ_REQUIRE(DiagnoseSchedule({"load"}, {0,0}, diag) == PHYSZ_OK);
    PHYSZ_REQUIRE(diag.Kind == PHYSZ_SCHEDULE_VALID && diag.Path.empty());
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
    for (int side = -1; side <= 1; side += 2) {
        SuspendedBag bag;
        BagState hit{};
        PHYSZ_REQUIRE(bag.Open(0, 900, 46) == PHYSZ_PRESET);
        PHYSZ_REQUIRE(bag.Open(35, 900, 46) == PHYSZ_OK);
        PHYSZ_REQUIRE(bag.Open(35, 900, 46) == PHYSZ_LIMIT);
        PHYSZ_REQUIRE(bag.Strike(36, 120, 4*side) == PHYSZ_OK);
        PHYSZ_REQUIRE(bag.Advance(-1, hit) == PHYSZ_LIMIT);
        PHYSZ_REQUIRE(bag.Advance(4294967297LL, hit) == PHYSZ_LIMIT);
        PHYSZ_REQUIRE(bag.Advance(1, hit) == PHYSZ_OK);
        const double dentCm = 100*3.6*(1-46.0/240)/240;
        const double twist = 36*0.04/(35*0.0162)*(1-3.0/240)/240;
        PHYSZ_REQUIRE(std::abs(hit.twistZRad - side*twist) < 1e-12);
        PHYSZ_REQUIRE(hit.swingXRad > 0 && hit.centerCm.x == 0);
        PHYSZ_REQUIRE(std::abs(hit.centerCm.y - 120*std::sin(hit.swingXRad)) < 1e-10);
        PHYSZ_REQUIRE(std::abs(hit.centerCm.z + 120*std::cos(hit.swingXRad)) < 1e-10);
        PHYSZ_REQUIRE(hit.heightBelowPivotCm == 120 && hit.offsetXCm == 4*side);
        PHYSZ_REQUIRE(std::abs(hit.dentCm - dentCm) < 1e-10 && hit.peakCm == hit.dentCm);
        Vector delta{};
        PHYSZ_REQUIRE(bag.Displacement({4.0*side,-18,-120}, delta) == PHYSZ_OK);
        PHYSZ_REQUIRE(delta.x == 0 && delta.z == 0 && std::abs(delta.y - dentCm) < 1e-10);
        for (int j=0; j<20; ++j) PHYSZ_REQUIRE(bag.Advance(240, hit) == PHYSZ_OK);
        PHYSZ_REQUIRE(std::abs(hit.swingXRad) < 0.01 && std::abs(hit.dentCm) < 0.01);
        if (side > 0) {
            PHYSZ_REQUIRE(bag.Close() == PHYSZ_OK && bag.Close() == PHYSZ_OK);
            PHYSZ_REQUIRE(bag.Advance(0, hit) == PHYSZ_INVALID_HANDLE);
        }
    }
    return 0;
}
#undef PHYSZ_REQUIRE
