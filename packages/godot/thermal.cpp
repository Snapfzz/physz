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

static void start(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE)
        GDREGISTER_CLASS(PhysZThermal);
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
