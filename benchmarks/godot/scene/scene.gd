extends Node3D
# One outdoor yard drawn by Godot from committed PhysZ state. Cloth, waves, the
# drop ring, soil water, the sand crater, the fire, the rain and one wind for all
# of them come through the GDExtension.
# Scans, light and film response are presentation and never write state.
# Run: PhysZScene --fixed-fps 60 -- <output dir>

const HZ := 60.0
# host input: gravity of the yard, m/s².
const GRAVITY := 9.81
# The bed sits below the turf by this much.
const DROP := 0.03
const GATHER := 0.78
const TIES := [0, 4, 8, 12, 381, 385, 389]
const PIT := Rect2(-5.6, 0.2, 3.2, 2.2)
const PLOT := Rect2(-1.0, 3.4, 2.0, 3.0)
const CELLS := Vector2i(8, 12)
const IMPACT := Vector2(-4.0, 1.3)
const HEARTH := Vector3(2.15, 0.22, 1.9)
# Metres of gas column drawn above the hearth, in 64 rows.
const REACH := 3.0
# The pond the plot drains into: bed (m), area (m²) and water at the start (m³).
const POND := [-0.6, 26.0, 13.0]
# A dry fire puts this into a pot, W.
const FIRE := 3200.0
# Rain of 90 mm/h between these ticks, in drops of 2 mm.
const RAIN := Vector2i(185, 3745)
const DOWNPOUR := 90.0
const DROP_MM := 2.0
const STREAKS := 30000
# A Vector2 would round it to single precision.
const HEADING := [0.6, -0.8]
const VIEWS := {
    "wide": [Vector3(1.6, 1.75, 6.6), Vector3(0.1, 0.75, 0.0), 46.0],
    "cloth": [Vector3(1.15, 1.3, 2.2), Vector3(0.0, 1.06, 0.0), 38.0],
    "water": [Vector3(3.1, 0.62, 2.9), Vector3(4.6, -0.2, -1.4), 46.0],
    "sand": [Vector3(0.95, 0.24, 0.12), Vector3(-0.1, -0.05, 0.0), 40.0],
    "soil": [Vector3(0.75, 0.62, 7.0), Vector3(0.0, -0.05, 4.9), 44.0],
    "fire": [Vector3(3.0, 0.95, 3.75), Vector3(2.2, 0.5, 1.9), 42.0],
}
# File name and view by tick. The wood takes about a minute to go out.
const SHOTS := {150: ["cloth", "cloth"], 160: ["water", "water"], 168: ["sand", "sand"], 180: ["fire", "fire"], 184: ["wide", "wide"],
    1400: ["rain-fire", "fire"], 3700: ["rain-out", "fire"], 3710: ["rain-cloth", "cloth"], 3720: ["rain-water", "water"],
    3730: ["rain-soil", "soil"], 3740: ["rain-wide", "wide"], 3900: ["after", "wide"]}

var film := ShaderMaterial.new()
var sunlight := []
var random := RandomNumberGenerator.new()
var camera := Camera3D.new()
var tick := 0
var scans := {}
var cloth: RefCounted
var pattern: PackedFloat64Array
var pins: PackedFloat64Array
var faces: PackedFloat64Array
var garment: ArrayMesh
var garment_skin: ShaderMaterial
var ball: MeshInstance3D
var cords: Array[MeshInstance3D] = []
var modes: PackedFloat64Array
var wind := Vector2.ZERO
var gust_left := 0.0
var fire: MeshInstance3D
var fire_skin: ShaderMaterial
# Two triangles for each side of a block. A corner is x + 2 y + 4 z.
const BLOCK := [5, 7, 3, 5, 3, 1, 6, 4, 2, 2, 4, 0, 7, 6, 3, 3, 6, 2, 4, 5, 1, 4, 1, 0, 6, 7, 5, 6, 5, 4, 3, 2, 1, 1, 2, 0]
var embers: Array[ShaderMaterial] = []
var firelight := OmniLight3D.new()
var water_skin: ShaderMaterial
var ground_skin: ShaderMaterial
var water: MeshInstance3D
var soil: PackedFloat64Array
var wood: PackedFloat64Array
# Heat into the pot, embers, wetness, glow and steam of the last step.
var hearth := PackedFloat64Array([0, 0, 0, 0, 1, 0, 0])
var forcing: PackedFloat64Array
# Bare timber and stone: the outer tenth of a millimetre takes up water.
var skin_water := PackedFloat64Array([0, 0, 0, 0, 0, 0])
var environment := Environment.new()
var sun_light := DirectionalLight3D.new()
var sun_energy := 0.0
var sky_skin: ShaderMaterial
var grass_skin: ShaderMaterial
var rain: Array[MultiMeshInstance3D] = []
# Everything a drop shows on: the pond, the ground, streaks and splashes.
var rained: Array[ShaderMaterial] = []
# Bare timber, leather and stone with their dry colours.
var bare := {}
var patter: PackedFloat64Array
var busy := false
var shot: RefCounted
var stone: Node3D
var crater := 0.0
var landing := 0.0
var pit: MeshInstance3D
var out := ""

func surfaces(kernel: String, input: Variant) -> PackedFloat64Array:
    var result: PackedFloat64Array = ClassDB.class_call_static("PhysZSurfaces", kernel, input)
    require(not result.is_empty(), kernel)
    return result

func require(ok: bool, what: String) -> void:
    if not ok:
        push_error("PhysZ scene failed: " + what)
        get_tree().quit(1)

# Raw files keep the scans byte-identical to SOURCES.json.
func picture(name: String, mipmaps := true) -> ImageTexture:
    var image := Image.new()
    require(image.load_webp_from_buffer(FileAccess.get_file_as_bytes("res://%s.webp.bin" % name)) == OK, name)
    if mipmaps:
        image.generate_mipmaps()
    return ImageTexture.create_from_image(image)

func model(name: String) -> Node:
    var document := GLTFDocument.new()
    var state := GLTFState.new()
    require(document.append_from_buffer(FileAccess.get_file_as_bytes("res://%s.glb.bin" % name), "", state) == OK, name)
    return document.generate_scene(state)

func scan(name: String) -> void:
    scans[name] = [picture(name + "-color"), picture(name + "-detail")]

func shader(name: String, values: Dictionary) -> ShaderMaterial:
    var material := ShaderMaterial.new()
    material.shader = load("res://%s.gdshader" % name)
    for key in values:
        material.set_shader_parameter(key, values[key])
    return material

