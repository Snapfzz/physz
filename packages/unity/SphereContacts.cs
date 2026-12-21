using System;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    public static class SphereContacts
    {
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_contact_step([In, Out] double[] rows, uint length, uint hz, uint maxPairs);

        /// Advance packed rows in place. Each row holds ID, owner, xyz (m), radius (m),
        /// mass (kg) and velocity xyz (m/s). Rejected steps preserve the input.
        public static void Step(double[] rows, uint hz, uint maxPairs)
        {
            if (rows == null) throw new ArgumentNullException(nameof(rows));
            if (rows.Length == 0 || rows.Length % 10 != 0)
                throw new ArgumentException("Expected complete sphere rows", nameof(rows));
            int status = physz_v1_contact_step(rows, (uint)rows.Length, hz, maxPairs);
            if (status != 0) throw new InvalidOperationException($"Contact step failed ({status})");
        }
    }
}
