#include "physz.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <pthread.h>

static void *foreign_thread(void *handle) {
    assert(physz_v1_step(*(PhysZHandle *)handle) == PHYSZ_INVALID_HANDLE);
    return NULL;
}

int main(void) {
    uint32_t abi = 0;
    assert(physz_negotiate(2, 3, &abi) == PHYSZ_VERSION && abi == 0);
    assert(physz_negotiate(1, 1, NULL) == PHYSZ_POINTER);
    assert(physz_negotiate(1, 2, &abi) == PHYSZ_OK && abi == PHYSZ_ABI_V1);
    FILE *file = fopen("benchmarks/fixtures/world.json", "rb");
    assert(file);
    uint8_t data[4096];
    uint32_t length = (uint32_t)fread(data, 1, sizeof data, file);
    assert(feof(file) && length > 0);
    fclose(file);
    PhysZHandle id = 0, old = 0;
    assert(physz_v1_create(NULL, length, &id) == PHYSZ_POINTER);
    assert(physz_v1_create(data, 1, &id) == PHYSZ_PRESET && !id);
    assert(physz_v1_create(data, length, NULL) == PHYSZ_POINTER);
    for (int i = 0; i < 1000; ++i) {
        assert(physz_v1_create(data, length, &id) == PHYSZ_OK && id && id != old);
        assert(physz_v1_step(old) == PHYSZ_INVALID_HANDLE);
        if (!i) {
            pthread_t other;
            assert(!pthread_create(&other, NULL, foreign_thread, &id));
            assert(!pthread_join(other, NULL));
        }
        double out[3] = {-1, -2, -3};
        uint32_t required = 0;
        uint64_t tick = 99;
        assert(physz_v1_read(id, NULL, 0, &required, &tick) == PHYSZ_SHORT_BUFFER);
        assert(required == 2);
        assert(physz_v1_read(id, out, 1, &required, &tick) == PHYSZ_SHORT_BUFFER);
        assert(out[0] == -1 && out[1] == -2 && tick == 99);
        assert(physz_v1_read(id, NULL, 2, &required, &tick) == PHYSZ_POINTER);
        assert(physz_v1_read(id, out, 2, NULL, &tick) == PHYSZ_POINTER);
        assert(physz_v1_read(id, out, 2, &required, NULL) == PHYSZ_POINTER);
        assert(physz_v1_read(id, out, 2, &required, &tick) == PHYSZ_OK);
        assert(tick == 0 && out[0] == 350 && out[1] == 250);
        for (int n = 0; n < 300; n++) assert(physz_v1_step(id) == PHYSZ_OK);
        assert(physz_v1_read(id, out, 2, &required, &tick) == PHYSZ_OK);
        assert(tick == 300 && out[2] == -3);
        assert(fabs(out[0]-318.394)<0.001 && fabs(out[1]-281.606)<0.001);
        assert(physz_v1_destroy(id) == PHYSZ_OK);
        assert(physz_v1_destroy(id) == PHYSZ_INVALID_HANDLE);
        assert(physz_v1_read(id, out, 2, &required, &tick) == PHYSZ_INVALID_HANDLE);
        old = id;
    }
    puts("ABI v1: 1000 lifecycle checks passed");
}