func grid(values: PackedFloat64Array, from: int, stride: int, width: int, height: int) -> ImageTexture:
    var texels := PackedFloat32Array()
    texels.resize(3 * width * height)
    for i in width * height:
        for k in mini(stride, 3):
            texels[3 * i + k] = values[from + stride * i + k]
    var image := Image.create_from_data(width, height, false, Image.FORMAT_RGBF, texels.to_byte_array())
    image.convert(Image.FORMAT_RGBAH)
    return ImageTexture.create_from_image(image)

func add(mesh: Mesh, material: Material, at := Vector3.ZERO) -> MeshInstance3D:
    var node := MeshInstance3D.new()
    node.mesh = mesh
    node.material_override = material
    node.position = at
    add_child(node)
    return node

func scanned(name: String, tile: float, color := Color.WHITE, relief := 1.0) -> StandardMaterial3D:
    var material := StandardMaterial3D.new()
    material.albedo_color = color
    material.albedo_texture = scans[name][0]
    material.normal_enabled = true
    material.normal_texture = scans[name][1]
    material.normal_scale = relief
    material.roughness_texture = scans[name][1]
    material.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_BLUE
    material.uv1_triplanar = true
    material.uv1_scale = Vector3.ONE / tile
    material.uv1_offset = Vector3(random.randf(), random.randf(), random.randf())
    material.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
    bare[material] = material.albedo_color
    return material

func stone_skin(mesh: Mesh) -> void:
    for i in mesh.get_surface_count():
        var material: BaseMaterial3D = mesh.surface_get_material(i)
        if not bare.has(material):
            bare[material] = material.albedo_color

# The clamped probe lights the scene. What it loses becomes one shadowed sun.
func build_light() -> void:
    var copy := "user://probe.hdr"
    FileAccess.open(copy, FileAccess.WRITE).store_buffer(FileAccess.get_file_as_bytes("res://alps.hdr.bin"))
    var probe := Image.load_from_file(copy)
    DirAccess.remove_absolute(copy)
    probe.convert(Image.FORMAT_RGBF)
    var size := probe.get_size()
    var texels := probe.get_data().to_float32_array()
    var limit := 12.0
    var turn := 0.9
    var irradiance := Vector3.ZERO
    var sun := Vector3.ZERO
    for i in size.x * size.y / 2:
        var c := Vector3(texels[3 * i], texels[3 * i + 1], texels[3 * i + 2])
        if maxf(c.x, maxf(c.y, c.z)) <= limit:
            continue
        var elevation := PI * (0.5 - (i / size.x + 0.5) / size.y)
        var azimuth := TAU * ((i % size.x + 0.5) / size.x - turn - 0.25)
        var solid := TAU * PI * cos(elevation) / size.x / size.y
        var excess := (c - Vector3.ONE * limit).max(Vector3.ZERO) * solid
        irradiance += excess
        sun += excess.y * Vector3(cos(elevation) * cos(azimuth), sin(elevation), cos(elevation) * sin(azimuth))
    sun = sun.normalized()
    var strength := maxf(irradiance.x, maxf(irradiance.y, irradiance.z))
    var light := sun_light
    var tint := irradiance / strength
    light.light_color = Color(tint.x, tint.y, tint.z).linear_to_srgb()
    sun_energy = strength / PI
    light.shadow_enabled = true
    light.light_angular_distance = 0.5
    light.directional_shadow_max_distance = 45.0
    light.shadow_bias = 0.02
    light.shadow_normal_bias = 0.6
    add_child(light)
    sunlight = [sun, Vector3(tint.x, tint.y, tint.z) * 90.0, {"photo": picture("alps", false), "turn": turn}]
    light.look_at_from_position(sun * 10.0, Vector3.ZERO)
    var sky := Sky.new()
    sky.radiance_size = Sky.RADIANCE_SIZE_512
    sky.process_mode = Sky.PROCESS_MODE_QUALITY
    sky_skin = shader("sky", {"probe": ImageTexture.create_from_image(probe), "photo": sunlight[2].photo, "turn": turn, "limit": limit})
    sky.sky_material = sky_skin
    environment.background_mode = Environment.BG_SKY
    environment.sky = sky
    environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
    environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
    environment.tonemap_mode = Environment.TONE_MAPPER_AGX
    environment.tonemap_exposure = 1.75
    environment.ssao_enabled = true
    environment.ssao_radius = 0.6
    environment.ssao_intensity = 1.6
    environment.glow_enabled = true
    environment.glow_intensity = 0.12
    environment.glow_hdr_threshold = 1.6
    environment.ssr_enabled = true
    environment.ssr_max_steps = 128
    # Thin valley haze pulls the wood toward the photograph behind it.
    environment.fog_enabled = true
    environment.fog_light_color = Color(0.56, 0.66, 0.8)
    environment.fog_light_energy = 0.55
    environment.fog_density = 0.0025
    environment.fog_sky_affect = 0.0
    var world := WorldEnvironment.new()
    world.environment = environment
    add_child(world)

func bumps(x: float, z: float) -> float:
    return 0.5 * sin(x * 0.83 + 1.7 * sin(z * 0.61)) + 0.3 * sin(z * 1.37 + x * 0.9) + 0.2 * sin(x * 2.9 - z * 2.1)

# Metres inside the pond, negative on land.
func pond(x: float, z: float) -> float:
    return 2.7 - Vector2((x - 4.9) * 0.78, z + 1.5).length() + 0.22 * bumps(x * 1.3, z * 1.3)

func height(x: float, z: float) -> float:
    var h := 0.025 * bumps(x, z) * smoothstep(0.0, 2.0, Vector2(x, z).length())
    var d := pond(x, z)
    h = lerpf(h, 0.0, smoothstep(-1.2, -0.4, d))
    return h - 0.62 * smoothstep(-0.55, 1.9, d)

func weights(x: float, z: float) -> Color:
    var d := pond(x, z) + 0.12 * bumps(x * 3.1, z * 3.3)
    var shore := smoothstep(-0.75, -0.3, d)
    var wear := smoothstep(1.5, 0.7, Vector2(x * 0.7, z).length() + 0.25 * bumps(x * 2.0, z * 2.0))
    var bed := smoothstep(0.5, 0.2, maxf(absf(x - PLOT.get_center().x) - 1.0, absf(z - PLOT.get_center().y) - 1.5) + 0.05 * bumps(x * 6.0, z * 6.0) + 0.2)
    var dirt := maxf(wear * 0.8, bed) * (1.0 - shore)
    return Color((1.0 - shore) * (1.0 - dirt), dirt, shore, 0.0)

