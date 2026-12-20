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
            Debug.Log("PHYSZ_PLAYER_PASS 100 worlds 30000 steps");
            Application.Quit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            Application.Quit(1);
        }
    }
}
