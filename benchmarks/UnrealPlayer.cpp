#include "Modules/ModuleManager.h"
#include "CoreMinimal.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "PhysZPlayerCheck.h"

class FPhysZPlayerTestModule final : public IModuleInterface
{
public:
    void StartupModule() override
    {
#if !UE_BUILD_SHIPPING && !WITH_EDITOR
        if (!FParse::Param(FCommandLine::Get(), TEXT("PhysZCheck"))) return;
        const int Failure = PhysZPlayerCheck();
        if (Failure)
        {
            UE_LOG(LogTemp, Fatal, TEXT("PhysZ player failed at fixture line %d"), Failure);
            return;
        }
        UE_LOG(LogTemp, Display, TEXT("PhysZ player passed field-v1 reload, provider diagnostics, 100 worlds x 300 ticks and 2 bag strikes"));
#endif
    }
};

IMPLEMENT_MODULE(FPhysZPlayerTestModule, PhysZ)