func build_ground() -> void:
    ground_skin = shader("ground", {
        "grass_c": scans.grass[0], "grass_d": scans.grass[1], "dirt_c": scans.dirt[0], "dirt_d": scans.dirt[1],
        "pebbles_c": scans.pebbles[0], "pebbles_d": scans.pebbles[1], "sand_c": scans.sand[0], "sand_d": scans.sand[1],
        "plot_rect": Vector4(PLOT.position.x, PLOT.position.y, PLOT.size.x, PLOT.size.y)})
    var arrays := []
    arrays.resize(Mesh.ARRAY_MAX)
    var vertices := PackedVector3Array()
    var normals := PackedVector3Array()
    var colors := PackedColorArray()
    var faces := PackedInt32Array()
    # Cells grow from 8 cm near the yard to metres at the wood.
    var n := 300
    var side := func(i: int) -> float:
        var t := 2.0 * i / n - 1.0
        return 11.0 * t + 150.0 * pow(absf(t), 7.0) * signf(t)
    for j in n + 1:
        for i in n + 1:
            var x: float = side.call(i)
            var z: float = side.call(j)
            var h := height(x, z)
            vertices.append(Vector3(x, h, z))
            normals.append(Vector3(h - height(x + 0.03, z), 0.03, h - height(x, z + 0.03)).normalized())
            colors.append(weights(x, z))
    for j in n:
        for i in n:
            var middle := Vector2((side.call(i) + side.call(i + 1)) / 2.0, (side.call(j) + side.call(j + 1)) / 2.0)
            if PIT.grow(-0.04).has_point(middle) or PLOT.grow(-0.05).has_point(middle):
                continue
            var a := j * (n + 1) + i
            faces.append_array([a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1])
    arrays[Mesh.ARRAY_VERTEX] = vertices
    arrays[Mesh.ARRAY_NORMAL] = normals
    arrays[Mesh.ARRAY_COLOR] = colors
    arrays[Mesh.ARRAY_INDEX] = faces
    var mesh := ArrayMesh.new()
    mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
    add(mesh, ground_skin)

# A patch whose height is read from PhysZ, `lift` metres per vertex.
func patch(rect: Rect2, count: Vector2i, lift: Callable, color: Callable) -> ArrayMesh:
    var xz := PackedFloat64Array()
    for j in count.y + 1:
        for i in count.x + 1:
            xz.append(rect.position.x + rect.size.x * i / count.x)
            xz.append(rect.position.y + rect.size.y * j / count.y)
    var heights: PackedFloat64Array = lift.call(xz)
    var vertices := PackedVector3Array()
    var normals := PackedVector3Array()
    var colors := PackedColorArray()
    var faces := PackedInt32Array()
    var step := rect.size / Vector2(count)
    var row := count.x + 1
    for j in count.y + 1:
        for i in row:
            var a := j * row + i
            vertices.append(Vector3(xz[2 * a], heights[a], xz[2 * a + 1]))
            var left := maxi(i - 1, 0)
            var right := mini(i + 1, count.x)
            var back := maxi(j - 1, 0)
            var front := mini(j + 1, count.y)
            normals.append(Vector3((heights[j * row + left] - heights[j * row + right]) / (step.x * (right - left)), 1.0,
                (heights[back * row + i] - heights[front * row + i]) / (step.y * (front - back))).normalized())
            colors.append(color.call(xz[2 * a], xz[2 * a + 1]))
            if i < count.x and j < count.y:
                faces.append_array([a, a + 1, a + row, a + 1, a + row + 1, a + row])
    var arrays := []
    arrays.resize(Mesh.ARRAY_MAX)
    arrays[Mesh.ARRAY_VERTEX] = vertices
    arrays[Mesh.ARRAY_NORMAL] = normals
    arrays[Mesh.ARRAY_COLOR] = colors
    arrays[Mesh.ARRAY_INDEX] = faces
    var mesh := ArrayMesh.new()
    mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
    return mesh

func board(from: Vector3, to: Vector3, thick: Vector2) -> void:
    var box := BoxMesh.new()
    box.size = Vector3(thick.x, from.distance_to(to), thick.y)
    var node := add(box, scanned("timber", 0.9, Color(0.91, 0.88, 0.83)), (from + to) / 2.0)
    var up := (to - from).normalized()
    if absf(up.y) < 0.99:
        var side := up.cross(Vector3.UP).normalized()
        node.basis = Basis(side.cross(up) * -1.0, up, side).orthonormalized()

func build_pit() -> void:
    shot = ClassDB.instantiate("PhysZShot")
    var loose := surfaces("material", "loose@1")
    var iron := surfaces("material", "shot-put@1")
    # Gravity, sand contact, ball, launch angle in degrees, impulse in N s.
    require(shot.aim(PackedFloat64Array([GRAVITY, loose[0], loose[1], loose[2], iron[0], iron[1], iron[2], 42.0, 43.56])) == 0, "shot")
    var depth: Dictionary = shot.sand_depth(loose[3])
    require(depth.status == 0, "sand depth")
    crater = depth.depth
    stone = model("shot")
    add_child(stone)
    pit = add(patch(PIT, Vector2i(320, 220), sand, func(_x, _z): return Color(0, 0, 0, 1)), ground_skin)
    var a := PIT.position
    var b := PIT.end
    for edge in [[a, Vector2(b.x, a.y)], [Vector2(b.x, a.y), b], [b, Vector2(a.x, b.y)], [Vector2(a.x, b.y), a]]:
        board(Vector3(edge[0].x, 0.0, edge[0].y), Vector3(edge[1].x, 0.0, edge[1].y), Vector2(0.13, 0.05))

func sand(xz: PackedFloat64Array) -> PackedFloat64Array:
    var local := xz.duplicate()
    for i in local.size() / 2:
        local[2 * i] += landing - IMPACT.x
        local[2 * i + 1] -= IMPACT.y
    var result: Dictionary = shot.sand_offsets(crater, local)
    require(result.status == 0, "sand")
    var values: PackedFloat64Array = result.values
    for i in values.size():
        values[i] -= DROP
    return values

