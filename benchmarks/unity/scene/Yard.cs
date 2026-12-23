using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Snapfzz.PhysZ;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Random = System.Random;

// The outdoor yard of benchmarks/godot/scene, drawn by Unity from committed PhysZ
// state. Cloth, waves, the drop ring, soil water, the sand crater, the fire, the
// rain and one wind for all of them come through the C# binding.
// Scans, light and film response are presentation and never write state.
// Everything here is in PhysZ axes. `Place` and `Build` change to Unity's.
// Run: Yard -shots <output dir>
public sealed class Yard : MonoBehaviour
{
    const double HZ = 60;
    // host input: gravity of the yard, m/s².
    const double GRAVITY = 9.81;
    // The bed sits below the turf by this much.
    const float DROP = .03f;
    const double GATHER = .78;
    static readonly int[] TIES = {0, 4, 8, 12, 381, 385, 389};
    static readonly Rect PIT = new Rect(-5.6f, .2f, 3.2f, 2.2f), PLOT = new Rect(-1, 3.4f, 2, 3);
    const int COLUMNS = 8, ROWS = 12;
    static readonly Vector2 IMPACT = new Vector2(-4, 1.3f);
    static readonly Vector3 HEARTH = new Vector3(2.15f, .22f, 1.9f);
    // Metres of gas column drawn above the hearth, in 64 rows.
    const float REACH = 3;
    // The pond the plot drains into: bed (m), area (m²) and water at the start (m³).
    static readonly double[] POND = {-.6, 26, 13};
    // A dry fire puts this into a pot, W.
    const double FIRE = 3200;
    // Rain of 90 mm/h between these ticks, in drops of 2 mm.
    const int RAIN = 185, DRY = 3745, STREAKS = 30000;
    const double DOWNPOUR = 90, DROP_MM = 2, HEADING_X = .6, HEADING_Z = -.8;
    static readonly Dictionary<string, (Vector3 from, Vector3 to, float angle)> VIEWS = new Dictionary<string, (Vector3, Vector3, float)>
    {
        ["wide"] = (new Vector3(1.6f, 1.75f, 6.6f), new Vector3(.1f, .75f, 0), 46),
        ["cloth"] = (new Vector3(1.15f, 1.3f, 2.2f), new Vector3(0, 1.06f, 0), 38),
        ["water"] = (new Vector3(3.1f, .62f, 2.9f), new Vector3(4.6f, -.2f, -1.4f), 46),
        ["sand"] = (new Vector3(.95f, .24f, .12f), new Vector3(-.1f, -.05f, 0), 40),
        ["soil"] = (new Vector3(.75f, .62f, 7), new Vector3(0, -.05f, 4.9f), 44),
        ["fire"] = (new Vector3(3, .95f, 3.75f), new Vector3(2.2f, .5f, 1.9f), 42),
    };
    // File name and view by tick. The wood takes about a minute to go out.
    static readonly SortedDictionary<int, (string name, string view)> SHOTS = new SortedDictionary<int, (string, string)>
    {
        [150] = ("cloth", "cloth"), [160] = ("water", "water"), [168] = ("sand", "sand"), [180] = ("fire", "fire"),
        [184] = ("wide", "wide"), [1400] = ("rain-fire", "fire"), [3700] = ("rain-out", "fire"),
        [3710] = ("rain-cloth", "cloth"), [3720] = ("rain-water", "water"), [3730] = ("rain-soil", "soil"),
        [3740] = ("rain-wide", "wide"), [3900] = ("after", "wide"),
    };

    readonly Random random = new Random(11);
    readonly Dictionary<string, Texture2D> tables = new Dictionary<string, Texture2D>();
    readonly List<(RenderParams look, Mesh mesh, int count)> plants = new List<(RenderParams, Mesh, int)>();
    readonly List<GameObject> solids = new List<GameObject>();
    readonly List<Transform> cords = new List<Transform>();
    Camera view;
    DepthOfField focus;
    Light sun, firelight;
    float sunlight;
    int tick;
    ClothWorld cloth;
    double[] pattern, pins, faces, modes, soil, wood, forcing, patter;
    ClothWorld.State dress;
    // Heat into the pot, embers, wetness, glow and steam of the last step.
    double[] hearth = {0, 0, 0, 0, 1, 0, 0};
    // Bare timber and stone: the outer tenth of a millimetre takes up water.
    double[] skin = {0, 0, 0, 0, 0, 0};
    Vector2 wind;
    double gust;
    Mesh[] garment;
    SphereShot shot;
    Vector3 stoneAt;
    Transform stone, water, flames;
    double crater, landing;
    Mesh pit;
    RenderParams streaks, splashes;

    float Rand() => (float)random.NextDouble();
    double Rate => tick >= RAIN && tick < DRY ? DOWNPOUR : 0;
    static float Smooth(float a, float b, float x)
    {
        float share = Mathf.Clamp01((x - a) / (b - a));
        return share * share * (3 - 2 * share);
    }
    static double[] Row(params object[] parts) =>
        parts.SelectMany(p => p is double[] row ? row : new[] {Convert.ToDouble(p)}).ToArray();
    static double[] Cut(double[] row, int from, int count) => new ArraySegment<double>(row, from, count).ToArray();
    static Color Linear(float r, float g, float b) => new Color(r, g, b).linear;

    // --- Unity side: meshes, places and tables ---

    static Texture2D Picture(string name) =>
        Resources.Load<Texture2D>(name) ?? throw new Exception("Missing picture " + name);

    static Material Skin(string shader, string kind = null)
    {
        var skin = new Material(Resources.Load<Shader>(shader) ?? throw new Exception("Missing shader " + shader));
        if (kind != null) skin.EnableKeyword(kind);
        return skin;
    }

    /// Triangles are clockwise from the front.
    static Mesh Build(IEnumerable<Vector3> places, IEnumerable<Vector3> normals, int[] triangles,
        List<Color> blend = null, List<Vector2> uv = null, List<Vector2> extent = null, Mesh mesh = null)
    {
        mesh = mesh ? mesh : new Mesh {indexFormat = IndexFormat.UInt32};
        mesh.Clear();
        mesh.SetVertices(places.Select(Snapfzz.PhysZ.Basis.Position).ToList());
        mesh.SetNormals(normals.Select(Snapfzz.PhysZ.Basis.Position).ToList());
        if (blend != null) mesh.SetColors(blend);
        if (uv != null) mesh.SetUVs(0, uv);
        if (extent != null) mesh.SetUVs(1, extent);
        mesh.SetTriangles(triangles, 0);
        return mesh;
    }

    static void Place(Transform t, Matrix4x4 m)
    {
        var swap = Matrix4x4.Scale(new Vector3(1, 1, -1));
        m = swap * m * swap;
        t.position = m.GetColumn(3);
        t.rotation = Quaternion.LookRotation(m.GetColumn(2), m.GetColumn(1));
        t.localScale = m.lossyScale;
    }

    Transform Add(Mesh mesh, Material skin, Matrix4x4 at, bool solid = true)
    {
        var node = new GameObject("part", typeof(MeshFilter), typeof(MeshRenderer));
        node.GetComponent<MeshFilter>().sharedMesh = mesh;
        node.GetComponent<MeshRenderer>().sharedMaterial = skin;
        node.GetComponent<MeshRenderer>().shadowCastingMode = solid ? ShadowCastingMode.On : ShadowCastingMode.Off;
        Place(node.transform, at);
        if (solid) solids.Add(node);
        return node.transform;
    }

    /// A kernel table as a texture. Row 0 is at v = 0.
    void Table(string name, double[] values, int from, int stride, int width, int height)
    {
        var texels = new ushort[4 * width * height];
        for (int i = 0; i < width * height; i++)
            for (int k = 0; k < Math.Min(stride, 4); k++)
                texels[4 * i + k] = Mathf.FloatToHalf((float)values[from + stride * i + k]);
        Show(name, Raw(texels, width, height, TextureFormat.RGBAHalf));
    }

