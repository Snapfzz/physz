using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Snapfzz.PhysZ
{
    public enum Fabric : uint { Cotton, Silk, Denim, Leather }

    [Flags]
    public enum ClothOptions : uint
    {
        None = 0, ProjectSurface = 1, MeasureSelf = 2, SweepPinned = 4, SweepRounded = 8
    }

    // Input and State use PhysZ axes and SI units. Vertices and Triangles are
    // ready for a Mesh. Dispose on the creating thread.
    public sealed class ClothWorld : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct State
        {
            public double DryKg, RetainedKg, AbsorbedKg, EvaporatedKg, RunoffKg, WaterC, UnusedJ;
            public double MaxStrain, PinErrorM, SeamGapM, SelfDepthM, SelfSurfaceDepthM;
            public double SphereDepthM, SurfaceDepthM;
            public double SelfSurfaceSeconds, SurfaceSeconds, SphereSeconds, SelfSeconds, OverlapSeconds;
        }

        const string Library = "physz_native";
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_fabric(uint index, [Out] double[] row);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_create([In] double[] pattern, uint length, out ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_stage(ulong handle, [In] double[] pose, uint length);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_limbs(ulong handle, [In] double[] rows, uint count);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_step(ulong handle, double seconds);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_read(ulong handle, [Out] double[] positions, uint capacity, out State state);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_triangles(ulong handle, [Out] int[] faces, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_cloth_destroy(ulong handle);

        ulong handle;
        ulong Live => handle != 0 ? handle : throw new ObjectDisposedException(nameof(ClothWorld));

        /// Committed xyz per vertex in PhysZ axes.
        public double[] Positions { get; }
        /// Clockwise fronts, as Unity expects.
        public int[] Triangles { get; }

        static void Check(int code)
        {
            if (code != 0) throw new InvalidOperationException("PhysZ ABI status " + code);
        }

        /// Fabric 7, gravity, thickness, substeps, options, four counts, then
        /// positions, triangles, pins and seams. See physz.h.
        public ClothWorld(double[] pattern)
        {
            Check(physz_negotiate(1, 1, out uint version));
            if (version != 1) throw new NotSupportedException("Expected PhysZ ABI v1");
            Check(physz_v1_cloth_create(pattern, (uint)pattern.Length, out handle));
            Positions = new double[3 * (int)pattern[11]];
            Triangles = new int[3 * (int)pattern[12]];
            Check(physz_v1_cloth_triangles(handle, Triangles, (uint)Triangles.Length));
            for (int i = 0; i < Triangles.Length; i += 3)
                (Triangles[i + 1], Triangles[i + 2]) = (Triangles[i + 2], Triangles[i + 1]);
            Read();
        }

        public static double[] Pattern(Fabric fabric, double gravityMps2, double thicknessM, int substeps,
            ClothOptions options, double[] positions, int[] triangles, int[] pins, int[] seams)
        {
            var row = new double[15 + positions.Length + triangles.Length + pins.Length + seams.Length];
            Check(physz_v1_cloth_fabric((uint)fabric, row));
            new[] {gravityMps2, thicknessM, substeps, (uint)options, positions.Length / 3,
                triangles.Length / 3, pins.Length, seams.Length / 2}.CopyTo(row, 7);
            positions.CopyTo(row, 15);
            int at = 15 + positions.Length;
            foreach (var ids in new[] {triangles, pins, seams})
                foreach (int id in ids) row[at++] = id;
            return row;
        }

        /// Pins hold xyz per pin. Wind is xyz, sphere is xyz and radius, null for none.
        public void Stage(double[] pins, double[] wind = null, double[] sphere = null, double rainKg = 0, double heatJ = 0)
        {
            if (wind != null && wind.Length != 3 || sphere != null && sphere.Length != 4)
                throw new ArgumentException("Expected three wind and four sphere values");
            var row = new double[11 + pins.Length];
            row[0] = wind == null ? 0 : 1;
            wind?.CopyTo(row, 1);
            row[4] = sphere == null ? 0 : 1;
            sphere?.CopyTo(row, 5);
            row[9] = rainKg;
            row[10] = heatJ;
            pins.CopyTo(row, 11);
            Stage(row);
        }

        /// One packed pose. See physz.h.
        public void Stage(params double[] pose) =>
            Check(physz_v1_cloth_stage(Live, pose, (uint)pose.Length));

        /// Up to 64 tapered capsules: end xyz, radius, other end xyz, radius.
        /// They stay until replaced. No values remove the body.
        public void Limbs(params double[] rows)
        {
            if (rows.Length % 8 != 0) throw new ArgumentException("Expected eight values per limb");
            Check(physz_v1_cloth_limbs(Live, rows, (uint)rows.Length / 8));
        }

        public State Step(double seconds)
        {
            Check(physz_v1_cloth_step(Live, seconds));
            return Read();
        }

        public State Read()
        {
            Check(physz_v1_cloth_read(Live, Positions, (uint)Positions.Length, out State state));
            return state;
        }

        /// Fill a vertex buffer in Unity axes.
        public void CopyVertices(Vector3[] vertices)
        {
            for (int i = 0; i < Positions.Length / 3; i++)
                vertices[i] = Basis.Position(new Vector3((float)Positions[3 * i],
                    (float)Positions[3 * i + 1], (float)Positions[3 * i + 2]));
        }

        public void Dispose()
        {
            if (handle == 0) return;
            Check(physz_v1_cloth_destroy(handle));
            handle = 0;
        }
    }
}