func build_soil() -> void:
    var beds := PackedFloat64Array()
    for j in CELLS.y:
        for i in CELLS.x:
            beds.append(0.002 * (CELLS.y - j) + 0.016 * bumps(i * 2.3, j * 1.7) + 0.012 * random.randf())
    # hillside header: pond, rain mm, totals, no sediment, then columns, pitch, dt,
    # Manning, soil depth, porosity and rates.
    soil = PackedFloat64Array(POND + [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, CELLS.x, 0.25, 1.0 / HZ, 0.035, 0.002, 0.4, 1e-4, 2e-7, 1e-7])
    for bed in beds:
        soil.append_array([bed, 0.0, 0.0])
    var lift := func(xz: PackedFloat64Array) -> PackedFloat64Array:
        var values := PackedFloat64Array()
        for k in xz.size() / 2:
            var u := clampf((xz[2 * k] - PLOT.position.x) / 0.25 - 0.5, 0.0, CELLS.x - 1.0)
            var v := clampf((xz[2 * k + 1] - PLOT.position.y) / 0.25 - 0.5, 0.0, CELLS.y - 1.0)
            var i := mini(int(u), CELLS.x - 2)
            var j := mini(int(v), CELLS.y - 2)
            var s := smoothstep(0.0, 1.0, u - i)
            var t := smoothstep(0.0, 1.0, v - j)
            var at := j * CELLS.x + i
            var bed := lerpf(lerpf(beds[at], beds[at + 1], s), lerpf(beds[at + CELLS.x], beds[at + CELLS.x + 1], s), t) - DROP
            var x := xz[2 * k]
            var z := xz[2 * k + 1]
            var rim := minf(minf(x - PLOT.position.x, PLOT.end.x - x), minf(z - PLOT.position.y, PLOT.end.y - z))
            values.append(lerpf(height(x, z) + 0.0015, bed, smoothstep(0.0, 0.16, rim)))
        return values
    add(patch(PLOT, Vector2i(120, 180), lift, weights), ground_skin)

func build_water() -> void:
    modes = surfaces("breeze", PackedFloat64Array([613, 30, HEADING[0], HEADING[1]]))
    water_skin = shader("water", {"sun": sunlight[0], "sun_colour": sunlight[1], "photo": sunlight[2].photo, "turn": sunlight[2].turn})
    var plane := PlaneMesh.new()
    plane.size = Vector2(9, 8)
    plane.subdivide_width = 300
    plane.subdivide_depth = 260
    water = add(plane, water_skin, Vector3(4.9, 0, -1.5))
    water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

func build_fire() -> void:
    var bark := {"colour": scans.bark[0], "detail": scans.bark[1], "bed": HEARTH}
    for i in 7:
        var turn := i * 0.9 + 0.25 * random.randf()
        var lean := 0.92 + 0.3 * random.randf()
        var trunk := CylinderMesh.new()
        trunk.top_radius = 0.027 + 0.01 * random.randf()
        trunk.bottom_radius = trunk.top_radius + 0.008
        trunk.height = 0.6
        embers.append(shader("ember", bark))
        var out_way := Vector3(cos(turn), 0, sin(turn))
        var node := add(trunk, embers[-1], Vector3(HEARTH.x, 0.03 + 0.3 * cos(lean), HEARTH.z) + out_way * 0.25)
        node.basis = Basis(Quaternion(Vector3.UP, (Vector3.UP * cos(lean) - out_way * sin(lean)).normalized()))
    var plate := PlaneMesh.new()
    plate.size = Vector2(1.2, 1.2)
    embers.append(shader("ash", {"bed": HEARTH, "kind": 1}))
    add(plate, embers[-1], Vector3(HEARTH.x, height(HEARTH.x, HEARTH.z) + 0.012, HEARTH.z)).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
    # Charcoal: loose blocks with broken corners.
    var dice := RandomNumberGenerator.new()
    var pile := SurfaceTool.new()
    pile.begin(Mesh.PRIMITIVE_TRIANGLES)
    # Every face is flat.
    pile.set_smooth_group(-1)
    for i in 900:
        var turn := TAU * dice.randf()
        var far := 0.36 * pow(dice.randf(), 0.7)
        var spin := Basis.from_euler(TAU * Vector3(dice.randf(), dice.randf(), dice.randf()))
        var place := Vector3(far * cos(turn), 0.012 + 0.03 * (1.0 - far / 0.36) * dice.randf(), far * sin(turn))
        var size := 0.012 + 0.026 * pow(dice.randf(), 2)
        var corners: Array[Vector3] = []
        for k in 8:
            var side := Vector3(k & 1, (k >> 1) & 1, k >> 2) - Vector3.ONE / 2.0
            corners.append(place + spin * side * (0.75 + 0.5 * dice.randf()) * size)
        for k in BLOCK:
            pile.add_vertex(corners[k])
    pile.generate_normals()
    embers.append(shader("ember", {"bed": HEARTH, "kind": 2}))
    add(pile.commit(), embers[-1], Vector3(HEARTH.x, height(HEARTH.x, HEARTH.z), HEARTH.z))
    var noise := FastNoiseLite.new()
    noise.frequency = 0.125
    noise.fractal_octaves = 3
    var cloud := ImageTexture3D.new()
    require(cloud.create(Image.FORMAT_L8, 32, 32, 32, false, noise.get_seamless_image_3d(32, 32, 32)) == OK, "noise")
    wood = surfaces("material", "campfire@1")
    # Soot sheets of a wood flame, K.
    var glow := surfaces("incandescence", PackedFloat64Array([1500, 1330, 1365, 1400, 1434, 1469, 1504, 1538, 1573]))
    var soots := PackedVector3Array()
    for i in 8:
        soots.append(Vector3(glow[3 * i], glow[3 * i + 1], glow[3 * i + 2]))
    fire_skin = shader("fire", {"cloud": cloud, "soots": soots, "bed": HEARTH, "reach": REACH, "sun": sunlight[0], "sunlight": sunlight[1] / 15.0})
    fire = add(BoxMesh.new(), fire_skin)
    fire.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
    fire.extra_cull_margin = 10.0
    firelight.light_color = Color(1.0, 0.64, 0.36)
    firelight.omni_range = 6.0
    firelight.shadow_enabled = true
    firelight.position = HEARTH + Vector3(0, 0.25, 0)
    add_child(firelight)

