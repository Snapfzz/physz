#include "PhysZPlayerCheck.h"
#include <cstdio>

int main()
{
    const int failure = PhysZPlayerCheck();
    if (failure) std::fprintf(stderr, "PhysZ fixture failed at line %d\n", failure);
    else std::puts("C++ adapter passed (no Unreal host)");
    return failure ? 1 : 0;
}
