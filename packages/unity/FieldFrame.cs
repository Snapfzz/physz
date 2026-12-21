using System;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    /// Immutable field-v1 coefficients. Coordinates are PhysZ x,z in metres.
    public sealed class FieldFrame
    {
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_field([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_field_sample([In] double[] input, uint length, [Out] double[] output, uint capacity);

        readonly double[] parameters;
        public double A => parameters[4];
        public double B => parameters[5];

        public FieldFrame(uint seed, uint stream, uint tick, uint substep, double dt, double tau,
            double kx, double kz, double mean, double deviation, double priorA, double priorB)
        {
            if (physz_negotiate(1, 1, out uint version) != 0 || version != 1)
                throw new NotSupportedException("Expected PhysZ ABI v1");
            var input = new double[] {seed, stream, tick, substep, dt, tau, kx, kz, mean, deviation, priorA, priorB};
            var pair = new double[2];
            if (physz_v1_field(input, 12, pair, 2) != 0)
                throw new ArgumentException("Invalid field step");
            parameters = new[] {kx, kz, mean, deviation, pair[0], pair[1]};
        }

        public double[] Sample(params double[] xz)
        {
            if (xz == null || xz.Length == 0 || xz.Length % 2 != 0)
                throw new ArgumentException("Expected coordinate pairs");
            var data = new double[checked(6 + xz.Length)];
            parameters.CopyTo(data, 0);
            xz.CopyTo(data, 6);
            var output = new double[xz.Length / 2];
            if (physz_v1_field_sample(data, (uint)data.Length, output, (uint)output.Length) != 0)
                throw new ArgumentException("Invalid field sample");
            return output;
        }
    }
}
