#include "physz.h"
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/godot.hpp>
#include <utility>

using namespace godot;

class PhysZThermal : public RefCounted {
    GDCLASS(PhysZThermal, RefCounted)
    PhysZHandle handle = 0;

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("open", "json"), &PhysZThermal::open);
        ClassDB::bind_method(D_METHOD("step"), &PhysZThermal::step);
        ClassDB::bind_method(D_METHOD("snapshot"), &PhysZThermal::snapshot);
        ClassDB::bind_method(D_METHOD("close"), &PhysZThermal::close);
    }

public:
    int open(const String &json) {
        if (handle) return PHYSZ_LIMIT;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) return PHYSZ_VERSION;
        const auto bytes = json.utf8();
        return physz_v1_create(reinterpret_cast<const uint8_t *>(bytes.get_data()),
                               bytes.length(), &handle);
    }
    int step() { return physz_v1_step(handle); }
    Dictionary snapshot() {
        Dictionary result;
        uint32_t count = 0;
        uint64_t tick = 0;
        int status = physz_v1_read(handle, nullptr, 0, &count, &tick);
        if (status == PHYSZ_SHORT_BUFFER) {
            PackedFloat64Array values;
            values.resize(count);
            status = physz_v1_read(handle, values.ptrw(), count, &count, &tick);
            if (status == PHYSZ_OK) {
                result["tick"] = tick;
                result["kelvin"] = values;
            }
        }
        result["status"] = status;
        return result;
    }
    int close() {
        if (!handle) return PHYSZ_OK;
        int status = physz_v1_destroy(handle);
        if (!status) handle = 0;
        return status;
    }
    ~PhysZThermal() override { close(); }
};

class PhysZBag : public RefCounted {
    GDCLASS(PhysZBag, RefCounted)
    PhysZHandle handle = 0;

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("open", "mass_kg", "spring", "damping"), &PhysZBag::open);
        ClassDB::bind_method(D_METHOD("strike", "impulse_ns", "height_m", "offset_m"), &PhysZBag::strike);
        ClassDB::bind_method(D_METHOD("advance", "ticks"), &PhysZBag::advance);
        ClassDB::bind_method(D_METHOD("displacement", "x", "y", "z"), &PhysZBag::displacement);
        ClassDB::bind_method(D_METHOD("close"), &PhysZBag::close);
    }

public:
    int open(double mass, double spring, double damping) {
        if (handle) return PHYSZ_LIMIT;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) return PHYSZ_VERSION;
        return physz_v1_bag_create(mass, spring, damping, &handle);
    }
    int strike(double impulse, double height, double offset) {
        return physz_v1_bag_strike(handle, impulse, height, offset);
    }
    Dictionary advance(int64_t ticks) {
        Dictionary result;
        double state[8];
        int status = ticks < 0 || ticks > 240 ? PHYSZ_LIMIT :
            physz_v1_bag_advance(handle, static_cast<uint32_t>(ticks), state);
        result["status"] = status;
        if (!status) {
            const char *keys[] = {"angle", "twist", "dent", "peak", "x", "y", "height", "offset"};
            for (int i = 0; i < 8; ++i) result[keys[i]] = state[i];
        }
        return result;
    }
    Dictionary displacement(double x, double y, double z) {
        Dictionary result;
        double dx;
        int status = physz_v1_bag_displacement(handle, x, y, z, &dx);
        result["status"] = status;
        if (!status) result["dx"] = dx;
        return result;
    }
    int close() {
        if (!handle) return PHYSZ_OK;
        int status = physz_v1_bag_destroy(handle);
        if (!status) handle = 0;
        return status;
    }
    ~PhysZBag() override { close(); }
};

class PhysZSchedule : public RefCounted {
    GDCLASS(PhysZSchedule, RefCounted)
protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("diagnose", "ids", "graph"), &PhysZSchedule::diagnose);
    }
