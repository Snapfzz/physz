using System;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    // All coordinates and angles use PhysZ axes. Dispose on the creating thread.
    public sealed class SuspendedBag : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct State
        {
            public double AngleRad, TwistRad, DentM, PeakM, XM, YM, HeightM, OffsetM;
        }

        const string Library = "physz_native";
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_bag_create(double mass, double spring, double damping, out ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_bag_strike(ulong handle, double impulse, double height, double offset);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_bag_advance(ulong handle, uint ticks, out State state);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_bag_displacement(ulong handle, double x, double y, double z, out double dx);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_bag_destroy(ulong handle);

        ulong handle;
        ulong Live => handle != 0 ? handle : throw new ObjectDisposedException(nameof(SuspendedBag));

        static void Check(int code)
        {
            if (code != 0) throw new InvalidOperationException("PhysZ ABI status " + code);
        }

        public SuspendedBag(double massKg, double spring, double damping)
        {
            Check(physz_negotiate(1, 1, out uint version));
            if (version != 1) throw new NotSupportedException("Expected PhysZ ABI v1");
            Check(physz_v1_bag_create(massKg, spring, damping, out handle));
        }

        public void Strike(double impulseNs, double heightM, double offsetM) =>
            Check(physz_v1_bag_strike(Live, impulseNs, heightM, offsetM));

        public State Advance(uint ticks)
        {
            Check(physz_v1_bag_advance(Live, ticks, out State state));
            return state;
        }

        public double Displacement(double x, double y, double z)
        {
            Check(physz_v1_bag_displacement(Live, x, y, z, out double dx));
            return dx;
        }

        public void Dispose()
        {
            if (handle == 0) return;
            Check(physz_v1_bag_destroy(handle));
            handle = 0;
        }
    }
}
