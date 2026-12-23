using System;
using System.Linq;
using Snapfzz.PhysZ;
using UnityEngine;

public static class PlayerCheck
{
    static void Require(bool ok)
    {
        if (!ok) throw new Exception("PhysZ player assertion failed");
    }

    static FieldFrame Open(double[] row) =>
        new FieldFrame((uint)row[0], (uint)row[1], (uint)row[2], (uint)row[3],
            row[4], row[5], row[6], row[7], row[8], row[9], row[10], row[11]);

    static double[] Next(double[] row, FieldFrame frame)
    {
        var next = (double[])row.Clone();
        next[2]++;
        next[10] = frame.A;
        next[11] = frame.B;
        return Open(next).Sample(row[12], row[13], row[14], row[15]);
    }

    static double[] Numbers(string line) => Array.ConvertAll(
        line.Split(new[] {' '}, StringSplitOptions.RemoveEmptyEntries),
        s => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture));

    static string[] Lines(string name) => Resources.Load<TextAsset>(name).text.Trim().Split('\n');

    static double[] Slice(double[] row, int from, int to)
    {
        var part = new double[to - from];
        Array.Copy(row, from, part, 0, part.Length);
        return part;
    }

    static void CheckCloth()
    {
        ClothWorld cloth = null;
        int compared = 0;
        foreach (var line in Lines("cloth-world-v1"))
        {
            int cut = line.IndexOf(' ');
            var row = Numbers(line.Substring(cut));
            switch (line.Substring(0, cut))
            {
                case "pattern":
                    int ids = 15 + 3 * (int)row[11], pins = ids + 3 * (int)row[12], seams = pins + (int)row[13];
                    int[] Ids(int from, int to) => Array.ConvertAll(Slice(row, from, to), x => (int)x);
                    var pattern = ClothWorld.Pattern(Fabric.Denim, row[7], row[8], (int)row[9], (ClothOptions)(uint)row[10],
                        Slice(row, 15, ids), Ids(ids, pins), Ids(pins, seams), Ids(seams, row.Length));
                    for (int i = 0; i < row.Length; i++) Require(pattern[i] == row[i]);
                    try { new ClothWorld(Slice(row, 0, row.Length - 1)); Require(false); }
                    catch (InvalidOperationException) {}
                    cloth = new ClothWorld(pattern);
                    Require(cloth.Triangles.Length == pins - ids);
                    break;
                case "pose":
                    cloth.Stage(Slice(row, 11, row.Length), Slice(row, 1, 4),
                        row[4] == 0 ? null : Slice(row, 5, 9), row[9], row[10]);
                    cloth.Step(1.0 / 60);
                    break;
                case "summary":
                    var state = cloth.Read();
                    Require(Math.Abs(state.DryKg - row[0]) < 1e-12 && Math.Abs(state.RetainedKg - row[1]) < 1e-9);
                    Require(Math.Abs(state.MaxStrain - row[7]) < 1e-9 && Math.Abs(state.SeamGapM - row[9]) < 1e-9);
                    Require(Math.Abs(state.OverlapSeconds - row[18]) < 1e-9);
                    compared++;
                    break;
                case "positions":
                    for (int i = 0; i < row.Length; i++) Require(Math.Abs(cloth.Positions[i] - row[i]) < 1e-9);
                    var vertices = new Vector3[row.Length / 3];
                    cloth.CopyVertices(vertices);
                    Require(vertices[20] == new Vector3((float)row[60], (float)row[61], -(float)row[62]));
                    compared++;
                    break;
            }
        }
        Require(compared == 6);
        cloth.Dispose();
        try { cloth.Step(1.0 / 60); Require(false); }
        catch (ObjectDisposedException) {}
    }

    static void CheckSurface(string name, Func<double[], double[]> solve, int inputs, params int[] picked)
    {
        var row = Numbers(Lines(name)[0]);
        var output = solve(Slice(row, 0, inputs));
        for (int i = 0; i < picked.Length; i++)
            Require(Math.Abs(output[picked[i]] - row[inputs + i]) < 1e-12);
        try { solve(Slice(row, 0, inputs - 1)); Require(false); }
        catch (ArgumentException) {}
    }

    static void CheckSurfaces()
    {
        CheckSurface("waves-v1", Surfaces.Waves, 11, 5, 6, 7, 8, 9, 10);
        CheckSurface("ripple-v1", Surfaces.Ripple, 9, 0, 1, 2, 3);
        CheckSurface("runoff-v1", Surfaces.Runoff, 17, 0, 5, 8);
        CheckSurface("erosion-v1", Surfaces.Erosion, 20, 7, 8, 9, 10, 11);
        var stored = new System.Collections.Generic.HashSet<string>();
        foreach (var line in Lines("storage-world-v1").Concat(Lines("environment-v1")))
        {
            var sides = line.Split('=');
            int space = sides[0].IndexOf(' ');
            string name = sides[0].Substring(0, space);
            var input = Numbers(sides[0].Substring(space));
            var expected = Numbers(sides[1].Trim());
            Func<double[], double[]> solve = name == "basin" ? Surfaces.Basin : name == "melt" ? Surfaces.Melt :
                name == "patch" ? Surfaces.Patch : name == "forcing" ? Surfaces.Forcing :
                name == "landscape" ? Surfaces.Landscape : name == "breeze" ? Surfaces.Breeze :
                name == "wind_waves" ? Surfaces.WindWaves : name == "flame" ? Surfaces.Flame :
                name == "steam" ? Surfaces.Steam : name == "hearth" ? Surfaces.Hearth :
                name == "patter" ? Surfaces.Patter : name == "haze" ? Surfaces.Haze :
                name == "gloss" ? Surfaces.Gloss : name == "incandescence" ? Surfaces.Incandescence :
                name == "pour" ? Surfaces.Pour : name == "drench" ? Surfaces.Drench :
                name == "wrinkles" ? Surfaces.Wrinkles : name == "blaze" ? Surfaces.Blaze : name == "jet" ? Surfaces.Jet : name == "rinse" ? Surfaces.Rinse :
                (Func<double[], double[]>)Surfaces.Hillside;
            double[] output;
            try { output = solve(input); }
            catch (ArgumentException) { Require(expected.Length == 0); continue; }
            // A dry landscape leaves the rest of its sample budget at zero.
            Require(name == "landscape" ? output.Length >= expected.Length : output.Length == expected.Length);
            for (int i = 0; i < output.Length; i++)
            {
                double want = i < expected.Length ? expected[i] : 0;
                Require(Math.Abs(output[i] - want) < 1e-9 || double.IsNaN(output[i]) && double.IsNaN(want));
            }
            stored.Add(name);
        }
        Require(stored.Count == 20 && Surfaces.Material("loose@1", 4)[3] == 1400);
        try { Surfaces.Material("loose@2", 4); Require(false); }
        catch (ArgumentException) {}
        using (var level = SphereShot.Aim(8, 0, 0.25, 0.125, 2, 0.5, 1, 0, 14))
            Require(level.CenterM(0.04) == 1.5 && Math.Abs(level.Advance(90).FirstContactXM - 3.5) < 1e-9);
        using (var shot = new SphereShot(8, 0, 0.25, 0.125, 2, 0.5, 1, 1, 0, 14))
        {
            Require(shot.SandDepth(200) == 0.04 && shot.SandOffset(0.04, 3.5, 0) == 0);
            Require(Math.Abs(shot.Advance(90).FirstContactXM - 3.5) < 1e-9);
            Require(shot.SandOffset(0.04, 3.5, 0) < -0.03);
        }
    }

    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static WeakReference CheckFrame(double[] row, out double[] samples, out double[] expected)
    {
        var field = Open(row);
        Require(Math.Abs(field.A-row[16]) < 1e-12 && Math.Abs(field.B-row[17]) < 1e-12);
        var tile = field.Sample(row[12], row[13], row[14], row[15]);
        Require(Math.Abs(tile[0]-row[18]) < 1e-12 && Math.Abs(tile[1]-row[19]) < 1e-12);
        double original = tile[0];
        tile[0] = double.NaN;
        tile = field.Sample(-2, 1);
        try { field.Sample(double.NaN, 0); Require(false); }
        catch (ArgumentException) {}
        tile = field.Sample(row[14], row[15], row[12], row[13]);
        Require(tile[1] == original && Math.Abs(tile[0]-row[19]) < 1e-12);
        samples = new[] {tile[1], tile[0]};
        expected = Next(row, field);
        return new WeakReference(field);
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Run()
    {
        try
        {
            CheckCloth();
            CheckSurfaces();
            var networks = Resources.Load<TextAsset>("mixed").text.Trim().Split('\n');
            Require(networks.Length == 80);
            foreach (var network in networks)
            {
                var values = Array.ConvertAll(network.Split(' '),
                    s => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture));
                int length = (int)values[0];
                Require(values.Length == 1 + 2 * length);
                var bodies = new double[length];
                Array.Copy(values, 1, bodies, 0, length);
                try { SphereContacts.Step(bodies, 60, 0); Require(false); }
                catch (InvalidOperationException) {}
                for (int j = 0; j < length; j++) Require(bodies[j] == values[j + 1]);
                SphereContacts.Step(bodies, 60, 65536);
                for (int j = 0; j < length; j++)
                    Require(Math.Abs(bodies[j] - values[length + j + 1]) < 1e-10);
            }
            var row = Array.ConvertAll(Resources.Load<TextAsset>("field-v1").text.Trim().Split(' '),
                s => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture));
            var saved = new byte[12 * sizeof(double)];
            Buffer.BlockCopy(row, 0, saved, 0, saved.Length);
            var old = CheckFrame(row, out var samples, out var nextSamples);
            GC.Collect();
            Require(!old.IsAlive);
            var header = new double[12];
            Buffer.BlockCopy(saved, 0, header, 0, saved.Length);
            var restored = Open(header);
            var current = restored.Sample(row[12], row[13], row[14], row[15]);
            Require(current[0] == samples[0] && current[1] == samples[1]);
            var actual = Next(row, restored);
            Require(actual[0] == nextSamples[0] && actual[1] == nextSamples[1]);
            var cycle = ProviderSchedule.Diagnose(new[] {"view", "wind", "cloth"},
                new byte[] {2,0,1,0, 1,0,0,1, 1,0,1,0});
            Require(cycle.Kind == 2 && string.Join("/", cycle.Path) == "wind/cloth/wind");
            var phase = ProviderSchedule.Diagnose(new[] {"load", "hit"}, new byte[] {0,0,1, 1,0,0});
            Require(phase.Kind == 1 && string.Join("/", phase.Path) == "load/hit");
            Require(ProviderSchedule.Diagnose(new[] {"load"}, new byte[] {0,0}).Kind == 0);
            try { ProviderSchedule.Diagnose(new[] {"load"}, new byte[] {0,2}); Require(false); }
            catch (ArgumentException) {}
            try { ProviderSchedule.Diagnose(new[] {"x","x"}, new byte[6]); Require(false); }
            catch (ArgumentException) {}
            var p = new Vector3(1, 2, 3);
            Require(Basis.Position(p) == new Vector3(1, 2, -3));
            Require(Basis.Position(Basis.Position(p)) == p);
            Require(Basis.Angular(Vector3.up) == Vector3.down);
            Require(Basis.Angular(Basis.Angular(p)) == p);
            var q = Quaternion.AngleAxis(90, Vector3.up);
            Require(Basis.Rotation(q) * Vector3.right == Vector3.forward);
            Require(Basis.Rotation(Basis.Rotation(q)) == q);
            var json = Resources.Load<TextAsset>("world").text;
            for (int i = 0; i < 100; ++i)
            {
                var world = new ThermalWorld(json);
                using (world)
                {
                    Require(world.Count == 2);
                    var values = new double[world.Count];
                    Require(world.ReadKelvin(values) == 0 && values[0] == 350);
                    try { world.ReadKelvin(new double[1]); Require(false); }
                    catch (ArgumentException) {}
                    for (int j = 0; j < 300; ++j) world.Step();
                    Require(world.ReadKelvin(values) == 300);
                    Require(Math.Abs(values[0]-318.394)<0.001 && Math.Abs(values[1]-281.606)<0.001);
                }
                world.Dispose();
                try { world.Step(); Require(false); }
                catch (ObjectDisposedException) {}
            }
            foreach (int side in new[] { -1, 1 })
            {
                var bag = new SuspendedBag(35, 900, 46);
                using (bag)
                {
                    bag.Strike(36, 1.2, side * 0.04);
                    try { bag.Advance(241); Require(false); }
                    catch (InvalidOperationException) {}
                    var hit = bag.Advance(1);
                    double expected = 3.6 * (1 - 46.0 / 240) / 240;
                    Require(hit.AngleRad > 0 && hit.TwistRad * side > 0);
                    Require(Math.Abs(hit.DentM - expected) < 1e-12);
                    Require(hit.HeightM == 1.2 && hit.OffsetM == side * 0.04);
                    Require(Math.Abs(bag.Displacement(-0.18, -1.2, hit.OffsetM) - expected) < 1e-12);
                    for (int j = 0; j < 20; ++j) bag.Advance(240);
                    var settled = bag.Advance(0);
                    Require(Math.Abs(settled.AngleRad) < 0.01 && Math.Abs(settled.DentM) < 0.0001);
                }
                bag.Dispose();
                try { bag.Advance(0); Require(false); }
                catch (ObjectDisposedException) {}
            }
            Debug.Log("PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags schedule field-v1 reload 80 contacts cloth water soil sand");
            Application.Quit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            Application.Quit(1);
        }
    }
}