public:
    Dictionary diagnose(const PackedStringArray &ids, const PackedByteArray &graph) {
        Dictionary result;
        result["status"] = PHYSZ_PRESET;
        const auto n = ids.size();
        if (n < 1 || n > 256 || graph.size() != n * (n + 1)) return result;
        for (int i = 0; i < n; ++i)
            if (ids[i].strip_edges().is_empty() || ids.find(ids[i]) != i) return result;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) {
            result["status"] = PHYSZ_VERSION;
            return result;
        }
        uint32_t words[259];
        int status = physz_v1_schedule_diagnose(n, graph.ptr(), graph.size(), words, 259);
        result["status"] = status;
        if (status) return result;
        PackedStringArray path;
        for (uint32_t i = 0; i < words[1]; ++i) path.push_back(ids[words[i + 2]]);
        result["kind"] = words[0];
        result["path"] = path;
        return result;
    }
};

class PhysZSphereContacts : public RefCounted {
    GDCLASS(PhysZSphereContacts, RefCounted)
protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("step", "rows", "hz", "max_pairs"), &PhysZSphereContacts::step);
    }
public:
    Dictionary step(PackedFloat64Array rows, int64_t hz, int64_t limit) {
        Dictionary result;
        int status = PHYSZ_PRESET;
        if (hz > 0 && hz <= UINT32_MAX && limit >= 0 && limit <= UINT32_MAX &&
            !rows.is_empty() && rows.size() <= UINT32_MAX && rows.size() % 10 == 0)
            status = physz_v1_contact_step(rows.ptrw(), rows.size(), hz, limit);
        result["status"] = status;
        result["rows"] = rows;
        return result;
    }
};

class PhysZFieldFrame : public RefCounted {
    GDCLASS(PhysZFieldFrame, RefCounted)
    PackedFloat64Array parameters;

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("open", "header"), &PhysZFieldFrame::open);
        ClassDB::bind_method(D_METHOD("sample", "xz"), &PhysZFieldFrame::sample);
    }

public:
    Dictionary open(const PackedFloat64Array &header) {
        Dictionary result;
        result["status"] = PHYSZ_PRESET;
        if (!parameters.is_empty() || header.size() != 12) return result;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) {
            result["status"] = PHYSZ_VERSION;
            return result;
        }
        double pair[2];
        int status = physz_v1_field(header.ptr(), 12, pair, 2);
        result["status"] = status;
        if (status == PHYSZ_OK) {
            parameters = header.slice(6, 10);
            parameters.push_back(pair[0]);
            parameters.push_back(pair[1]);
            result["a"] = pair[0];
            result["b"] = pair[1];
        }
        return result;
    }

    Dictionary sample(const PackedFloat64Array &xz) const {
        Dictionary result;
        result["status"] = PHYSZ_PRESET;
        if (parameters.is_empty() || xz.is_empty() || xz.size() % 2 || xz.size() > UINT32_MAX - 6)
            return result;
        PackedFloat64Array input = parameters, values;
        input.append_array(xz);
        if (input.size() != xz.size() + 6 || values.resize(xz.size() / 2) != OK)
            return result;
        int status = physz_v1_field_sample(input.ptr(), input.size(), values.ptrw(), values.size());
        result["status"] = status;
        if (status == PHYSZ_OK) result["values"] = values;
        return result;
    }
};