    static Texture2D Raw<T>(T[] texels, int width, int height, TextureFormat format)
    {
        var map = new Texture2D(width, height, format, false, true);
        map.SetPixelData(texels, 0);
        map.Apply(false);
        return map;
    }

    void Show(string name, Texture2D map)
    {
        if (tables.TryGetValue(name, out var old)) Destroy(old);
        tables[name] = map;
        Shader.SetGlobalTexture(name, map);
    }

    // --- glTF: only what the three staged models use ---

#pragma warning disable 0649
    [Serializable] sealed class Gltf
    {
        public Named[] nodes; public Shape[] meshes; public Accessor[] accessors; public View[] bufferViews;
        public Surface[] materials; public Map[] textures; public Map[] images;
    }
    [Serializable] sealed class Named { public int mesh; }
    [Serializable] sealed class Shape { public Primitive[] primitives; }
    [Serializable] sealed class Primitive { public Attributes attributes; public int indices, material; }
    [Serializable] sealed class Attributes { public int POSITION, NORMAL, TEXCOORD_0; }
    [Serializable] sealed class Accessor { public int bufferView, byteOffset, componentType, count; }
    [Serializable] sealed class View { public int byteOffset, byteLength; }
    [Serializable] sealed class Surface { public Pbr pbrMetallicRoughness; public Link normalTexture; }
    [Serializable] sealed class Pbr { public Link baseColorTexture; public float[] baseColorFactor; public float roughnessFactor; }
    [Serializable] sealed class Link { public int index; }
    [Serializable] sealed class Map { public int source, bufferView; }
#pragma warning restore 0649

    sealed class Part { public Mesh mesh; public Pbr look; public Texture2D colour, detail; }

    static List<Part> Model(string name, bool pictures)
    {
        var file = Resources.Load<TextAsset>(name).bytes;
        int text = BitConverter.ToInt32(file, 12), body = 28 + text;
        var data = JsonUtility.FromJson<Gltf>(System.Text.Encoding.UTF8.GetString(file, 20, text));
        T[] Read<T>(int id, int lanes) where T : struct
        {
            var a = data.accessors[id];
            int size = System.Runtime.InteropServices.Marshal.SizeOf<T>() * lanes * a.count;
            var row = new T[lanes * a.count];
            Buffer.BlockCopy(file, body + data.bufferViews[a.bufferView].byteOffset + a.byteOffset, row, 0, size);
            return row;
        }
        Vector3[] Points(int id)
        {
            var row = Read<float>(id, 3);
            return Enumerable.Range(0, row.Length / 3).Select(i => new Vector3(row[3 * i], row[3 * i + 1], row[3 * i + 2])).ToArray();
        }
        var maps = new Dictionary<int, Texture2D>();
        Texture2D Embedded(int texture, bool linear)
        {
            if (maps.TryGetValue(texture, out var map)) return map;
            var at = data.bufferViews[data.images[data.textures[texture].source].bufferView];
            map = new Texture2D(2, 2, TextureFormat.RGBA32, true, linear) {anisoLevel = 8, filterMode = FilterMode.Trilinear};
            if (!map.LoadImage(new ArraySegment<byte>(file, body + at.byteOffset, at.byteLength).ToArray()))
                throw new Exception("Picture in " + name);
            return maps[texture] = map;
        }
        return data.nodes.Select(node =>
        {
            var p = data.meshes[node.mesh].primitives[0];
            var a = data.accessors[p.indices];
            var ids = a.componentType == 5123 ? Array.ConvertAll(Read<ushort>(p.indices, 1), x => (int)x) : Read<int>(p.indices, 1);
            // glTF fronts are counterclockwise.
            for (int i = 0; i < ids.Length; i += 3) (ids[i + 1], ids[i + 2]) = (ids[i + 2], ids[i + 1]);
            List<Vector2> uv = null;
            if (pictures)
            {
                var row = Read<float>(p.attributes.TEXCOORD_0, 2);
                uv = Enumerable.Range(0, row.Length / 2).Select(i => new Vector2(row[2 * i], row[2 * i + 1])).ToList();
            }
            var skin = data.materials[p.material];
            return new Part
            {
                mesh = Build(Points(p.attributes.POSITION), Points(p.attributes.NORMAL), ids, uv: uv), look = skin.pbrMetallicRoughness,
                colour = pictures ? Embedded(skin.pbrMetallicRoughness.baseColorTexture.index, false) : null,
                detail = pictures ? Embedded(skin.normalTexture.index, true) : null,
            };
        }).ToList();
    }

    // --- shapes the engines generate for the other scene ---

    static Mesh Box(Vector3 size)
    {
        var places = new List<Vector3>();
        var normals = new List<Vector3>();
        var ids = new List<int>();
        foreach (var n in new[] {Vector3.right, Vector3.left, Vector3.up, Vector3.down, Vector3.forward, Vector3.back})
        {
            var u = new Vector3(n.y, n.z, n.x);
            var v = Vector3.Cross(n, u);
            int at = places.Count;
            foreach (var (a, b) in new[] {(-1, -1), (1, -1), (1, 1), (-1, 1)})
            {
                places.Add(Vector3.Scale(size / 2, n + a * u + b * v));
                normals.Add(n);
            }
            // Unity's cross product only permutes numbers here: u × v = n, so this order is clockwise.
            ids.AddRange(new[] {at, at + 2, at + 1, at, at + 3, at + 2});
        }
        return Build(places, normals, ids.ToArray());
    }

    /// A surface over (around, along), both from 0 to 1.
    static Mesh Turned(int around, int along, Func<float, float, (Vector3 at, Vector3 normal)> point, bool caps = false, float half = 0)
    {
        var places = new List<Vector3>();
        var normals = new List<Vector3>();
        var uv = new List<Vector2>();
        var ids = new List<int>();
        for (int j = 0; j <= along; j++)
            for (int i = 0; i <= around; i++)
            {
                var (at, normal) = point(i / (float)around, j / (float)along);
                places.Add(at);
                normals.Add(normal.normalized);
                uv.Add(new Vector2(i / (float)around, j / (float)along));
                int a = j * (around + 1) + i;
                if (i < around && j < along) ids.AddRange(new[] {a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2});
            }
        if (caps)
            foreach (int end in new[] {0, along})
            {
                var up = end == 0 ? Vector3.down : Vector3.up;
                int first = places.Count;
                places.Add(up * half);
                normals.Add(up);
                uv.Add(Vector2.zero);
                for (int i = 0; i <= around; i++)
                {
                    places.Add(places[end * (around + 1) + i]);
                    normals.Add(up);
                    uv.Add(Vector2.zero);
                    if (i < around) ids.AddRange(end == 0 ? new[] {first, first + 1 + i, first + 2 + i} : new[] {first, first + 2 + i, first + 1 + i});
                }
            }
        return Build(places, normals, ids.ToArray(), uv: uv);
    }

    static Mesh Cylinder(float top, float bottom, float height, bool caps) => Turned(32, 1, (u, v) =>
    {
        var way = new Vector3(Mathf.Sin(u * 2 * Mathf.PI), 0, Mathf.Cos(u * 2 * Mathf.PI));
        return (way * Mathf.Lerp(bottom, top, v) + Vector3.up * (v - .5f) * height, way);
    }, caps, height / 2);

    static Mesh Flat(Rect rect, int nx, int nz) => Patch(rect, nx, nz, (_, _) => 0, (_, _) => Color.black);

