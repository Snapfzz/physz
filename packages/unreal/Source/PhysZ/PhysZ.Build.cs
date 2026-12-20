using System.IO;
using UnrealBuildTool;

public class PhysZ : ModuleRules
{
    public PhysZ(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.Add("Core");
        string native = Path.Combine(PluginDirectory, "ThirdParty");
        PublicIncludePaths.Add(native);
        PublicAdditionalLibraries.Add(Path.Combine(native, "libphysz_native.a"));
        PublicFrameworks.AddRange(new[] { "Security", "CoreFoundation" });
    }
}