// Input and summary use PhysZ axes, which match Godot. vertices() and
// triangles() are ready for an ArrayMesh.
class PhysZCloth : public RefCounted {
    GDCLASS(PhysZCloth, RefCounted)
    PhysZHandle handle = 0;
    int64_t vertex_count = 0, face_count = 0;

protected:
    static void _bind_methods() {
        ClassDB::bind_static_method("PhysZCloth", D_METHOD("pattern", "fabric", "gravity", "thickness_m",
            "substeps", "flags", "positions", "triangles", "pins", "seams"), &PhysZCloth::pattern);
        ClassDB::bind_method(D_METHOD("open", "pattern"), &PhysZCloth::open);
        ClassDB::bind_method(D_METHOD("stage", "pose"), &PhysZCloth::stage);
        ClassDB::bind_method(D_METHOD("limbs", "rows"), &PhysZCloth::limbs);
        ClassDB::bind_method(D_METHOD("step", "seconds"), &PhysZCloth::step);
        ClassDB::bind_method(D_METHOD("read"), &PhysZCloth::read);
        ClassDB::bind_method(D_METHOD("triangles"), &PhysZCloth::triangles);
        ClassDB::bind_method(D_METHOD("close"), &PhysZCloth::close);
    }

public:
    // Packed create row, empty for an unknown fabric. See physz.h.
    static PackedFloat64Array pattern(int64_t fabric, double gravity, double thickness, int64_t substeps,
            int64_t flags, const PackedFloat64Array &positions, const PackedInt32Array &triangles,
            const PackedInt32Array &pins, const PackedInt32Array &seams) {
        PackedFloat64Array row;
        double words[7];
        if (fabric < 0 || fabric > UINT32_MAX ||
            physz_v1_cloth_fabric(static_cast<uint32_t>(fabric), words)) return row;
        for (double word : words) row.push_back(word);
        for (double word : {gravity, thickness, double(substeps), double(flags), positions.size() / 3.0,
                triangles.size() / 3.0, double(pins.size()), seams.size() / 2.0}) row.push_back(word);
        row.append_array(positions);
        for (const auto &ids : {triangles, pins, seams})
            for (int64_t i = 0; i < ids.size(); ++i) row.push_back(ids[i]);
        return row;
    }
    int open(const PackedFloat64Array &row) {
        if (handle) return PHYSZ_LIMIT;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) return PHYSZ_VERSION;
        if (row.is_empty() || row.size() > UINT32_MAX) return PHYSZ_PRESET;
        const int status = physz_v1_cloth_create(row.ptr(), row.size(), &handle);
        if (!status) {
            vertex_count = row[11];
            face_count = row[12];
        }
        return status;
    }
    int stage(const PackedFloat64Array &pose) {
        if (pose.is_empty() || pose.size() > UINT32_MAX) return PHYSZ_PRESET;
        return physz_v1_cloth_stage(handle, pose.ptr(), pose.size());
    }
    int limbs(const PackedFloat64Array &rows) {
        if (rows.size() % 8 || rows.size() > 512) return PHYSZ_PRESET;
        return physz_v1_cloth_limbs(handle, rows.ptr(), rows.size() / 8);
    }
    int step(double seconds) { return physz_v1_cloth_step(handle, seconds); }
    Dictionary read() const {
        Dictionary result;
        PackedFloat64Array positions, summary;
        positions.resize(3 * vertex_count);
        summary.resize(19);
        const int status = handle ? physz_v1_cloth_read(handle, positions.ptrw(), positions.size(),
            summary.ptrw()) : PHYSZ_INVALID_HANDLE;
        result["status"] = status;
        if (status) return result;
        PackedVector3Array vertices;
        vertices.resize(vertex_count);
        auto *out = vertices.ptrw();
        const double *xyz = positions.ptr();
        for (int64_t i = 0; i < vertex_count; ++i, xyz += 3) out[i] = Vector3(xyz[0], xyz[1], xyz[2]);
        result["positions"] = positions;
        result["vertices"] = vertices;
        result["summary"] = summary;
        return result;
    }
    // Clockwise fronts, as Godot expects. Empty without a live world.
    PackedInt32Array triangles() const {
        PackedInt32Array faces;
        if (!handle) return faces;
        faces.resize(3 * face_count);
        auto *ids = faces.ptrw();
        if (physz_v1_cloth_triangles(handle, reinterpret_cast<uint32_t *>(ids), faces.size()))
            return PackedInt32Array();
        for (int64_t i = 0; i < faces.size(); i += 3) std::swap(ids[i + 1], ids[i + 2]);
        return faces;
    }
    int close() {
        if (!handle) return PHYSZ_OK;
        const int status = physz_v1_cloth_destroy(handle);
        if (!status) handle = 0;
        return status;
    }
    ~PhysZCloth() override { close(); }
};