func show_fire() -> void:
    var heights := PackedFloat64Array()
    for i in 64:
        heights.append(REACH * i / 63.0)
    var row := PackedFloat64Array([hearth[1], wood[0], wood[1], 0.24, 20, wind.x, wind.y, wood[2], wood[3]])
    row.append_array(heights)
    var gas := surfaces("flame", row)
    # Rain that boiled off in this step, in saturated air, as 5 µm droplets.
    row = PackedFloat64Array([hearth[6], 0, 1.0 / HZ, 20, 0.95, wind.x, wind.y, 5e-6])
    row.append_array(heights)
    var steam := surfaces("steam", row)
    var texels := PackedFloat32Array()
    texels.resize(64 * 4 * 4)
    var low := HEARTH + Vector3(-0.5, -0.2, -0.5)
    var high := HEARTH + Vector3(0.5, REACH, 0.5)
    for column in 2:
        for i in 64:
            # Per height: age, drift x and z, speed, gas in °C, radius, extinction.
            var g := gas.slice(5 + 7 * i, 12 + 7 * i) if column == 0 else steam.slice(1 + 7 * i, 8 + 7 * i)
            for k in 4:
                texels[512 * column + 4 * i + k] = [g[1], g[2], g[0], g[5]][k]
                texels[512 * column + 256 + 4 * i + k] = [g[4], g[6], g[3], 0.0][k]
            var wide := Vector3(2.0 * g[5] + 0.3 * column, 0, 2.0 * g[5] + 0.3 * column)
            var middle := HEARTH + Vector3(g[1], 0, g[2])
            low = low.min(middle - wide)
            high = high.max(middle + wide)
    low.y = HEARTH.y - 0.2
    var image := Image.create_from_data(64, 4, false, Image.FORMAT_RGBAF, texels.to_byte_array())
    fire.position = (low + high) / 2.0
    fire.scale = high - low
    var now := tick / HZ
    var values := {"column": ImageTexture.create_from_image(image), "low": low, "high": high, "wind": wind, "time": now, "air": 20.0, "tip": gas[3], "puffs": gas[4], "steaming": steam[0] > 0.0}
    fire.visible = gas[0] > 0.0 or steam[0] > 0.0
    for key in values:
        fire_skin.set_shader_parameter(key, values[key])
    for skin in embers:
        skin.set_shader_parameter("time", now)
        skin.set_shader_parameter("heat", hearth[4])
    firelight.light_energy = gas[1] * 0.00008 * (1.0 + 0.14 * sin(TAU * gas[4] * now) + 0.08 * sin(2.7 * TAU * gas[4] * now))

func build_cloth() -> void:
    var positions := PackedFloat64Array()
    var triangles := PackedInt32Array()
    var seams := PackedInt32Array()
    for side in [-0.27, 0.27]:
        var first := positions.size() / 3
        for j in 29:
            for i in 13:
                var n := first + 13 * j + i
                positions.append_array([(i - 6) * 0.045 + side, 1.68 - j * 0.045, 0.0])
                if i and j:
                    triangles.append_array([n - 14, n - 1, n - 13, n - 13, n - 1, n])
    for j in 29:
        seams.append_array([13 * j + 12, 377 + 13 * j])
    var tied := PackedInt32Array(TIES)
    pattern = ClassDB.class_call_static("PhysZCloth", "pattern", 2, GRAVITY, 0.01, 3, 1, positions, triangles, tied, seams)
    cloth = ClassDB.instantiate("PhysZCloth")
    require(cloth.open(pattern) == 0, "cloth")
    faces = PackedFloat64Array(Array(triangles))
    for pin in tied:
        pins.append_array(positions.slice(3 * pin, 3 * pin + 3))
    garment = ArrayMesh.new()
    garment_skin = shader("denim", {"colour": scans.denim[0], "detail": scans.denim[1]})
    add(garment, null)
    var sphere := SphereMesh.new()
    sphere.radius = 0.24
    sphere.height = 0.48
    ball = add(sphere, scanned("leather", 0.3, Color(0.72, 0.56, 0.38), 2.0), Vector3(0, 1.0, -0.26))
    for x in [-0.95, 0.95]:
        board(Vector3(x, -0.12, 0), Vector3(x, 1.84, 0), Vector2(0.1, 0.1))
    board(Vector3(-1.07, 1.88, 0), Vector3(1.07, 1.88, 0), Vector2(0.11, 0.11))
    var hemp := StandardMaterial3D.new()
    hemp.albedo_color = Color(0.61, 0.54, 0.42)
    hemp.roughness = 0.95
    for i in TIES.size():
        var cord := CylinderMesh.new()
        cord.top_radius = 0.0035
        cord.bottom_radius = 0.0035
        cord.height = 1.0
        cords.append(add(cord, hemp))
        var knot := TorusMesh.new()
        knot.inner_radius = 0.0755
        knot.outer_radius = 0.0845
        knot.ring_segments = 8
        knot.rings = 4
        var loop := add(knot, hemp, Vector3(pins[3 * i] * GATHER, 1.88, 0))
        loop.rotation = Vector3(PI / 4, 0, PI / 2)

# Uniform Catmull-Rom through committed vertices, first along rows then columns.
func smooth_line(points: PackedVector3Array, start: int, stride: int, count: int) -> PackedVector3Array:
    var line := PackedVector3Array()
    for i in (count - 1) * 4 + 1:
        var at := mini(i / 4, count - 2)
        var p := func(k: int) -> Vector3: return points[start + stride * clampi(at + k, 0, count - 1)]
        line.append(p.call(0).cubic_interpolate(p.call(1), p.call(-1), p.call(2), i / 4.0 - at))
    return line

func show_cloth() -> void:
    var frame: Dictionary = cloth.read()
    require(frame.status == 0, "cloth frame")
    var points: PackedVector3Array = frame.vertices
    garment.clear_surfaces()
    for side in 2:
        var rows := PackedVector3Array()
        for j in 29:
            rows.append_array(smooth_line(points, 377 * side + 13 * j, 1, 13))
        var columns: Array[PackedVector3Array] = []
        for i in 49:
            columns.append(smooth_line(rows, i, 49, 29))
        var vertices := PackedVector3Array()
        var normals := PackedVector3Array()
        var tangents := PackedFloat32Array()
        var uv := PackedVector2Array()
        var extent := PackedVector2Array()
        var faces := PackedInt32Array()
        for j in 113:
            for i in 49:
                var across := columns[mini(i + 1, 48)][j] - columns[maxi(i - 1, 0)][j]
                var down := columns[i][mini(j + 1, 112)] - columns[i][maxi(j - 1, 0)]
                var normal := down.cross(across).normalized()
                var along := across.normalized()
                vertices.append(columns[i][j])
                normals.append(normal)
                tangents.append_array([along.x, along.y, along.z, 1.0])
                uv.append(Vector2(i, j) * 0.0225)
                extent.append(Vector2(0.54, 1.26))
                if i < 48 and j < 112:
                    var a := 49 * j + i
                    faces.append_array([a, a + 1, a + 49, a + 1, a + 50, a + 49])
        var arrays := []
        arrays.resize(Mesh.ARRAY_MAX)
        arrays[Mesh.ARRAY_VERTEX] = vertices
        arrays[Mesh.ARRAY_NORMAL] = normals
        arrays[Mesh.ARRAY_TANGENT] = tangents
        arrays[Mesh.ARRAY_TEX_UV] = uv
        arrays[Mesh.ARRAY_TEX_UV2] = extent
        arrays[Mesh.ARRAY_INDEX] = faces
        garment.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
        garment.surface_set_material(side, garment_skin)
    for i in TIES.size():
        var pin := points[TIES[i]]
        var tie := Vector3(pins[3 * i] * GATHER, 1.825, 0)
        cords[i].position = (pin + tie) / 2.0
        cords[i].basis = Basis(Quaternion(Vector3.UP, (tie - pin).normalized())) * Basis.from_scale(Vector3(1, pin.distance_to(tie) + 0.02, 1))

