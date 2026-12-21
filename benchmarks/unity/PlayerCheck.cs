using System;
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
            Debug.Log("PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags schedule field-v1 reload 80 contacts");
            Application.Quit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            Application.Quit(1);
        }
    }
}
