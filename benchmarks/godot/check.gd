extends Node

func check_worlds() -> bool:
    var q := Quaternion(Vector3.UP, PI / 2)
    if not (q * Vector3.RIGHT).is_equal_approx(Vector3.FORWARD):
        return false
    var p := Vector3(1, 2, 3)
    if not (q.inverse() * (q * p)).is_equal_approx(p):
        return false
    var preset := FileAccess.get_file_as_string("res://world.json")
    for i in 100:
        var world = ClassDB.instantiate("PhysZThermal")
        if world.open("{}") == 0 or world.open(preset) != 0:
            return false
        var initial = world.snapshot()
        if initial.status or initial.tick != 0 or initial.kelvin[0] != 350:
            return false
        for j in 300:
            if world.step():
                return false
        var s = world.snapshot()
        if s.status or s.tick != 300 or abs(s.kelvin[0]-318.394) > 0.001 or abs(s.kelvin[1]-281.606) > 0.001:
            return false
        if i % 2 == 0 and (world.close() or world.close() or world.step() != 2):
            return false
        world = null
    return true

func _ready():
    if not check_worlds():
        get_tree().quit(1)
        return
    var result := GDExtensionManager.unload_extension("res://physz.gdextension")
    if result != GDExtensionManager.LOAD_STATUS_OK or ClassDB.class_exists("PhysZThermal"):
        push_error("Unload failed: " + str(result))
        get_tree().quit(2)
        return
    print("PHYSZ_GODOT_PASS 100 worlds 30000 steps unloaded")
    get_tree().quit()