    // A patch whose height is read from PhysZ, `lift` metres per vertex.
    static Mesh Patch(Rect rect, int nx, int nz, Func<float, float, float> lift, Func<float, float, Color> blend, Mesh mesh = null)
    {
        int row = nx + 1;
        var step = new Vector2(rect.width / nx, rect.height / nz);
        var places = new Vector3[row * (nz + 1)];
        var normals = new Vector3[places.Length];
        var colours = new List<Color>();
        var ids = new List<int>();
        for (int a = 0; a < places.Length; a++)
        {
            float x = rect.x + step.x * (a % row), z = rect.y + step.y * (a / row);
            places[a] = new Vector3(x, lift(x, z), z);
            colours.Add(blend(x, z));
        }
        for (int j = 0; j <= nz; j++)
            for (int i = 0; i < row; i++)
            {
                int a = j * row + i, left = Math.Max(i - 1, 0), right = Math.Min(i + 1, nx), back = Math.Max(j - 1, 0), front = Math.Min(j + 1, nz);
                normals[a] = new Vector3((places[j * row + left].y - places[j * row + right].y) / (step.x * (right - left)), 1,
                    (places[back * row + i].y - places[front * row + i].y) / (step.y * (front - back))).normalized;
                if (i < nx && j < nz) ids.AddRange(new[] {a, a + 1, a + row, a + 1, a + row + 1, a + row});
            }
        return Build(places, normals, ids.ToArray(), colours, mesh: mesh);
    }

    // --- the yard ---

    // The clamped probe lights the scene. What it loses becomes one shadowed sun.
    void BuildLight()
    {
        const float limit = 12, turn = .9f;
        var probe = Resources.Load<Texture2D>("probe");
        int w = probe.width, h = probe.height;
        var texels = probe.GetPixels();
        Vector3 Texel(int i, int j)
        {
            var c = texels[(h - 1 - j) * w + i];
            return new Vector3(c.r, c.g, c.b);
        }
        (Vector3 way, float solid) Way(int i, int j, int wide, int high)
        {
            float up = Mathf.PI * (.5f - (j + .5f) / high), side = 2 * Mathf.PI * ((i + .5f) / wide - turn - .25f), c = Mathf.Cos(up);
            return (new Vector3(c * Mathf.Cos(side), Mathf.Sin(up), c * Mathf.Sin(side)), 2 * Mathf.PI * Mathf.PI * c / wide / high);
        }
        Vector3 lost = Vector3.zero, middle = Vector3.zero;
        // Irradiance in nine harmonics, and a small copy for rough reflections.
        var round = new Vector3[9];
        const int SW = 128, SH = 64;
        var small = new Vector3[SW * SH];
        for (int j = 0; j < h; j++)
            for (int i = 0; i < w; i++)
            {
                var c = Texel(i, j);
                var (d, solid) = Way(i, j, w, h);
                var over = Vector3.Max(c - Vector3.one * limit, Vector3.zero) * solid;
                if (j < h / 2)
                {
                    lost += over;
                    middle += over.y * d;
                }
                c = Vector3.Min(c, Vector3.one * limit);
                small[j * SH / h * SW + i * SW / w] += c * ((float)SW * SH / w / h);
                var basis = new[] {.0795775f, .1591549f * d.y, .1591549f * d.z, .1591549f * d.x, .2984155f * d.x * d.y, .2984155f * d.y * d.z,
                    .0248680f * (3 * d.z * d.z - 1), .2984155f * d.x * d.z, .0746039f * (d.x * d.x - d.y * d.y)};
                for (int k = 0; k < 9; k++) round[k] += c * (basis[k] * solid);
            }
        var map = new Texture2D(SW, SH, TextureFormat.RGBAHalf, 6, true) {wrapModeV = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear};
        for (int mip = 0; mip < 6; mip++)
        {
            int mw = SW >> mip, mh = SH >> mip;
            float rough = mip / 5f, a2 = Mathf.Pow(rough, 4);
            var row = new Color[mw * mh];
            for (int k = 0; k < row.Length; k++)
            {
                var sum = Vector3.zero;
                float weight = 0;
                if (mip == 0) (sum, weight) = (small[k], 1);
                else
                {
                    // GGX lobe seen along its own normal, as in the usual split sum.
                    var n = Way(k % mw, k / mw, mw, mh).way;
                    for (int q = 0; q < small.Length; q++)
                    {
                        var (l, solid) = Way(q % SW, q / SW, SW, SH);
                        float nl = Vector3.Dot(n, l);
                        if (nl <= 0) continue;
                        float width = (1 + nl) / 2 * (a2 - 1) + 1, share = a2 / (width * width) * nl * solid;
                        sum += small[q] * share;
                        weight += share;
                    }
                }
                row[k] = new Color(sum.x / weight, sum.y / weight, sum.z / weight);
            }
            map.SetPixels(row, mip);
        }
        map.Apply(false);
        Show("_Probe", map);
        Shader.SetGlobalVectorArray("_Sh", round.Select(c => (Vector4)c).ToArray());
        Shader.SetGlobalTexture("_Photo", Picture("alps"));
        Shader.SetGlobalFloat("_Turn", turn);
        middle = middle.normalized;
        float strength = Mathf.Max(lost.x, lost.y, lost.z);
        var tint = lost / strength;
        sun = new GameObject("sun").AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.color = new Color(tint.x, tint.y, tint.z).gamma;
        sunlight = strength / Mathf.PI;
        sun.shadows = LightShadows.Soft;
        sun.transform.rotation = Quaternion.LookRotation(-Snapfzz.PhysZ.Basis.Position(middle));
        RenderSettings.sun = sun;
        Shader.SetGlobalVector("_Sun", middle);
        Shader.SetGlobalVector("_SunColour", tint * 90);
        RenderSettings.skybox = Skin("Sky");
        RenderSettings.ambientMode = AmbientMode.Flat;
        RenderSettings.ambientLight = Color.black;
        var volume = gameObject.AddComponent<Volume>();
        volume.isGlobal = true;
        var glow = volume.profile.Add<Bloom>(true);
        glow.threshold.value = 1.6f;
        glow.intensity.value = .12f;
        focus = volume.profile.Add<DepthOfField>(true);
        focus.highQualitySampling.value = true;
        focus.gaussianMaxRadius.value = .5f;
    }

    static float Bumps(float x, float z) => .5f * Mathf.Sin(x * .83f + 1.7f * Mathf.Sin(z * .61f))
        + .3f * Mathf.Sin(z * 1.37f + x * .9f) + .2f * Mathf.Sin(x * 2.9f - z * 2.1f);

    // Metres inside the pond, negative on land.
    static float Pond(float x, float z) => 2.7f - new Vector2((x - 4.9f) * .78f, z + 1.5f).magnitude + .22f * Bumps(x * 1.3f, z * 1.3f);

    static float Height(float x, float z)
    {
        float d = Pond(x, z), h = .025f * Bumps(x, z) * Smooth(0, 2, new Vector2(x, z).magnitude);
        return Mathf.Lerp(h, 0, Smooth(-1.2f, -.4f, d)) - .62f * Smooth(-.55f, 1.9f, d);
    }

    static Color Weights(float x, float z)
    {
        float shore = Smooth(-.75f, -.3f, Pond(x, z) + .12f * Bumps(x * 3.1f, z * 3.3f));
        float wear = Smooth(1.5f, .7f, new Vector2(x * .7f, z).magnitude + .25f * Bumps(x * 2, z * 2));
        float bed = Smooth(.5f, .2f, Mathf.Max(Mathf.Abs(x - PLOT.center.x) - 1, Mathf.Abs(z - PLOT.center.y) - 1.5f) + .05f * Bumps(x * 6, z * 6) + .2f);
        float dirt = Mathf.Max(wear * .8f, bed) * (1 - shore);
        return new Color((1 - shore) * (1 - dirt), dirt, shore, 0);
    }

    static bool Inside(Rect r, float grow, float x, float z) =>
        x >= r.xMin - grow && x <= r.xMax + grow && z >= r.yMin - grow && z <= r.yMax + grow;

    Material turf;