class PhysZShot : public RefCounted {
    GDCLASS(PhysZShot, RefCounted)
    PhysZHandle handle = 0;

protected:
    static void _bind_methods() {
        ClassDB::bind_method(D_METHOD("open", "input"), &PhysZShot::open);
        ClassDB::bind_method(D_METHOD("aim", "input"), &PhysZShot::aim);
        ClassDB::bind_method(D_METHOD("advance", "ticks"), &PhysZShot::advance);
        ClassDB::bind_method(D_METHOD("center", "depth_m"), &PhysZShot::center);
        ClassDB::bind_method(D_METHOD("sand_depth", "stopping_mps2"), &PhysZShot::sand_depth);
        ClassDB::bind_method(D_METHOD("sand_offsets", "depth_m", "xz"), &PhysZShot::sand_offsets);
        ClassDB::bind_method(D_METHOD("close"), &PhysZShot::close);
    }

public:
    // Ten launch values in the order of physz_v1_shot_create.
    int open(const PackedFloat64Array &input) {
        if (handle) return PHYSZ_LIMIT;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) return PHYSZ_VERSION;
        return input.size() == 10 ? physz_v1_shot_create(input.ptr(), &handle) : PHYSZ_PRESET;
    }
    // Nine values: the direction becomes one elevation angle in degrees.
    int aim(const PackedFloat64Array &input) {
        if (handle) return PHYSZ_LIMIT;
        uint32_t abi = 0;
        if (physz_negotiate(1, 1, &abi) || abi != 1) return PHYSZ_VERSION;
        return input.size() == 9 ? physz_v1_shot_aim(input.ptr(), &handle) : PHYSZ_PRESET;
    }
    // Sphere centre above the undisturbed plane, lowered by its own imprint.
    Dictionary center(double depth) const {
        Dictionary result;
        double height;
        const int status = physz_v1_shot_center(handle, depth, &height);
        result["status"] = status;
        if (!status) result["height"] = height;
        return result;
    }
    Dictionary advance(int64_t ticks) {
        Dictionary result;
        PackedFloat64Array state;
        state.resize(11);
        const int status = ticks < 0 || ticks > 120 ? PHYSZ_LIMIT :
            physz_v1_shot_advance(handle, static_cast<uint32_t>(ticks), state.ptrw());
        result["status"] = status;
        if (!status) result["state"] = state;
        return result;
    }
    Dictionary sand_depth(double stopping) const {
        Dictionary result;
        double depth;
        const int status = physz_v1_shot_depth(handle, stopping, &depth);
        result["status"] = status;
        if (!status) result["depth"] = depth;
        return result;
    }
    // One signed height change per x,z pair.
    Dictionary sand_offsets(double depth, const PackedFloat64Array &xz) const {
        Dictionary result;
        PackedFloat64Array values;
        values.resize(xz.size() / 2);
        int status = xz.size() % 2 ? PHYSZ_PRESET : PHYSZ_OK;
        for (int64_t i = 0; !status && i < values.size(); ++i)
            status = physz_v1_shot_offset(handle, depth, xz[2 * i], xz[2 * i + 1], values.ptrw() + i);
        result["status"] = status;
        if (!status) result["values"] = values;
        return result;
    }
    int close() {
        if (!handle) return PHYSZ_OK;
        const int status = physz_v1_shot_destroy(handle);
        if (!status) handle = 0;
        return status;
    }
    ~PhysZShot() override { close(); }
};

