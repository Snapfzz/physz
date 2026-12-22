using System;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    // Thrown sphere and the crater it leaves. PhysZ axes, SI units. Dispose on
    // the creating thread.
    public sealed class SphereShot : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct State
        {
            public double XM, ClearanceM, RotationZRad, VelocityX, VelocityY, SpinRadPerS;
            public double FirstContactXM, Impacts, RangeM, LaunchMps, Resting;
        }

        const string Library = "physz_native";
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_create([In] double[] input, out ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_aim([In] double[] input, out ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_center(ulong handle, double depth, out double height);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_advance(ulong handle, uint ticks, out State state);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_depth(ulong handle, double stopping, out double depth);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_offset(ulong handle, double depth, double x, double z, out double offset);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_shot_destroy(ulong handle);

        ulong handle;
        ulong Live => handle != 0 ? handle : throw new ObjectDisposedException(nameof(SphereShot));

        static void Check(int code)
        {
            if (code != 0) throw new InvalidOperationException("PhysZ ABI status " + code);
        }

        public SphereShot(double gravity, double restitution, double friction, double rolling, double massKg,
            double radiusM, double clearanceM, double directionX, double directionY, double impulseNs)
        {
            Check(physz_negotiate(1, 1, out uint version));
            if (version != 1) throw new NotSupportedException("Expected PhysZ ABI v1");
            Check(physz_v1_shot_create(new[] {gravity, restitution, friction, rolling, massKg, radiusM,
                clearanceM, directionX, directionY, impulseNs}, out handle));
        }

        SphereShot() {}

        /// The same launch at an elevation angle, 0 to 90 degrees.
        public static SphereShot Aim(double gravity, double restitution, double friction, double rolling,
            double massKg, double radiusM, double clearanceM, double degrees, double impulseNs)
        {
            Check(physz_negotiate(1, 1, out uint version));
            if (version != 1) throw new NotSupportedException("Expected PhysZ ABI v1");
            var shot = new SphereShot();
            Check(physz_v1_shot_aim(new[] {gravity, restitution, friction, rolling, massKg, radiusM,
                clearanceM, degrees, impulseNs}, out shot.handle));
            return shot;
        }

        /// 0..120 ticks of 1/120 s.
        public State Advance(uint ticks)
        {
            Check(physz_v1_shot_advance(Live, ticks, out State state));
            return state;
        }

        public double SandDepth(double stoppingMps2)
        {
            Check(physz_v1_shot_depth(Live, stoppingMps2, out double depth));
            return depth;
        }

        /// Sphere centre above the undisturbed plane, lowered by its own imprint.
        public double CenterM(double depthM)
        {
            Check(physz_v1_shot_center(Live, depthM, out double height));
            return height;
        }

        /// Signed height change of the sand at PhysZ x,z.
        public double SandOffset(double depthM, double x, double z)
        {
            Check(physz_v1_shot_offset(Live, depthM, x, z, out double offset));
            return offset;
        }

        public void Dispose()
        {
            if (handle == 0) return;
            Check(physz_v1_shot_destroy(handle));
            handle = 0;
        }
    }
}
