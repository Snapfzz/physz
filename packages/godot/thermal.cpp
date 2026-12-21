#include "physz.h"
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/godot.hpp>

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

static void start(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) {
        GDREGISTER_CLASS(PhysZThermal);
        GDREGISTER_CLASS(PhysZBag);
        GDREGISTER_CLASS(PhysZSchedule);
        GDREGISTER_CLASS(PhysZSphereContacts);
        GDREGISTER_CLASS(PhysZFieldFrame);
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