// Water and soil grids as packed SI rows, listed in physz.h. Empty on rejection.
class PhysZSurfaces : public RefCounted {
    GDCLASS(PhysZSurfaces, RefCounted)
    using Kernel = PhysZStatus (*)(const double *, uint32_t, double *, uint32_t);
    static PackedFloat64Array solve(Kernel kernel, const PackedFloat64Array &input, int64_t size) {
        PackedFloat64Array output;
        if (size <= 0 || size > 1 << 24 || output.resize(size) != OK ||
            kernel(input.ptr(), input.size(), output.ptrw(), size)) return PackedFloat64Array();
        return output;
    }

protected:
    static void _bind_methods() {
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("waves", "input"), &PhysZSurfaces::waves);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("ripple", "input"), &PhysZSurfaces::ripple);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("runoff", "input"), &PhysZSurfaces::runoff);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("erosion", "input"), &PhysZSurfaces::erosion);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("basin", "input"), &PhysZSurfaces::basin);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("melt", "input"), &PhysZSurfaces::melt);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("patch", "input"), &PhysZSurfaces::patch);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("hillside", "input"), &PhysZSurfaces::hillside);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("forcing", "input"), &PhysZSurfaces::forcing);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("landscape", "input"), &PhysZSurfaces::landscape);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("breeze", "input"), &PhysZSurfaces::breeze);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("wind_waves", "input"), &PhysZSurfaces::wind_waves);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("flame", "input"), &PhysZSurfaces::flame);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("steam", "input"), &PhysZSurfaces::steam);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("hearth", "input"), &PhysZSurfaces::hearth);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("blaze", "input"), &PhysZSurfaces::blaze);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("jet", "input"), &PhysZSurfaces::jet);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("rinse", "input"), &PhysZSurfaces::rinse);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("patter", "input"), &PhysZSurfaces::patter);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("haze", "input"), &PhysZSurfaces::haze);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("gloss", "input"), &PhysZSurfaces::gloss);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("incandescence", "input"), &PhysZSurfaces::incandescence);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("pour", "input"), &PhysZSurfaces::pour);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("drench", "input"), &PhysZSurfaces::drench);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("wrinkles", "input"), &PhysZSurfaces::wrinkles);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("wetness", "input"), &PhysZSurfaces::wetness);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("material", "profile"), &PhysZSurfaces::material);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("splash", "input"), &PhysZSurfaces::splash);
        ClassDB::bind_static_method("PhysZSurfaces", D_METHOD("plunge", "input"), &PhysZSurfaces::plunge);
    }
    // Sample count per axis or radius. Zero outside the kernel limits.
    static int64_t samples(const PackedFloat64Array &input) {
        return input.size() > 5 && input[5] >= 0 && input[5] <= 4096 ? int64_t(input[5]) : 0;
    }