func build_plants() -> void:
    var tufts := model("grass")
    var meshes: Array[Mesh] = []
    for child in tufts.find_children("*", "MeshInstance3D", true, false):
        meshes.append(child.mesh)
    meshes.sort_custom(func(a, b): return a.surface_get_array_index_len(0) < b.surface_get_array_index_len(0))
    grass_skin = shader("grass", {"colour": meshes[0].surface_get_material(0).albedo_texture, "cover": picture("blades-alpha")})
    var sets: Array = [[], [], [], [], []]
    for i in 52000:
        var far := 36.0 * pow(random.randf(), 1.2)
        var turn := random.randf() * TAU
        var x := far * cos(turn)
        var z := far * sin(turn) + 1.0
        var mix := weights(x, z)
        if mix.r < 0.75 or PIT.grow(0.12).has_point(Vector2(x, z)) or PLOT.grow(0.1).has_point(Vector2(x, z)) or Vector2(x - HEARTH.x, z - HEARTH.z).length() < 0.75:
            continue
        if VIEWS.values().any(func(v): return Vector2(v[0].x - x, v[0].z - z).length() < 0.45):
            continue
        # Short undergrowth between a few tall seed heads.
        var size := 0.3 + 0.45 * random.randf() if random.randf() < 0.75 else 0.7 + 0.7 * random.randf()
        var basis := Basis(Vector3.UP, random.randf() * TAU).scaled(Vector3(size + 0.35, size, size + 0.35))
        sets[random.randi() % (5 if far < 7.0 else 3 if far < 14.0 else 2)].append(Transform3D(basis, Vector3(x, height(x, z) - 0.006, z)))
    for i in 5:
        scatter(meshes[i], grass_skin, sets[i], true)
    tufts.free()
    var skin2 := shader("conifer", {"colour": picture("conifers-color"), "detail": picture("conifers-detail")})
    var quad := QuadMesh.new()
    quad.center_offset = Vector3(0, 0.5, 0)
    var cells := []
    for i in 5:
        cells.append([i * 819, 0, 819, 1408, [9.353, 9.353, 7.777, 7.777, 7.704][i]])
    for i in 12:
        cells.append([i * 341, 1408, 341, 1024, [21.265, 18.856, 21.374][i / 4]])
    var spots := []
    var rects := []
    var taken: Array[Vector2] = []
    while spots.size() < 420:
        var at := Vector2.from_angle(random.randf() * TAU) * (17.0 + 75.0 * random.randf())
        if at.y > 0.0 and at.length() < 40.0 or sin(at.x * 0.09 + 1.0) + sin(at.y * 0.11 + at.x * 0.03) < 0.1:
            continue
        if taken.any(func(p): return p.distance_to(at) < 2.2):
            continue
        taken.append(at)
        var cell: Array = cells[random.randi() % (5 if at.length() < 40 else 17)]
        var size := 0.5 + 0.6 * random.randf()
        spots.append(Transform3D(Basis.from_scale(Vector3(cell[4] * cell[2] / cell[3] * size, cell[4] * size, 1)), Vector3(at.x, height(at.x, at.y) - 0.1, at.y)))
        # Cells are measured from the bottom of the atlas. Half of the trees mirror.
        var edges := [(cell[0] + 2) / 4096.0, (cell[0] + cell[2] - 2) / 4096.0]
        if random.randf() < 0.5:
            edges.reverse()
        rects.append(Color(edges[0], 1.0 - (cell[1] + cell[3] - 2) / 2432.0, edges[1], 1.0 - cell[1] / 2432.0))
    scatter(quad, skin2, spots, true, rects)
    var rocks := model("rocks")
    var stones := rocks.find_children("*", "MeshInstance3D", true, false)
    for source in stones:
        stone_skin(source.mesh)
    for i in 46:
        var turn := random.randf() * TAU
        var at := Vector2(4.9 + 3.35 * cos(turn), -1.5 + 2.65 * sin(turn)) * (0.96 + 0.1 * random.randf())
        var source: MeshInstance3D = stones[random.randi() % stones.size()]
        var size := (0.06 + 0.28 * pow(random.randf(), 3.0)) / source.mesh.get_aabb().get_longest_axis_size()
        var node := add(source.mesh, null, Vector3(at.x, height(at.x, at.y) - 0.02, at.y))
        node.basis = Basis(Vector3.UP, random.randf() * TAU).scaled(Vector3.ONE * size)
    for i in 11:
        var turn := i * TAU / 11.0 + 0.2 * random.randf()
        var source: MeshInstance3D = stones[random.randi() % stones.size()]
        var size := (0.13 + 0.07 * random.randf()) / source.mesh.get_aabb().get_longest_axis_size()
        var node := add(source.mesh, null, Vector3(HEARTH.x + 0.5 * cos(turn), -0.01, HEARTH.z + 0.5 * sin(turn)))
        node.basis = Basis(Vector3.UP, random.randf() * TAU).scaled(Vector3.ONE * size)
    rocks.free()

func scatter(mesh: Mesh, material: Material, transforms: Array, shadow: bool, rects := []) -> void:
    var many := MultiMesh.new()
    many.transform_format = MultiMesh.TRANSFORM_3D
    many.use_colors = true
    many.use_custom_data = not rects.is_empty()
    many.mesh = mesh
    many.instance_count = transforms.size()
    for i in transforms.size():
        many.set_instance_transform(i, transforms[i])
        var shade := 0.7 + 0.45 * random.randf()
        many.set_instance_color(i, Color(shade * (0.92 + 0.16 * random.randf()), shade, shade * 0.95))
        if not rects.is_empty():
            many.set_instance_custom_data(i, rects[i])
    var node := MultiMeshInstance3D.new()
    node.multimesh = many
    node.material_override = material
    node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
    add_child(node)