    void BuildGround()
    {
        turf = Skin("Yard", "GROUND");
        foreach (var (slot, name) in new[] {("Map", "grass-color"), ("Detail", "grass-detail"), ("DirtC", "dirt-color"), ("DirtD", "dirt-detail"),
            ("PebblesC", "pebbles-color"), ("PebblesD", "pebbles-detail"), ("SandC", "sand-color"), ("SandD", "sand-detail")})
            turf.SetTexture("_" + slot, Picture(name));
        Shader.SetGlobalVector("_PlotRect", new Vector4(PLOT.x, PLOT.y, PLOT.width, PLOT.height));
        // Cells grow from 8 cm near the yard to metres at the wood.
        const int n = 300;
        float Side(int i)
        {
            float t = 2f * i / n - 1;
            return 11 * t + 150 * Mathf.Pow(Mathf.Abs(t), 7) * Mathf.Sign(t);
        }
        var places = new List<Vector3>();
        var normals = new List<Vector3>();
        var blend = new List<Color>();
        var ids = new List<int>();
        for (int j = 0; j <= n; j++)
            for (int i = 0; i <= n; i++)
            {
                float x = Side(i), z = Side(j), h = Height(x, z);
                places.Add(new Vector3(x, h, z));
                normals.Add(new Vector3(h - Height(x + .03f, z), .03f, h - Height(x, z + .03f)).normalized);
                blend.Add(Weights(x, z));
                if (i == n || j == n) continue;
                float mx = (x + Side(i + 1)) / 2, mz = (z + Side(j + 1)) / 2;
                if (Inside(PIT, -.04f, mx, mz) || Inside(PLOT, -.05f, mx, mz)) continue;
                int a = j * (n + 1) + i;
                ids.AddRange(new[] {a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1});
            }
        Add(Build(places, normals, ids.ToArray(), blend), turf, Matrix4x4.identity);
    }

    Material Scanned(string name, float tile, Color tint, float relief = 1)
    {
        var skin = Skin("Yard", "SOLID");
        skin.SetTexture("_Map", Picture(name + "-color"));
        skin.SetTexture("_Detail", Picture(name + "-detail"));
        skin.SetFloat("_Tile", tile);
        skin.SetFloat("_Relief", relief);
        skin.SetFloat("_Soaks", 1);
        skin.SetColor("_Tint", tint);
        skin.SetVector("_Shift", new Vector3(Rand(), Rand(), Rand()));
        return skin;
    }

    void Board(Vector3 from, Vector3 to, float wide, float deep)
    {
        var up = (to - from).normalized;
        var side = Mathf.Abs(up.y) < .99f ? Vector3.Cross(up, Vector3.up).normalized : Vector3.right;
        var pose = new Matrix4x4(side, up, Vector3.Cross(side, up), (from + to) / 2);
        pose.m33 = 1;
        Add(Box(new Vector3(wide, (to - from).magnitude, deep)), Scanned("timber", .9f, new Color(.91f, .88f, .83f)), pose);
    }

    void BuildPit()
    {
        double[] loose = Surfaces.Material("loose@1", 4), iron = Surfaces.Material("shot-put@1", 3);
        // Gravity, sand contact, ball, launch angle in degrees, impulse in N s.
        shot = SphereShot.Aim(GRAVITY, loose[0], loose[1], loose[2], iron[0], iron[1], iron[2], 42, 43.56);
        crater = shot.SandDepth(loose[3]);
        stone = new GameObject("shot").transform;
        foreach (var part in Model("shot", false))
        {
            var skin = Skin("Yard", "SOLID");
            var c = part.look.baseColorFactor;
            // glTF factors are linear.
            skin.SetColor("_Tint", new Color(c[0], c[1], c[2]).gamma);
            skin.SetFloat("_Metal", 1);
            skin.SetFloat("_Rough", part.look.roughnessFactor);
            Add(part.mesh, skin, Matrix4x4.identity).SetParent(stone);
        }
        pit = Patch(PIT, 320, 220, Sand, (_, _) => new Color(0, 0, 0, 1));
        Add(pit, turf, Matrix4x4.identity);
        Vector3 a = new Vector3(PIT.xMin, 0, PIT.yMin), b = new Vector3(PIT.xMax, 0, PIT.yMin), c2 = new Vector3(PIT.xMax, 0, PIT.yMax), d = new Vector3(PIT.xMin, 0, PIT.yMax);
        foreach (var (from, to) in new[] {(a, b), (b, c2), (c2, d), (d, a)}) Board(from, to, .13f, .05f);
    }

    float Sand(float x, float z) => (float)shot.SandOffset(crater, x + landing - IMPACT.x, z - IMPACT.y) - DROP;

    void BuildSoil()
    {
        var beds = new float[COLUMNS * ROWS];
        for (int j = 0; j < ROWS; j++)
            for (int i = 0; i < COLUMNS; i++)
                beds[j * COLUMNS + i] = .002f * (ROWS - j) + .016f * Bumps(i * 2.3f, j * 1.7f) + .012f * Rand();
        // Hillside header: pond, rain mm, totals, no sediment, then columns, pitch, dt,
        // Manning, soil depth, porosity and rates.
        soil = Row(POND, new double[11], COLUMNS, .25, 1 / HZ, .035, .002, .4, 1e-4, 2e-7, 1e-7,
            beds.SelectMany(bed => new[] {bed, 0.0, 0}).ToArray());
        float Lift(float x, float z)
        {
            float u = Mathf.Clamp((x - PLOT.x) / .25f - .5f, 0, COLUMNS - 1), v = Mathf.Clamp((z - PLOT.y) / .25f - .5f, 0, ROWS - 1);
            int i = Math.Min((int)u, COLUMNS - 2), j = Math.Min((int)v, ROWS - 2), at = j * COLUMNS + i;
            float s = Smooth(0, 1, u - i), t = Smooth(0, 1, v - j);
            float bed = Mathf.Lerp(Mathf.Lerp(beds[at], beds[at + 1], s), Mathf.Lerp(beds[at + COLUMNS], beds[at + COLUMNS + 1], s), t) - DROP;
            float rim = Mathf.Min(x - PLOT.xMin, PLOT.xMax - x, z - PLOT.yMin, PLOT.yMax - z);
            return Mathf.Lerp(Height(x, z) + .0015f, bed, Smooth(0, .16f, rim));
        }
        Add(Patch(PLOT, 120, 180, Lift, Weights), turf, Matrix4x4.identity);
    }

    void BuildWater()
    {
        modes = Surfaces.Breeze(613, 30, HEADING_X, HEADING_Z);
        var mesh = Flat(new Rect(-4.5f, -4, 9, 8), 300, 260);
        mesh.bounds = new Bounds(Vector3.zero, new Vector3(9, 2, 8));
        water = Add(mesh, Skin("Water"), Matrix4x4.Translate(new Vector3(4.9f, 0, -1.5f)), false);
    }