public:
    static PackedFloat64Array waves(const PackedFloat64Array &input) {
        const int64_t n = samples(input);
        return n > 256 ? PackedFloat64Array() : solve(physz_v1_waves, input, input.size() - 6 + 3 * n * n);
    }
    static PackedFloat64Array ripple(const PackedFloat64Array &input) {
        return solve(physz_v1_ripple, input, 2 * samples(input));
    }
    static PackedFloat64Array runoff(const PackedFloat64Array &input) {
        return solve(physz_v1_runoff, input, input.size() - 7);
    }
    static PackedFloat64Array erosion(const PackedFloat64Array &input) {
        return solve(physz_v1_erosion, input, input.size() - 8);
    }
    static PackedFloat64Array basin(const PackedFloat64Array &input) { return solve(physz_v1_basin, input, 4); }
    static PackedFloat64Array melt(const PackedFloat64Array &input) { return solve(physz_v1_melt, input, 4); }
    static PackedFloat64Array patch(const PackedFloat64Array &input) { return solve(physz_v1_patch, input, 6); }
    static PackedFloat64Array hillside(const PackedFloat64Array &input) {
        return solve(physz_v1_hillside, input, input.size() - 12);
    }
    // Wind speed, wind x and z, rain mm, rain kg/m2, gust time left and drop fall speed for one tick.
    static PackedFloat64Array forcing(const PackedFloat64Array &input) { return solve(physz_v1_forcing, input, 7); }
    // Sized for the full sample budget. The arrivals count says how many are used.
    static PackedFloat64Array landscape(const PackedFloat64Array &input) {
        const bool sized = input.size() > 10 && input[3] >= 0 && input[3] <= 4096 && input[10] >= 0 && input[10] <= 64;
        return sized ? solve(physz_v1_landscape, input, input.size() - 15 - 2 * int64_t(input[10]) + 8 * int64_t(input[3]))
                     : PackedFloat64Array();
    }
    static PackedFloat64Array wind_waves(const PackedFloat64Array &input) {
        const bool sized = input.size() > 11 && input[6] >= 0 && input[6] <= 256;
        return sized ? solve(physz_v1_wind_waves, input, input.size() - 7 + 3 * int64_t(input[6]) * int64_t(input[6]))
                     : PackedFloat64Array();
    }
    static PackedFloat64Array breeze(const PackedFloat64Array &input) {
        const bool sized = input.size() == 4 && input[1] >= 1 && input[1] <= 32;
        return sized ? solve(physz_v1_breeze, input, 10 * int64_t(input[1])) : PackedFloat64Array();
    }
    // Released and radiated W, flame tops, puffs per second, then seven values per height.
    static PackedFloat64Array flame(const PackedFloat64Array &input) {
        return input.size() < 9 ? PackedFloat64Array() : solve(physz_v1_flame, input, 5 + 7 * (input.size() - 9));
    }
    // Steam kg/s, then seven values per height.
    static PackedFloat64Array steam(const PackedFloat64Array &input) {
        return input.size() < 8 ? PackedFloat64Array() : solve(physz_v1_steam, input, 1 + 7 * (input.size() - 8));
    }
    // Rain on a wood fire: released W, pot W, ember W, wetness, glow, steam and visible steam kg.
    static PackedFloat64Array hearth(const PackedFloat64Array &input) { return solve(physz_v1_hearth, input, 7); }
    // Fire between pieces of fuel. Ten values per cell, then the flux at each point.
    static PackedFloat64Array blaze(const PackedFloat64Array &input) {
        const int64_t cells = input.size() > 11 && input[11] >= 1 && input[11] <= 64 ? int64_t(input[11]) : 0;
        const int64_t points = input.size() - 12 - 13 * cells;
        return cells && points >= 0 ? solve(physz_v1_blaze, input, 10 * cells + points / 3) : PackedFloat64Array();
    }
    // Fire hose. 19 values, then X, Y and Z per point of the stream.
    static PackedFloat64Array jet(const PackedFloat64Array &input) {
        const bool sized = input.size() >= 20 && input[13] >= 2 && input[13] <= 256;
        return sized ? solve(physz_v1_jet, input, 19 + 3 * int64_t(input[13])) : PackedFloat64Array();
    }
    // Water on a wall, roof or ground. Film and share taken up per cell, kg per column, kg elsewhere.
    static PackedFloat64Array rinse(const PackedFloat64Array &input) {
        const bool sized = input.size() >= 12 && input[0] >= 1 && input[0] <= 256 && input[1] >= 1 && input[1] <= 256;
        return sized ? solve(physz_v1_rinse, input, (2 * int64_t(input[1]) + 1) * int64_t(input[0]) + 1) : PackedFloat64Array();
    }
    // Raindrop on a thin film. Five header values, then ring radius, bead distance and height per time.
    static PackedFloat64Array patter(const PackedFloat64Array &input) {
        const bool sized = input.size() == 7 && input[6] >= 2 && input[6] <= 256;
        return sized ? solve(physz_v1_patter, input, 5 + 3 * int64_t(input[6])) : PackedFloat64Array();
    }
    // Extinction per metre in rain, then the share of the view lost at each distance.
    static PackedFloat64Array haze(const PackedFloat64Array &input) { return solve(physz_v1_haze, input, input.size()); }
    // How wet a surface looks and the share under standing water, per row of four.
    static PackedFloat64Array gloss(const PackedFloat64Array &input) { return solve(physz_v1_gloss, input, input.size() / 2); }
    // Red, green and blue thermal radiance per temperature after the first.
    static PackedFloat64Array incandescence(const PackedFloat64Array &input) {
        return input.size() < 2 ? PackedFloat64Array() : solve(physz_v1_incandescence, input, 3 * (input.size() - 1));
    }
    // Water depth in a round vessel and its density.
    static PackedFloat64Array pour(const PackedFloat64Array &input) { return solve(physz_v1_pour, input, 2); }
    static PackedFloat64Array drench(const PackedFloat64Array &input) { return solve(physz_v1_drench, input, 2); }
    // Slope of the wrinkles below the mesh of a cloth, two values per vertex.
    static PackedFloat64Array wrinkles(const PackedFloat64Array &input) {
        const bool sized = !input.is_empty() && input[0] >= 3 && 8 * input[0] < input.size();
        return sized ? solve(physz_v1_wrinkles, input, 2 * int64_t(input[0])) : PackedFloat64Array();
    }
    static PackedFloat64Array wetness(const PackedFloat64Array &input) {
        return solve(physz_v1_wetness, input, input.size() - 1);
    }
    // Raindrop entry. Nine header values, then spray r, y and elevations per time.
    static PackedFloat64Array splash(const PackedFloat64Array &input) {
        const bool sized = input.size() == 6 && input[4] >= 2 && input[4] <= 256 && input[5] >= 2 && input[5] <= 256;
        return sized ? solve(physz_v1_splash, input, 9 + int64_t(input[4]) * (int64_t(input[5]) + 2)) : PackedFloat64Array();
    }
    // Stone entry. Thirteen header values, then centre y, speed, spray r, y and elevations per time.
    static PackedFloat64Array plunge(const PackedFloat64Array &input) {
        const bool sized = input.size() == 9 && input[7] >= 2 && input[7] <= 1024 && input[8] >= 2 && input[8] <= 256;
        return sized ? solve(physz_v1_plunge, input, 13 + int64_t(input[7]) * (int64_t(input[8]) + 4)) : PackedFloat64Array();
    }
    // Four slots, unused ones NaN. Empty for an unknown revision.
    static PackedFloat64Array material(const String &profile) {
        const PackedByteArray name = profile.to_ascii_buffer();
        PackedFloat64Array values;
        values.resize(4);
        values.fill(NAN);
        return physz_v1_material(name.ptr(), name.size(), values.ptrw(), 4) ? PackedFloat64Array() : values;
    }
};

static void start(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) {
        GDREGISTER_CLASS(PhysZThermal);
        GDREGISTER_CLASS(PhysZBag);
        GDREGISTER_CLASS(PhysZSchedule);
        GDREGISTER_CLASS(PhysZSphereContacts);
        GDREGISTER_CLASS(PhysZFieldFrame);
        GDREGISTER_CLASS(PhysZCloth);
        GDREGISTER_CLASS(PhysZShot);
        GDREGISTER_CLASS(PhysZSurfaces);
    }
}
static void stop(ModuleInitializationLevel) {}

extern "C" GDExtensionBool GDE_EXPORT physz_init(
    GDExtensionInterfaceGetProcAddress api, GDExtensionClassLibraryPtr lib,
    GDExtensionInitialization *init) {
    GDExtensionBinding::InitObject binding(api, lib, init);
    binding.register_initializer(start);
    binding.register_terminator(stop);
    binding.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
    return binding.init();
}
