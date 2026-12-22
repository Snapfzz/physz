using System;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    /// Water and soil grids. Packed SI rows in PhysZ axes, as listed in physz.h.
    /// A grid along +z runs along -z in Unity.
    public static class Surfaces
    {
        const string Library = "physz_native";
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_waves([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_ripple([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_runoff([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_erosion([In] double[] input, uint length, [Out] double[] output, uint capacity);

        delegate int Kernel(double[] input, uint length, double[] output, uint capacity);
        static double[] Solve(Kernel kernel, double[] input, int size)
        {
            if (size <= 0) throw new ArgumentException("Short PhysZ surface input");
            var output = new double[size];
            if (kernel(input, (uint)input.Length, output, (uint)size) != 0)
                throw new ArgumentException("Invalid PhysZ surface input");
            return output;
        }

        /// Next modes, then height and x,z slope per sample.
        public static double[] Waves(params double[] input) =>
            Solve(physz_v1_waves, input, input.Length < 6 ? 0 : checked(input.Length - 6 + 3 * (int)input[5] * (int)input[5]));
        /// Height and radial slope per radius of one raindrop ring.
        public static double[] Ripple(params double[] input) =>
            Solve(physz_v1_ripple, input, input.Length < 6 ? 0 : checked(2 * (int)input[5]));
        /// Lake receipt, recharge, evaporation, saturation, then bed, film, pore per cell.
        public static double[] Runoff(params double[] input) => Solve(physz_v1_runoff, input, input.Length - 7);
        /// Runoff output, exported, detached, deposited kg, then bed and suspended kg per cell.
        public static double[] Erosion(params double[] input) => Solve(physz_v1_erosion, input, input.Length - 8);
    }
}