    void BuildCloth()
    {
        var places = new List<double>();
        var ids = new List<int>();
        var seams = new List<int>();
        foreach (double side in new[] {-.27, .27})
        {
            int first = places.Count / 3;
            for (int j = 0; j < 29; j++)
                for (int i = 0; i < 13; i++)
                {
                    int n = first + 13 * j + i;
                    places.AddRange(new[] {(i - 6) * .045 + side, 1.68 - j * .045, 0});
                    if (i > 0 && j > 0) ids.AddRange(new[] {n - 14, n - 1, n - 13, n - 13, n - 1, n});
                }
        }
        for (int j = 0; j < 29; j++) seams.AddRange(new[] {13 * j + 12, 377 + 13 * j});
        pattern = ClothWorld.Pattern(Fabric.Denim, GRAVITY, .01, 3, ClothOptions.ProjectSurface, places.ToArray(), ids.ToArray(), TIES, seams.ToArray());
        cloth = new ClothWorld(pattern);
        dress = cloth.Read();
        faces = ids.Select(i => (double)i).ToArray();
        pins = TIES.SelectMany(pin => places.GetRange(3 * pin, 3)).ToArray();
        var denim = Skin("Yard", "DENIM");
        denim.SetTexture("_Map", Picture("denim-color"));
        denim.SetTexture("_Detail", Picture("denim-detail"));
        denim.SetColor("_Tint", new Color(.77f, .55f, .3f));
        denim.SetFloat("_Cull", 0);
        garment = new[] {new Mesh(), new Mesh()};
        foreach (var mesh in garment) Add(mesh, denim, Matrix4x4.identity);
        Add(Turned(64, 32, (u, v) =>
        {
            var way = new Vector3(Mathf.Sin(v * Mathf.PI) * Mathf.Sin(u * 2 * Mathf.PI), -Mathf.Cos(v * Mathf.PI), Mathf.Sin(v * Mathf.PI) * Mathf.Cos(u * 2 * Mathf.PI));
            return (way * .24f, way);
        }), Scanned("leather", .3f, new Color(.72f, .56f, .38f), 2), Matrix4x4.Translate(new Vector3(0, 1, -.26f)));
        foreach (float x in new[] {-.95f, .95f}) Board(new Vector3(x, -.12f, 0), new Vector3(x, 1.84f, 0), .1f, .1f);
        Board(new Vector3(-1.07f, 1.88f, 0), new Vector3(1.07f, 1.88f, 0), .11f, .11f);
        var hemp = Skin("Yard", "SOLID");
        hemp.SetColor("_Tint", new Color(.61f, .54f, .42f));
        hemp.SetFloat("_Rough", .95f);
        // A cord goes once around the beam, seen along x.
        var loop = Turned(32, 8, (u, v) =>
        {
            float a = u * 2 * Mathf.PI, b = v * 2 * Mathf.PI;
            var way = new Vector3(0, Mathf.Cos(a), Mathf.Sin(a));
            var normal = way * Mathf.Cos(b) + Vector3.right * Mathf.Sin(b);
            return (way * .08f + normal * .0045f, normal);
        });
        for (int i = 0; i < TIES.Length; i++)
        {
            // Thinner than a shadow texel, so a cord would only shade itself.
            cords.Add(Add(Cylinder(.0035f, .0035f, 1, false), hemp, Matrix4x4.identity, false));
            Add(loop, hemp, Matrix4x4.Translate(new Vector3((float)(pins[3 * i] * GATHER), 1.88f, 0)), false);
        }
    }

