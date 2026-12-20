using System;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;

namespace Snapfzz.PhysZ
{
    // Create, step, read and dispose on the same thread. A finalizer cannot do this.
    public sealed class ThermalWorld : IDisposable
    {
        const string Library = "physz_native";
        const int ShortBuffer = 4;
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_create([In] byte[] json, uint length, out ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_step(ulong handle);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_read(ulong handle, [Out] double[] values, uint capacity,
            out uint required, out ulong tick);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_destroy(ulong handle);

        ulong handle;
        public int Count { get; private set; }
        ulong Live => handle != 0 ? handle : throw new ObjectDisposedException(nameof(ThermalWorld));

        static void Check(int code)
        {
            if (code != 0) throw new InvalidOperationException("PhysZ ABI status " + code);
        }

        public ThermalWorld(string json)
        {
            Check(physz_negotiate(1, 1, out uint version));
            if (version != 1) throw new NotSupportedException("Expected PhysZ ABI v1");
            var bytes = new UTF8Encoding(false, true).GetBytes(json);
            Check(physz_v1_create(bytes, checked((uint)bytes.Length), out handle));
            try
            {
                int status = physz_v1_read(handle, null, 0, out uint length, out _);
                if (status != ShortBuffer) Check(status);
                Count = checked((int)length);
            }
            catch { Dispose(); throw; }
        }

        public void Step() => Check(physz_v1_step(Live));

        public ulong ReadKelvin(double[] destination)
        {
            if (destination == null) throw new ArgumentNullException(nameof(destination));
            if (destination.Length < Count) throw new ArgumentException("Short temperature buffer");
            Check(physz_v1_read(Live, destination, (uint)destination.Length, out _, out ulong tick));
            return tick;
        }

        public void Dispose()
        {
            if (handle == 0) return;
            Check(physz_v1_destroy(handle));
            handle = 0;
        }
    }

    // Reflection in the XY plane is its own inverse. Axial vectors also flip sign.
    public static class Basis
    {
        public static Vector3 Position(Vector3 v) => new Vector3(v.x, v.y, -v.z);
        public static Vector3 Angular(Vector3 w) => new Vector3(-w.x, -w.y, w.z);
        public static Quaternion Rotation(Quaternion q) => new Quaternion(-q.x, -q.y, q.z, q.w);
    }
}
