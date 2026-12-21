using System;
using Snapfzz.PhysZ;
using UnityEngine;

public static class PlayerCheck
{
    static void Require(bool ok)
    {
        if (!ok) throw new Exception("PhysZ player assertion failed");
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Run()
    {
        try
        {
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
            Debug.Log("PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags schedule");
            Application.Quit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            Application.Quit(1);
        }
    }
}