    // Uniform Catmull-Rom through committed vertices, first along rows then columns.
    static Vector3[] SmoothLine(Func<int, Vector3> point, int count)
    {
        var line = new Vector3[(count - 1) * 4 + 1];
        for (int i = 0; i < line.Length; i++)
        {
            int at = Math.Min(i / 4, count - 2);
            float f = i / 4f - at;
            Vector3 P(int k) => point(Math.Min(Math.Max(at + k, 0), count - 1));
            Vector3 a = P(-1), b = P(0), c = P(1), d = P(2);
            line[i] = .5f * (2 * b + f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * b - a - 3 * c + d))));
        }
        return line;
    }

    void ShowCloth()
    {
        var p = cloth.Positions;
        Vector3 Committed(int i) => new Vector3((float)p[3 * i], (float)p[3 * i + 1], (float)p[3 * i + 2]);
        for (int side = 0; side < 2; side++)
        {
            var rows = Enumerable.Range(0, 29).Select(j => SmoothLine(i => Committed(377 * side + 13 * j + i), 13)).ToArray();
            var columns = Enumerable.Range(0, 49).Select(i => SmoothLine(j => rows[j][i], 29)).ToArray();
            var places = new List<Vector3>();
            var normals = new List<Vector3>();
            var uv = new List<Vector2>();
            var extent = new List<Vector2>();
            var ids = new List<int>();
            for (int j = 0; j < 113; j++)
                for (int i = 0; i < 49; i++)
                {
                    var across = columns[Math.Min(i + 1, 48)][j] - columns[Math.Max(i - 1, 0)][j];
                    var down = columns[i][Math.Min(j + 1, 112)] - columns[i][Math.Max(j - 1, 0)];
                    places.Add(columns[i][j]);
                    normals.Add(Vector3.Cross(down, across).normalized);
                    uv.Add(new Vector2(i, j) * .0225f);
                    extent.Add(new Vector2(.54f, 1.26f));
                    int a = 49 * j + i;
                    if (i < 48 && j < 112) ids.AddRange(new[] {a, a + 1, a + 49, a + 1, a + 50, a + 49});
                }
            Build(places, normals, ids.ToArray(), uv: uv, extent: extent, mesh: garment[side]);
            garment[side].RecalculateBounds();
        }
        for (int i = 0; i < TIES.Length; i++)
        {
            Vector3 pin = Committed(TIES[i]), tie = new Vector3((float)(pins[3 * i] * GATHER), 1.825f, 0);
            Place(cords[i], Matrix4x4.TRS((pin + tie) / 2, Quaternion.FromToRotation(Vector3.up, tie - pin), new Vector3(1, (tie - pin).magnitude + .02f, 1)));
        }
    }

    // Two triangles for each side of a block. A corner is x + 2 y + 4 z.
    static readonly int[] BLOCK = {5, 7, 3, 5, 3, 1, 6, 4, 2, 2, 4, 0, 7, 6, 3, 3, 6, 2, 4, 5, 1, 4, 1, 0, 6, 7, 5, 6, 5, 4, 3, 2, 1, 1, 2, 0};

    void BuildFire()
    {
        var bark = Skin("Yard", "EMBER");
        bark.SetTexture("_Map", Picture("bark-color"));
        bark.SetTexture("_Detail", Picture("bark-detail"));
        for (int i = 0; i < 7; i++)
        {
            float turn = i * .9f + .25f * Rand(), lean = .92f + .3f * Rand(), top = .027f + .01f * Rand();
            var way = new Vector3(Mathf.Cos(turn), 0, Mathf.Sin(turn));
            Add(Cylinder(top, top + .008f, .6f, true), bark, Matrix4x4.TRS(new Vector3(HEARTH.x, .03f + .3f * Mathf.Cos(lean), HEARTH.z) + way * .25f,
                Quaternion.FromToRotation(Vector3.up, Vector3.up * Mathf.Cos(lean) - way * Mathf.Sin(lean)), Vector3.one));
        }
        var ash = Skin("Yard", "EMBER");
        ash.SetFloat("_Flat", 1);
        Add(Flat(new Rect(-.6f, -.6f, 1.2f, 1.2f), 1, 1), ash, Matrix4x4.Translate(new Vector3(HEARTH.x, Height(HEARTH.x, HEARTH.z) + .012f, HEARTH.z)), false);
        // Charcoal: loose blocks with broken corners.
        var dice = new System.Random(7);
        float Roll() => (float)dice.NextDouble();
        var places = new List<Vector3>();
        var normals = new List<Vector3>();
        for (int i = 0; i < 900; i++)
        {
            float turn = 2 * Mathf.PI * Roll(), far = .36f * Mathf.Pow(Roll(), .7f);
            var spin = Quaternion.Euler(360 * Roll(), 360 * Roll(), 360 * Roll());
            var place = new Vector3(far * Mathf.Cos(turn), .012f + .03f * (1 - far / .36f) * Roll(), far * Mathf.Sin(turn));
            float size = .012f + .026f * Mathf.Pow(Roll(), 2);
            var corners = Enumerable.Range(0, 8).Select(k => place + spin * (new Vector3(k & 1, k >> 1 & 1, k >> 2) - Vector3.one / 2)
                * ((.75f + .5f * Roll()) * size)).ToArray();
            for (int k = 0; k < BLOCK.Length; k += 3)
            {
                Vector3 a = corners[BLOCK[k]], b = corners[BLOCK[k + 1]], c = corners[BLOCK[k + 2]];
                var face = Vector3.Cross(c - a, b - a).normalized;
                places.AddRange(new[] {a, b, c});
                normals.AddRange(new[] {face, face, face});
            }
        }
        var coals = Skin("Yard", "EMBER");
        coals.SetFloat("_Flat", 2);
        Add(Build(places, normals, Enumerable.Range(0, places.Count).ToArray()), coals, Matrix4x4.Translate(new Vector3(HEARTH.x, Height(HEARTH.x, HEARTH.z), HEARTH.z)));
        var cloud = new Texture3D(32, 32, 32, TextureFormat.R8, false) {wrapMode = TextureWrapMode.Repeat};
        cloud.SetPixelData(Clouds(32), 0);
        cloud.Apply(false);
        Shader.SetGlobalTexture("_Cloud", cloud);
        wood = Surfaces.Material("campfire@1", 4);
        // Soot sheets of a wood flame, K.
        var glow = Surfaces.Incandescence(1500, 1330, 1365, 1400, 1434, 1469, 1504, 1538, 1573);
        Shader.SetGlobalVectorArray("_Soots", Enumerable.Range(0, 8).Select(i => new Vector4((float)glow[3 * i], (float)glow[3 * i + 1], (float)glow[3 * i + 2])).ToArray());
        Shader.SetGlobalVector("_Bed", HEARTH);
        Shader.SetGlobalFloat("_Reach", REACH);
        flames = Add(Box(Vector3.one), Skin("Fire"), Matrix4x4.identity, false);
        firelight = new GameObject("firelight").AddComponent<Light>();
        firelight.type = LightType.Point;
        firelight.color = new Color(1, .64f, .36f);
        firelight.range = 6;
        firelight.shadows = LightShadows.Soft;
        firelight.transform.position = Snapfzz.PhysZ.Basis.Position(HEARTH + Vector3.up * .25f);
    }

    // Seamless gradient noise in three octaves, stretched over the whole byte.
    byte[] Clouds(int n)
    {
        var dice = new Random(5);
        float Side() => (float)dice.NextDouble() - .5f;
        var way = Enumerable.Range(0, 4096).Select(_ => new Vector3(Side(), Side(), Side()).normalized).ToArray();
        float Noise(Vector3 p, int period)
        {
            var cell = Vector3Int.FloorToInt(p);
            var f = p - cell;
            Vector3 s = new Vector3(Smooth(0, 1, f.x), Smooth(0, 1, f.y), Smooth(0, 1, f.z));
            float sum = 0;
            for (int k = 0; k < 8; k++)
            {
                int x = k & 1, y = k >> 1 & 1, z = k >> 2;
                int id = (cell.x + x) % period + (cell.y + y) % period * 16 + (cell.z + z) % period * 256;
                sum += Vector3.Dot(way[id], f - new Vector3(x, y, z)) * (x > 0 ? s.x : 1 - s.x) * (y > 0 ? s.y : 1 - s.y) * (z > 0 ? s.z : 1 - s.z);
            }
            return sum;
        }
        var values = new float[n * n * n];
        for (int i = 0; i < values.Length; i++)
        {
            var p = new Vector3(i % n, i / n % n, i / n / n) / n;
            values[i] = Noise(p * 4, 4) + .5f * Noise(p * 8, 8) + .25f * Noise(p * 16, 16);
        }
        float low = values.Min(), high = values.Max();
        return Array.ConvertAll(values, v => (byte)(255 * (v - low) / (high - low)));
    }

    void ShowFire()
    {
        var heights = Enumerable.Range(0, 64).Select(i => REACH * i / 63.0).ToArray();
        var gas = Surfaces.Flame(Row(hearth[1], wood[0], wood[1], .24, 20, wind.x, wind.y, wood[2], wood[3], heights));
        // Rain that boiled off in this step, in saturated air, as 5 µm droplets.
        var steam = Surfaces.Steam(Row(hearth[6], 0, 1 / HZ, 20, .95, wind.x, wind.y, 5e-6, heights));
        var texels = new double[64 * 4 * 4];
        Vector3 low = HEARTH - new Vector3(.5f, .2f, .5f), high = HEARTH + new Vector3(.5f, REACH, .5f);
        for (int column = 0; column < 2; column++)
            for (int i = 0; i < 64; i++)
            {
                // Per height: age, drift x and z, speed, gas in °C, radius, extinction.
                var g = column == 0 ? Cut(gas, 5 + 7 * i, 7) : Cut(steam, 1 + 7 * i, 7);
                new[] {g[1], g[2], g[0], g[5]}.CopyTo(texels, 512 * column + 4 * i);
                new[] {g[4], g[6], g[3], 0}.CopyTo(texels, 512 * column + 256 + 4 * i);
                float wide = 2 * (float)g[5] + .3f * column;
                var middle = HEARTH + new Vector3((float)g[1], 0, (float)g[2]);
                low = Vector3.Min(low, middle - new Vector3(wide, 0, wide));
                high = Vector3.Max(high, middle + new Vector3(wide, 0, wide));
            }
        low.y = HEARTH.y - .2f;
        Table("_Column", texels, 0, 4, 64, 4);
        Place(flames, Matrix4x4.TRS((low + high) / 2, Quaternion.identity, high - low));
        flames.gameObject.SetActive(gas[0] > 0 || steam[0] > 0);
        Shader.SetGlobalVector("_Low", low);
        Shader.SetGlobalVector("_High", high);
        Shader.SetGlobalVector("_Wind", wind);
        Shader.SetGlobalFloat("_Air", 20);
        Shader.SetGlobalFloat("_Tip", (float)gas[3]);
        Shader.SetGlobalFloat("_Puffs", (float)gas[4]);
        Shader.SetGlobalFloat("_Steaming", steam[0] > 0 ? 1 : 0);
        Shader.SetGlobalFloat("_Heat", (float)hearth[4]);
        float beat = 2 * Mathf.PI * (float)(gas[4] * tick / HZ);
        firelight.intensity = (float)gas[1] * 8e-5f * (1 + .14f * Mathf.Sin(beat) + .08f * Mathf.Sin(2.7f * beat));
    }

    void Plant(Mesh mesh, Material skin, List<Vector4> rows)
    {
        if (rows.Count == 0) return;
        var spots = new GraphicsBuffer(GraphicsBuffer.Target.Structured, rows.Count, 16);
        spots.SetData(rows);
        var props = new MaterialPropertyBlock();
        props.SetBuffer("_Spots", spots);
        plants.Add((new RenderParams(skin)
        {
            matProps = props, worldBounds = new Bounds(Vector3.zero, Vector3.one * 220), shadowCastingMode = ShadowCastingMode.On, receiveShadows = true,
        }, mesh, rows.Count / 4));
    }

    Vector4 Shade()
    {
        float shade = .7f + .45f * Rand();
        return new Vector4(shade * (.92f + .16f * Rand()), shade, shade * .95f, 0);
    }

    void BuildPlants()
    {
        var tufts = Model("grass", true).OrderBy(p => p.mesh.GetIndexCount(0)).ToList();
        var blade = Skin("Yard", "GRASS");
        blade.SetTexture("_Map", tufts[0].colour);
        blade.SetTexture("_Detail", Picture("blades-alpha"));
        blade.SetFloat("_Cull", 0);
        var sets = Enumerable.Range(0, 5).Select(_ => new List<Vector4>()).ToArray();
        for (int i = 0; i < 52000; i++)
        {
            float far = 36 * Mathf.Pow(Rand(), 1.2f), turn = Rand() * 2 * Mathf.PI, x = far * Mathf.Cos(turn), z = far * Mathf.Sin(turn) + 1;
            if (Weights(x, z).r < .75f || Inside(PIT, .12f, x, z) || Inside(PLOT, .1f, x, z)
                || new Vector2(x - HEARTH.x, z - HEARTH.z).magnitude < .75f
                || VIEWS.Values.Any(v => new Vector2(v.from.x - x, v.from.z - z).magnitude < .45f)) continue;
            // Short undergrowth between a few tall seed heads.
            float size = Rand() < .75f ? .3f + .45f * Rand() : .7f + .7f * Rand();
            sets[random.Next(far < 7 ? 5 : far < 14 ? 3 : 2)].AddRange(new[]
                {new Vector4(x, Height(x, z) - .006f, z, Rand() * 2 * Mathf.PI), new Vector4(size + .35f, size), Shade(), Vector4.zero});
        }
        for (int i = 0; i < 5; i++) Plant(tufts[i].mesh, blade, sets[i]);
        var needles = Skin("Yard", "CONIFER");
        needles.SetTexture("_Map", Picture("conifers-color"));
        needles.SetTexture("_Detail", Picture("conifers-detail"));
        needles.SetFloat("_Cull", 0);
        var cells = new List<float[]>();
        for (int i = 0; i < 5; i++) cells.Add(new[] {i * 819, 0, 819, 1408, new[] {9.353f, 9.353f, 7.777f, 7.777f, 7.704f}[i]});
        for (int i = 0; i < 12; i++) cells.Add(new[] {i * 341, 1408, 341, 1024, new[] {21.265f, 18.856f, 21.374f}[i / 4]});
        var taken = new List<Vector2>();
        var trees = new List<Vector4>();
        while (taken.Count < 420)
        {
            float turn = Rand() * 2 * Mathf.PI, far = 17 + 75 * Rand();
            var at = new Vector2(Mathf.Cos(turn), Mathf.Sin(turn)) * far;
            if (at.y > 0 && far < 40 || Mathf.Sin(at.x * .09f + 1) + Mathf.Sin(at.y * .11f + at.x * .03f) < .1f || taken.Any(p => (p - at).magnitude < 2.2f)) continue;
            taken.Add(at);
            var cell = cells[random.Next(far < 40 ? 5 : 17)];
            float size = .5f + .6f * Rand(), left = (cell[0] + 2) / 4096, right = (cell[0] + cell[2] - 2) / 4096;
            // Cells are measured from the bottom of the atlas. Half of the trees mirror.
            if (Rand() < .5f) (left, right) = (right, left);
            trees.AddRange(new[] {new Vector4(at.x, Height(at.x, at.y) - .1f, at.y, 0), new Vector4(cell[4] * cell[2] / cell[3] * size, cell[4] * size),
                Shade(), new Vector4(left, 1 - (cell[1] + cell[3] - 2) / 2432, right, 1 - cell[1] / 2432)});
        }
        Plant(Build(new[] {new Vector3(-.5f, 0, 0), new Vector3(.5f, 0, 0), new Vector3(.5f, 1, 0), new Vector3(-.5f, 1, 0)},
            Enumerable.Repeat(Vector3.forward, 4), new[] {0, 2, 1, 0, 3, 2}), needles, trees);
        var rocks = Model("rocks", true);
        var skins = new Dictionary<Texture2D, Material>();
        void Rock(Vector3 at, float size)
        {
            var part = rocks[random.Next(rocks.Count)];
            if (!skins.TryGetValue(part.colour, out var skin))
            {
                skins[part.colour] = skin = Skin("Yard", "SOLID");
                skin.SetTexture("_Map", part.colour);
                skin.SetTexture("_Detail", part.detail);
                skin.SetFloat("_Tile", 0);
                skin.SetFloat("_Soaks", 1);
            }
            part.mesh.RecalculateBounds();
            var box = part.mesh.bounds.size;
            Add(part.mesh, skin, Matrix4x4.TRS(at, Quaternion.Euler(0, 360 * Rand(), 0), Vector3.one * (size / Mathf.Max(box.x, box.y, box.z))));
        }
        for (int i = 0; i < 46; i++)
        {
            float turn = Rand() * 2 * Mathf.PI, wide = .96f + .1f * Rand(), x = (4.9f + 3.35f * Mathf.Cos(turn)) * wide, z = (-1.5f + 2.65f * Mathf.Sin(turn)) * wide;
            Rock(new Vector3(x, Height(x, z) - .02f, z), .06f + .28f * Mathf.Pow(Rand(), 3));
        }
        for (int i = 0; i < 11; i++)
        {
            float turn = i * 2 * Mathf.PI / 11 + .2f * Rand();
            Rock(new Vector3(HEARTH.x + .5f * Mathf.Cos(turn), -.01f, HEARTH.z + .5f * Mathf.Sin(turn)), .13f + .07f * Rand());
        }
    }

    // Streaks and splashes. One drawn drop stands for about fifty real ones.
    void BuildRain()
    {
        var wet = Surfaces.Patter(DROP_MM, 5e-4, GRAVITY, 0, 0, .18, 64);
        var table = Surfaces.Splash(DROP_MM, GRAVITY, .4, .08, 64, 128);
        var path = Cut(wet, 5, 192).Concat(Enumerable.Range(0, 64).SelectMany(i => new[] {0, table[9 + 130 * i], table[10 + 130 * i]})).ToArray();
        Table("_Swell", Enumerable.Range(0, 64).SelectMany(i => Cut(table, 11 + 130 * i, 128)).ToArray(), 0, 1, 128, 64);
        Table("_Path", path, 0, 3, 64, 2);
        Shader.SetGlobalVector("_Lasts", new Vector2(.18f, .4f));
        RenderParams Drops(string name) => new RenderParams(Skin(name)) {worldBounds = new Bounds(Vector3.zero, Vector3.one * 100)};
        streaks = Drops("Streak");
        splashes = Drops("Splash");
    }

    // Heights that stop the drops around the view, found along their fall.
    void Shelter()
    {
        const int n = 512;
        var slant = new Vector2((float)patter[1], (float)patter[2]);
        Vector3 from = Snapfzz.PhysZ.Basis.Position(view.transform.position), ahead = Snapfzz.PhysZ.Basis.Position(view.transform.forward);
        var middle = new Vector2(from.x, from.z) + new Vector2(ahead.x, ahead.z).normalized * 5;
        var colliders = solids.Select(node =>
        {
            var collider = node.AddComponent<MeshCollider>();
            collider.sharedMesh = node.GetComponent<MeshFilter>().sharedMesh;
            return collider;
        }).ToList();
        Physics.queriesHitBackfaces = true;
        Physics.SyncTransforms();
        var roofs = new float[n * n];
        for (int k = 0; k < roofs.Length; k++)
        {
            var foot = middle + (new Vector2(k % n + .5f, k / n + .5f) / n - Vector2.one / 2) * 14;
            Vector2 high = foot - slant * 7, low = foot + slant * 2;
            Vector3 top = Snapfzz.PhysZ.Basis.Position(new Vector3(high.x, 7, high.y)), end = Snapfzz.PhysZ.Basis.Position(new Vector3(low.x, -2, low.y));
            roofs[k] = Physics.Raycast(top, end - top, out var hit, (end - top).magnitude) ? hit.point.y : -100;
        }
        foreach (var collider in colliders) DestroyImmediate(collider);
        Show("_Roofs", Raw(roofs, n, n, TextureFormat.RFloat));
        Shader.SetGlobalVector("_Middle", middle);
        Shader.SetGlobalVector("_Slant", slant);
    }

    void Look(string name)
    {
        var (from, to, angle) = VIEWS[name];
        // Frame the crater together with the ball that made it.
        if (name == "sand")
        {
            var middle = (new Vector3(IMPACT.x, 0, IMPACT.y) + stoneAt) / 2;
            middle.y = 0;
            from += middle;
            to += middle;
        }
        view.transform.position = Snapfzz.PhysZ.Basis.Position(from);
        view.transform.LookAt(Snapfzz.PhysZ.Basis.Position(to));
        view.fieldOfView = angle;
        float range = (to - from).magnitude;
        focus.mode.value = name == "wide" ? DepthOfFieldMode.Off : DepthOfFieldMode.Gaussian;
        focus.gaussianStart.value = range * 1.6f;
        focus.gaussianEnd.value = range * 20;
    }

    // One committed tick. Everything visible below reads its result.
    void Step()
    {
        tick++;
        // Air at 1.2 m/s with one gust. Output: speed, x, z, rain depth and mass, gust left.
        forcing = Surfaces.Forcing(Rate, 1.2, HEADING_X, HEADING_Z, 2, 1.5, gust, tick == 60 ? 1 : 0, DROP_MM, 1 / HZ);
        wind = new Vector2((float)forcing[1], (float)forcing[2]);
        gust = forcing[5];
        hearth = Surfaces.Hearth(FIRE, wood[0], .24, forcing[4], hearth[3], hearth[4], 1 / HZ);
        double share = Math.Min(tick / 50.0, 1), drawn = 1 + (GATHER - 1) * (share * share * (3 - 2 * share));
        // Hand-drawn curtain folds: neighbouring ties sit either side of the beam.
        var held = TIES.SelectMany((_, i) => new[] {pins[3 * i] * drawn, pins[3 * i + 1], (1 - drawn) * (i % 2 == 1 ? .14 : -.14)}).ToArray();
        // Rain on the shadow of the cloth, from its last shape and the slant of the drops.
        var caught = Surfaces.Drench(Row(forcing[4], forcing[6], forcing[1], forcing[2], pattern[11], cloth.Positions, faces));
        cloth.Stage(held, new[] {forcing[1], 0, forcing[2]}, new[] {0, 1, -.26, .24}, caught[0]);
        dress = cloth.Step(1 / HZ);
        modes = Surfaces.WindWaves(Row(1 / HZ, .6, forcing[1], forcing[2], 1.2, 6, 0, modes));
        // What runs off a post is gone, so its film starts dry in each step.
        skin = Surfaces.Patch(1, 2e-4, .5, 1e-4, 0, 1e-7, 0, skin[1], 0, 0, 0, forcing[3], 1 / HZ);
        soil[3] = forcing[3];
        var land = Surfaces.Hillside(soil);
        soil[2] = land[0];
        Array.Copy(land, 5, soil, 4, 5);
        Array.Copy(land, 11, soil, 23, land.Length - 11);
        Place(water, Matrix4x4.Translate(new Vector3(4.9f, (float)land[1], -1.5f)));
        var s = shot.Advance(2);
        if (s.FirstContactXM >= 0 && landing == 0)
        {
            landing = s.FirstContactXM;
            Patch(PIT, 320, 220, Sand, (_, _) => new Color(0, 0, 0, 1), pit);
        }
        stoneAt = new Vector3((float)(IMPACT.x + s.XM - (landing > 0 ? landing : 7)), (float)shot.CenterM(crater) - DROP, IMPACT.y);
        Place(stone, Matrix4x4.TRS(stoneAt, Quaternion.Euler(0, 0, (float)s.RotationZRad * Mathf.Rad2Deg), Vector3.one));
    }

    void Present()
    {
        ShowCloth();
        ShowFire();
        Table("_Waves", Surfaces.WindWaves(Row(0, .6, 0, 0, 1.2, 6, 128, modes)), modes.Length, 3, 128, 128);
        Table("_Ring", Surfaces.Ripple(Math.Max(tick / HZ % 2.4, .02), 1e-6, .0011, .012, .004, 401, 1.5, 200, 256), 0, 2, 401, 1);
        Shader.SetGlobalVector("_Drop", new Vector4(4.35f, .15f, Rate == 0 ? 1.6f : 0, 0));
        ShowWet();
        Shader.SetGlobalFloat("_Grain", tick % 61);
    }

    // How wet everything looks, and how much of the view the rain hides.
    void ShowWet()
    {
        var damp = Surfaces.Wetness(Row(soil[15], soil[18], soil[19], Cut(soil, 23, soil.Length - 23)));
        // Ground, then bare timber and stone that soak up nothing, then the cloth.
        var looks = Surfaces.Gloss(Row(damp[0], damp[1], 1, 1, 0, skin[2], 1, 1, 0, dress.RetainedKg, dress.DryKg, pattern[6],
            Enumerable.Range(0, COLUMNS * ROWS).SelectMany(i => new[] {damp[2 + 3 * i], damp[3 + 3 * i], 1, 1}).ToArray()));
        Shader.SetGlobalVector("_Soak", new Vector2((float)looks[0], (float)looks[1]));
        Table("_Plot", looks, 6, 2, COLUMNS, ROWS);
        Shader.SetGlobalFloat("_Drenched", (float)looks[4]);
        Shader.SetGlobalFloat("_Wet", (float)looks[2]);
        // The photographed mountains begin about 600 m away.
        var air = Surfaces.Haze(Rate, 600);
        // host input: a closed cloud deck hides the sun from 2 mm/h.
        float veil = Mathf.Max((float)air[1], .94f * Mathf.Min(1, (float)Rate / 2));
        sun.intensity = sunlight * (1 - veil);
        // A camera opens up under cloud.
        Shader.SetGlobalFloat("_Exposure", 1.75f * (1 + .6f * veil));
        // Thin valley haze pulls the wood toward the photograph behind it. The clear
        // air of the photograph adds to the rain.
        var haze = Linear(Mathf.Lerp(.56f, .68f, veil), Mathf.Lerp(.66f, .71f, veil), Mathf.Lerp(.8f, .74f, veil)) * .55f;
        haze.a = .0025f + (float)air[0];
        Shader.SetGlobalVector("_Haze", haze);
        Shader.SetGlobalFloat("_Veil", veil);
        patter = Surfaces.Patter(DROP_MM, 5e-4, GRAVITY, forcing[1], forcing[2], .18, 2);
        Shader.SetGlobalFloat("_Now", (float)(tick / HZ));
        Shader.SetGlobalFloat("_Speed", (float)patter[0]);
        Shader.SetGlobalFloat("_Shown", (float)(Rate / DOWNPOUR));
        Shader.SetGlobalFloat("_Level", water.position.y);
    }

    void Draw()
    {
        foreach (var (look, mesh, count) in plants) Graphics.RenderMeshPrimitives(look, mesh, 0, count);
        if (Rate == 0) return;
        Graphics.RenderPrimitives(streaks, MeshTopology.Triangles, 6, STREAKS);
        Graphics.RenderPrimitives(splashes, MeshTopology.Triangles, 6, 3 * STREAKS);
    }

    IEnumerator Start()
    {
        // A failed kernel or shader must fail the run.
        Application.logMessageReceived += (text, _, kind) =>
        {
            if (kind == LogType.Exception || kind == LogType.Error) Application.Quit(1);
        };
        var words = Environment.GetCommandLineArgs();
        string shots = Array.IndexOf(words, "-shots") is var at && at > 0 ? words[at + 1] : null;
        Application.targetFrameRate = shots == null ? (int)HZ : -1;
        view = new GameObject("camera").AddComponent<Camera>();
        view.nearClipPlane = .03f;
        view.farClipPlane = 600;
        view.allowMSAA = true;
        view.gameObject.AddComponent<UniversalAdditionalCameraData>().renderPostProcessing = true;
        BuildLight();
        BuildGround();
        BuildPit();
        BuildSoil();
        BuildWater();
        BuildCloth();
        BuildFire();
        BuildPlants();
        BuildRain();
        Look("wide");
        if (shots == null)
            while (true)
            {
                Step();
                Present();
                if (tick == RAIN) Shelter();
                Draw();
                yield return null;
            }
        view.enabled = false;
        var target = new RenderTexture(1600, 1000, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var picture = new Texture2D(1600, 1000, TextureFormat.RGB24, false);
        foreach (var (until, shot_) in SHOTS)
        {
            // Nothing is seen between the shots, so a capture steps without drawing.
            while (tick < until)
            {
                Step();
                if (tick % 60 == 0) yield return null;
            }
            Look(shot_.view);
            Present();
            if (Rate > 0) Shelter();
            Draw();
            view.targetTexture = target;
            view.Render();
            RenderTexture.active = target;
            picture.ReadPixels(new Rect(0, 0, 1600, 1000), 0, 0);
            File.WriteAllBytes(Path.Combine(shots, "unity-" + shot_.name + ".png"), picture.EncodeToPNG());
            Debug.Log(FormattableString.Invariant($"PHYSZ_SCENE {shot_.name} tick {tick} strain {dress.MaxStrain:F15} sphere depth {dress.SphereDepthM:F7} m cloth water {dress.RetainedKg:F15} kg fire {hearth[0]:F0} W wetness {hearth[3]:F3} pond {water.position.y:F4} m"));
            yield return null;
        }
        Application.Quit(0);
    }

    void OnDestroy()
    {
        cloth?.Dispose();
        shot?.Dispose();
    }
}