# Streaks and splashes. One drawn drop stands for about fifty real ones.
func build_rain() -> void:
    var wet := surfaces("patter", PackedFloat64Array([DROP_MM, 5e-4, GRAVITY, 0, 0, 0.18, 64]))
    var table := surfaces("splash", PackedFloat64Array([DROP_MM, GRAVITY, 0.4, 0.08, 64, 128]))
    var path := PackedFloat64Array()
    path.append_array(wet.slice(5))
    var swell := PackedFloat64Array()
    for i in 64:
        var row := table.slice(9 + 130 * i, 9 + 130 * (i + 1))
        path.append_array([0, row[0], row[1]])
        swell.append_array(row.slice(2))
    var shared := {"swell": grid(swell, 0, 1, 128, 64), "path": grid(path, 0, 3, 64, 2), "lasts": Vector2(0.18, 0.4)}
    rained = [water_skin, ground_skin]
    for kind in ["streak", "splash"]:
        rained.append(shader(kind, {}))
        rained[-1].render_priority = 1
        var many := MultiMesh.new()
        many.transform_format = MultiMesh.TRANSFORM_3D
        many.use_custom_data = true
        many.mesh = QuadMesh.new()
        many.instance_count = STREAKS if kind == "streak" else 3 * STREAKS
        for i in many.instance_count:
            many.set_instance_transform(i, Transform3D.IDENTITY)
            many.set_instance_custom_data(i, Color(random.randf(), random.randf(), random.randf(), random.randf()))
        var node := MultiMeshInstance3D.new()
        node.multimesh = many
        node.material_override = rained[-1]
        node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
        node.custom_aabb = AABB(Vector3(-50, -3, -50), Vector3(100, 11, 100))
        node.visible = false
        add_child(node)
        rain.append(node)
    for skin in rained:
        for key in shared:
            skin.set_shader_parameter(key, shared[key])

# Heights that stop the drops around the view, found along their fall.
func shelter() -> void:
    var slant := Vector2(patter[1], patter[2])
    var ahead := -camera.global_basis.z
    var middle := Vector2(camera.position.x, camera.position.z) + Vector2(ahead.x, ahead.z).normalized() * 5.0
    var body := StaticBody3D.new()
    add_child(body)
    for node in find_children("*", "MeshInstance3D", true, false):
        if node in [fire, water]:
            continue
        var collider := CollisionShape3D.new()
        collider.shape = node.mesh.create_trimesh_shape()
        collider.shape.backface_collision = true
        body.add_child(collider)
        collider.global_transform = node.global_transform
    await get_tree().physics_frame
    await get_tree().physics_frame
    var space := get_world_3d().direct_space_state
    var texels := PackedFloat32Array()
    for j in 512:
        for i in 512:
            var foot := middle + (Vector2(i + 0.5, j + 0.5) / 512.0 - Vector2(0.5, 0.5)) * 14.0
            var from := foot - slant * 7.0
            var to := foot + slant * 2.0
            var hit := space.intersect_ray(PhysicsRayQueryParameters3D.create(Vector3(from.x, 7, from.y), Vector3(to.x, -2, to.y)))
            texels.append(hit.position.y if hit else -100.0)
    body.free()
    var roofs := ImageTexture.create_from_image(Image.create_from_data(512, 512, false, Image.FORMAT_RF, texels.to_byte_array()))
    for skin in rained:
        for pair in [["roofs", roofs], ["middle", middle], ["slant", slant]]:
            skin.set_shader_parameter(pair[0], pair[1])

func _ready() -> void:
    var words := OS.get_cmdline_user_args()
    out = words[0] if words.size() else ""
    random.seed = 11
    for name in ["grass", "dirt", "pebbles", "sand", "timber", "bark", "denim", "leather"]:
        scan(name)
    build_light()
    build_ground()
    build_pit()
    build_soil()
    build_water()
    build_cloth()
    build_fire()
    build_plants()
    build_rain()
    add_child(camera)
    camera.near = 0.03
    camera.far = 600.0
    var lens := CameraAttributesPractical.new()
    lens.dof_blur_amount = 0.06
    camera.attributes = lens
    var sheet := ColorRect.new()
    film.shader = load("res://film.gdshader")
    sheet.material = film
    sheet.set_anchors_preset(Control.PRESET_FULL_RECT)
    var layer := CanvasLayer.new()
    layer.add_child(sheet)
    add_child(layer)
    look("wide")

func look(view: String) -> void:
    var from: Vector3 = VIEWS[view][0]
    var to: Vector3 = VIEWS[view][1]
    # Frame the crater together with the ball that made it.
    if view == "sand":
        var middle := (Vector3(IMPACT.x, 0, IMPACT.y) + stone.position) / 2.0
        middle.y = 0.0
        from += middle
        to += middle
    camera.look_at_from_position(from, to)
    camera.fov = VIEWS[view][2]
    var focus := from.distance_to(to)
    var lens: CameraAttributesPractical = camera.attributes
    lens.dof_blur_far_enabled = view != "wide"
    lens.dof_blur_far_distance = focus * 1.6
    lens.dof_blur_far_transition = focus * 6.0

