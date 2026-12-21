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

func check_bags() -> bool:
    for side in [-1.0, 1.0]:
        var bag = ClassDB.instantiate("PhysZBag")
        if bag.open(0, 900, 46) != 5 or bag.open(35, 900, 46) != 0:
            return false
        if bag.strike(36, 1.2, side * 0.04) or bag.advance(-1).status != 8 or bag.advance(4294967297).status != 8:
            return false
        var hit = bag.advance(1)
        var expected := 3.6 * (1.0 - 46.0 / 240) / 240
        if hit.status or hit.angle <= 0 or hit.twist * side <= 0 or abs(hit.dent - expected) > 1e-12:
            return false
        var point = bag.displacement(-0.18, -1.2, side * 0.04)
        if point.status or abs(point.dx - expected) > 1e-12:
            return false
        for tick in 20:
            if bag.advance(240).status:
                return false
        var settled = bag.advance(0)
        if settled.status or abs(settled.angle) >= 0.01 or abs(settled.dent) >= 0.0001:
            return false
        if side > 0 and (bag.close() or bag.close() or bag.advance(0).status != 2):
            return false
        bag = null
    print("PHYSZ_BAG_PASS mirrored strikes and recovery")
    return true

func check_schedule() -> bool:
    var schedule = ClassDB.instantiate("PhysZSchedule")
    var cycle = schedule.diagnose(["view","wind","cloth"], PackedByteArray([2,0,1,0, 1,0,0,1, 1,0,1,0]))
    if cycle.status or cycle.kind != 2 or "/".join(cycle.path) != "wind/cloth/wind":
        return false
    var phase = schedule.diagnose(["load","hit"], PackedByteArray([0,0,1, 1,0,0]))
    if phase.status or phase.kind != 1 or "/".join(phase.path) != "load/hit":
        return false
    if schedule.diagnose(["load"], PackedByteArray([0,0])).kind != 0:
        return false
    if schedule.diagnose(["load"], PackedByteArray([0,2])).status != 5:
        return false
    if schedule.diagnose(["x","x"], PackedByteArray([0,0,0, 0,0,0])).status != 5:
        return false
    print("PHYSZ_SCHEDULE_PASS")
    return true

func _ready():
    if not check_worlds() or not check_bags() or not check_schedule():
        get_tree().quit(1)
        return
    var result := GDExtensionManager.unload_extension("res://physz.gdextension")
    if result != GDExtensionManager.LOAD_STATUS_OK or ClassDB.class_exists("PhysZThermal") or ClassDB.class_exists("PhysZBag") or ClassDB.class_exists("PhysZSchedule"):
        push_error("Unload failed: " + str(result))
        get_tree().quit(2)
        return
    print("PHYSZ_GODOT_PASS 100 worlds 30000 steps unloaded")
    get_tree().quit()
