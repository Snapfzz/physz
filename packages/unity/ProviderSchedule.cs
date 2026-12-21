using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Snapfzz.PhysZ
{
    public static class ProviderSchedule
    {
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_negotiate(uint min, uint max, out uint version);
        [DllImport("physz_native", CallingConvention = CallingConvention.Cdecl)]
        static extern int physz_v1_schedule_diagnose(uint count, [In] byte[] graph,
            uint length, [Out] uint[] result, uint capacity);

        public static (uint Kind, string[] Path) Diagnose(string[] ids, byte[] graph)
        {
            if (ids == null || ids.Length < 1 || ids.Length > 256 || graph == null ||
                graph.Length != ids.Length * (ids.Length + 1))
                throw new ArgumentException("Invalid provider graph");
            var seen = new HashSet<string>();
            foreach (var id in ids)
                if (string.IsNullOrWhiteSpace(id) || !seen.Add(id))
                    throw new ArgumentException("Invalid provider ID");
            if (physz_negotiate(1, 1, out uint version) != 0 || version != 1)
                throw new NotSupportedException("Expected PhysZ ABI v1");
            var result = new uint[ids.Length + 3];
            int status = physz_v1_schedule_diagnose((uint)ids.Length, graph,
                (uint)graph.Length, result, (uint)result.Length);
            if (status != 0) throw new ArgumentException("PhysZ ABI status " + status);
            var path = new string[result[1]];
            for (int i = 0; i < path.Length; i++) path[i] = ids[result[i + 2]];
            return (result[0], path);
        }
    }
}