# One committed tick. Everything visible below reads its result.
func step() -> void:
    tick += 1
    # Air at 1.2 m/s with one gust. Output: speed, x, z, rain depth and mass, gust left.
    forcing = surfaces("forcing", PackedFloat64Array([rate(), 1.2, HEADING[0], HEADING[1], 2.0, 1.5, gust_left, 1 if tick == 60 else 0, DROP_MM, 1.0 / HZ]))
    wind = Vector2(forcing[1], forcing[2])
    gust_left = forcing[5]
    hearth = surfaces("hearth", PackedFloat64Array([FIRE, wood[0], 0.24, forcing[4], hearth[3], hearth[4], 1.0 / HZ]))
    var held := PackedFloat64Array()
    var drawn := lerpf(1.0, GATHER, smoothstep(0.0, 50.0, tick))
    for i in TIES.size():
        # Hand-drawn curtain folds: neighbouring ties sit either side of the beam.
        var fold := (1.0 - drawn) * (0.14 if i % 2 else -0.14)
        held.append_array([pins[3 * i] * drawn, pins[3 * i + 1], fold])
    # Rain on the shadow of the cloth, from its last shape and the slant of the drops.
    var sheet := PackedFloat64Array([forcing[4], forcing[6], forcing[1], forcing[2], pattern[11]])
    sheet.append_array(cloth.read().positions)
    sheet.append_array(faces)
    var pose := PackedFloat64Array([1, forcing[1], 0, forcing[2], 1, 0, 1.0, -0.26, 0.24, surfaces("drench", sheet)[0], 0])
    pose.append_array(held)
    require(cloth.stage(pose) == 0 and cloth.step(1.0 / HZ) == 0, "cloth step")
    var next := PackedFloat64Array([1.0 / HZ, 0.6, forcing[1], forcing[2], 1.2, 6.0, 0])
    next.append_array(modes)
    modes = surfaces("wind_waves", next)
    # What runs off a post is gone, so its film starts dry in each step.
    skin_water = surfaces("patch", PackedFloat64Array([1, 2e-4, 0.5, 1e-4, 0, 1e-7, 0, skin_water[1], 0, 0, 0, forcing[3], 1.0 / HZ]))
    soil[3] = forcing[3]
    var land := surfaces("hillside", soil)
    soil[2] = land[0]
    for i in 5:
        soil[4 + i] = land[5 + i]
    for i in land.size() - 11:
        soil[23 + i] = land[11 + i]
    water.position.y = land[1]
    var state: Dictionary = shot.advance(2)
    require(state.status == 0, "shot")
    var s: PackedFloat64Array = state.state
    if s[6] >= 0.0 and landing == 0.0:
        landing = s[6]
        pit.mesh = patch(PIT, Vector2i(320, 220), sand, func(_x, _z): return Color(0, 0, 0, 1))
    stone.position = Vector3(IMPACT.x + s[0] - (landing if landing > 0.0 else 7.0), shot.center(crater).height - DROP, IMPACT.y)
    stone.rotation.z = s[2]

func rate() -> float:
    return DOWNPOUR if tick >= RAIN.x and tick < RAIN.y else 0.0

func present() -> void:
    show_cloth()
    show_fire()
    var row := PackedFloat64Array([0, 0.6, 0, 0, 1.2, 6.0, 128])
    row.append_array(modes)
    water_skin.set_shader_parameter("waves", grid(surfaces("wind_waves", row), modes.size(), 3, 128, 128))
    var age := fmod(tick / HZ, 2.4)
    var ring := surfaces("ripple", PackedFloat64Array([maxf(age, 0.02), 1e-6, 0.0011, 0.012, 0.004, 401, 1.5, 200, 256]))
    water_skin.set_shader_parameter("ring", grid(ring, 0, 2, 401, 1))
    water_skin.set_shader_parameter("drop", Vector4(4.35, 0.15, 1.6 if rate() == 0.0 else 0.0, 0))
    show_wet()
    film.set_shader_parameter("grain", tick % 61)

# How wet everything looks, and how much of the view the rain hides.
func show_wet() -> void:
    var cells := PackedFloat64Array([soil[15], soil[18], soil[19]])
    cells.append_array(soil.slice(23))
    var damp := surfaces("wetness", cells)
    var state: PackedFloat64Array = cloth.read().summary
    # Ground, then bare timber and stone that soak up nothing, then the cloth.
    var rows := PackedFloat64Array([damp[0], damp[1], 1, 1, 0, skin_water[2], 1, 1, 0, state[1], state[0], pattern[6]])
    for i in CELLS.x * CELLS.y:
        rows.append_array([damp[2 + 3 * i], damp[3 + 3 * i], 1, 1])
    var looks := surfaces("gloss", rows)
    ground_skin.set_shader_parameter("soak", Vector2(looks[0], looks[1]))
    ground_skin.set_shader_parameter("plot", grid(looks, 6, 2, CELLS.x, CELLS.y))
    garment_skin.set_shader_parameter("wet", looks[4])
    for skin in embers + [grass_skin]:
        skin.set_shader_parameter("wet", looks[2])
    for material in bare:
        material.albedo_color = bare[material] * lerpf(1.0, 0.45, looks[2])
        material.roughness = lerpf(1.0, 0.35, looks[2])
    # The photographed mountains begin about 600 m away.
    var air := surfaces("haze", PackedFloat64Array([rate(), 600]))
    # host input: a closed cloud deck hides the sun from 2 mm/h.
    var veil := maxf(air[1], 0.94 * minf(1.0, rate() / 2.0))
    sun_light.light_energy = sun_energy * (1.0 - veil)
    # A camera opens up under cloud.
    environment.tonemap_exposure = 1.75 * (1.0 + 0.6 * veil)
    # The clear air of the photograph adds to the rain.
    environment.fog_density = 0.0025 + air[0]
    environment.fog_light_color = Color(0.56, 0.66, 0.8).lerp(Color(0.68, 0.71, 0.74), veil)
    for skin in [sky_skin, water_skin, fire_skin]:
        skin.set_shader_parameter("veil", veil)
    patter = surfaces("patter", PackedFloat64Array([DROP_MM, 5e-4, GRAVITY, wind.x, wind.y, 0.18, 2]))
    for skin in rained:
        for pair in [["now", tick / HZ], ["speed", patter[0]], ["shown", rate() / DOWNPOUR], ["level", water.position.y]]:
            skin.set_shader_parameter(pair[0], pair[1])
    for node in rain:
        node.visible = rate() > 0.0

func _process(_delta: float) -> void:
    if busy or tick >= SHOTS.keys().max():
        return
    busy = true
    # Nothing is seen between the shots, so a capture steps without drawing.
    for i in 60 if out else 1:
        step()
        if SHOTS.has(tick):
            break
    if out and SHOTS.has(tick):
        look(SHOTS[tick][1])
    present()
    if rate() > 0.0 and (SHOTS.has(tick) if out else tick == RAIN.x):
        await shelter()
    if out and SHOTS.has(tick):
        await RenderingServer.frame_post_draw
        var name: String = SHOTS[tick][0]
        require(get_viewport().get_texture().get_image().save_png(out.path_join("godot-%s.png" % name)) == OK, "capture")
        var s: PackedFloat64Array = cloth.read().summary
        print("PHYSZ_SCENE %s tick %d strain %.15f sphere depth %.7f m cloth water %.15f kg fire %.0f W wetness %.3f pond %.4f m" % [name, tick, s[7], s[12], s[1], hearth[0], hearth[3], water.position.y])
        if tick == SHOTS.keys().max():
            get_tree().quit()
    busy = false
