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
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_basin([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_melt([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_patch([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_hillside([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_landscape([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_forcing([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_breeze([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_wind_waves([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_flame([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_steam([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_hearth([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_blaze([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_jet([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_rinse([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_patter([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_haze([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_gloss([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_incandescence([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_pour([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_drench([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_wrinkles([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_wetness([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_splash([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_plunge([In] double[] input, uint length, [Out] double[] output, uint capacity);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_material([In] byte[] profile, uint length, [Out] double[] output, uint capacity);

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
        /// Final volume, change, water surface elevation, residual.
        public static double[] Basin(params double[] input) => Solve(physz_v1_basin, input, 4);
        /// Water, snow and ice kg, then unused heat.
        public static double[] Melt(params double[] input) => Solve(physz_v1_melt, input, 4);
        /// Film, pore, saturation, then recharge, evaporated and infiltrated totals.
        public static double[] Patch(params double[] input) => Solve(physz_v1_patch, input, 6);
        /// Lake and slope totals, then the cells in their input layout.
        public static double[] Hillside(params double[] input) => Solve(physz_v1_hillside, input, input.Length - 12);
        /// Wind speed, wind x and z, rain mm, rain kg/m², gust time left and drop fall speed for one tick.
        public static double[] Forcing(params double[] input) => Solve(physz_v1_forcing, input, 7);
        /// Hillside output, outlet m³/s, lake rise, rain on the lake (4), then arrivals.
        /// Sized for the full sample budget. The arrivals count says how many are used.
        public static double[] Landscape(params double[] input) =>
            Solve(physz_v1_landscape, input, input.Length < 11 ? 0 : checked(input.Length - 15 - 2 * (int)input[10] + 8 * (int)input[3]));
        /// Waves with wind along x and along z after the depth.
        public static double[] WindWaves(params double[] input) =>
            Solve(physz_v1_wind_waves, input, input.Length < 7 ? 0 : checked(input.Length - 7 + 3 * (int)input[6] * (int)input[6]));
        /// Still modes for WindWaves on a 6 m tile: seed, pair count, heading x and z.
        public static double[] Breeze(params double[] input) =>
            Solve(physz_v1_breeze, input, input.Length == 4 && input[1] <= 32 ? 10 * (int)input[1] : 0);
        /// Released and radiated W, flame tops, puffs per second, then seven values per height.
        public static double[] Flame(params double[] input) =>
            Solve(physz_v1_flame, input, input.Length < 9 ? 0 : 5 + 7 * (input.Length - 9));
        /// Steam kg/s, then seven values per height.
        public static double[] Steam(params double[] input) =>
            Solve(physz_v1_steam, input, input.Length < 8 ? 0 : 1 + 7 * (input.Length - 8));
        /// Rain on a wood fire: released W, pot W, ember W, wetness, glow, steam and visible steam kg.
        public static double[] Hearth(params double[] input) => Solve(physz_v1_hearth, input, 7);
        /// Fire between pieces of fuel: ten values per cell, then the flux at each point.
        public static double[] Blaze(params double[] input) =>
            Solve(physz_v1_blaze, input, input.Length < 25 || !(input[11] >= 1 && input[11] <= 64) || input.Length < 12 + 13 * (int)input[11] ? 0
                : 10 * (int)input[11] + (input.Length - 12 - 13 * (int)input[11]) / 3);
        /// Fire hose: 19 values, then X, Y and Z per point of the stream.
        public static double[] Jet(params double[] input) =>
            Solve(physz_v1_jet, input, input.Length < 20 || !(input[13] >= 2 && input[13] <= 256) ? 0 : 19 + 3 * (int)input[13]);
        /// Water on a wall, roof or ground: film and share taken up per cell, kg per column, kg elsewhere.
        public static double[] Rinse(params double[] input) =>
            Solve(physz_v1_rinse, input, input.Length < 12 || !(input[0] >= 1 && input[0] <= 256 && input[1] >= 1 && input[1] <= 256) ? 0
                : (2 * (int)input[1] + 1) * (int)input[0] + 1);
        /// Raindrop on a thin film: five header values, then ring radius, bead distance and height per time.
        public static double[] Patter(params double[] input) =>
            Solve(physz_v1_patter, input, input.Length != 7 ? 0 : checked(5 + 3 * (int)input[6]));
        /// Extinction per metre in rain, then the share of the view lost at each distance.
        public static double[] Haze(params double[] input) => Solve(physz_v1_haze, input, input.Length);
        /// How wet a surface looks and the share under standing water, per row of four.
        public static double[] Gloss(params double[] input) => Solve(physz_v1_gloss, input, input.Length / 2);
        /// Red, green and blue thermal radiance per temperature after the first.
        public static double[] Incandescence(params double[] input) =>
            Solve(physz_v1_incandescence, input, 3 * (input.Length - 1));
        /// Water depth in a round vessel and its density.
        public static double[] Pour(params double[] input) => Solve(physz_v1_pour, input, 2);
        /// <summary>Rain that a cloth catches in this tick, from its shape and the slant of the drops.</summary>
        public static double[] Drench(params double[] input) => Solve(physz_v1_drench, input, 2);
        /// <summary>Slope of the wrinkles below the mesh of a cloth, two values per vertex.</summary>
        public static double[] Wrinkles(params double[] input) =>
            Solve(physz_v1_wrinkles, input, input.Length == 0 ? 0 : checked(2 * (int)input[0]));
        /// Mean film depth and saturation, then depth, saturation and water surface per cell.
        public static double[] Wetness(params double[] input) => Solve(physz_v1_wetness, input, input.Length - 1);
        /// Raindrop entry: nine header values, then spray r, y and elevations per time.
        public static double[] Splash(params double[] input) =>
            Solve(physz_v1_splash, input, input.Length != 6 ? 0 : checked(9 + (int)input[4] * ((int)input[5] + 2)));
        /// Stone entry: thirteen header values, then centre y, speed, spray r, y and elevations per time.
        public static double[] Plunge(params double[] input) =>
            Solve(physz_v1_plunge, input, input.Length != 9 ? 0 : checked(13 + (int)input[7] * ((int)input[8] + 4)));
        /// Illustrative profile by exact revision: loose@1 and packed@1 (4 values),
        /// leather@1 (2), shot-put@1 (3), campfire@1 (4).
        public static double[] Material(string profile, int size)
        {
            var name = System.Text.Encoding.ASCII.GetBytes(profile);
            var output = new double[size];
            if (physz_v1_material(name, (uint)name.Length, output, (uint)size) != 0)
                throw new ArgumentException("Unknown PhysZ profile or short size: " + profile);
            return output;
        }
    }
}
