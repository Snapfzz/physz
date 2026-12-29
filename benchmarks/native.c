#include <stdlib.h>
#include "physz.h"
#include <assert.h>
#include <math.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
#include <pthread.h>

struct ContactRow { double x, hot, cold; unsigned touching; };
struct ContactFrame { uint64_t tick; double temperature[2]; uint32_t touching, events; };
static const uint8_t contact_graph[] = {1, 0, 1, 0, 0, 0, 0, 0, 4, 1, 0, 0};
typedef uint32_t (*ContactProvider)(const struct ContactRow *row);

static uint32_t sphere_contact(const struct ContactRow *row) {
    double spheres[] = {0, 0, 0, 0.5, row->x, 0, 0, 0.5};
    uint32_t pair[2], written;
    assert(physz_v1_sphere_pairs(spheres, 8, 1, pair, 2, &written) == PHYSZ_OK);
    return written / 2;
}

static uint32_t recorded_contact(const struct ContactRow *row) { return row->touching; }

/* Stage every provider on a copy. Publish it only after Rust commits. */
static PhysZStatus contact_tick(PhysZHandle pipeline, const struct ContactRow *rows,
    ContactProvider contact, double conductance, int fail_last, struct ContactFrame *frame) {
    enum { HEAT, CONTACT, LAST };
    uint32_t order[3], due[1], count;
    assert(physz_v1_schedule(3, contact_graph, sizeof contact_graph, order, 3) == PHYSZ_OK);
    assert(order[0] == CONTACT && order[1] == HEAT && order[2] == LAST);
    assert(physz_v1_pipeline_begin(pipeline, due, 1, &count) == PHYSZ_OK && count == 1);
    struct ContactFrame next = *frame;
    next.tick++;
    PhysZStatus status = PHYSZ_OK;
    for (int i = 0; i < 3; i++) {
        if (order[i] == CONTACT) {
            next.touching = contact(rows + due[0]);
            if (!frame->tick || next.touching != frame->touching) {
                assert(physz_v1_pipeline_emit(pipeline) == PHYSZ_OK);
                next.events++;
            }
        } else if (order[i] == HEAT) {
            double *t = next.temperature;
            status = physz_v1_thermal_pair(t[0], t[1], 100, 100,
                next.touching ? conductance : 0, 60, t);
        } else if (fail_last) status = PHYSZ_INTERNAL;
        if (status != PHYSZ_OK) {
            /* These providers only touch the staged copy. */
            assert(physz_v1_pipeline_abort(pipeline, 1) == PHYSZ_OK);
            return status;
        }
        assert(physz_v1_pipeline_complete(pipeline, order[i]) == PHYSZ_OK);
    }
    status = physz_v1_pipeline_commit(pipeline);
    if (status == PHYSZ_OK) *frame = next;
    return status;
}

static uint32_t text(const char *name, uint8_t *to, uint32_t most) {
    FILE *file = fopen(name, "r");
    assert(file);
    uint32_t length = (uint32_t)fread(to, 1, most, file);
    assert(feof(file) && length > 0);
    fclose(file);
    return length;
}

static void same_bits(const uint8_t *state, uint32_t length, const char *fixture) {
    uint64_t hash = UINT64_C(0xcbf29ce484222325), expected = 0;
    for (uint32_t i = 0; i < length; i++) hash = (hash ^ state[i]) * UINT64_C(0x100000001b3);
    FILE *file = fopen(fixture, "r");
    assert(file && fscanf(file, "%" SCNx64, &expected) == 1);
    fclose(file);
    assert(hash == expected);
}

/* The scripts of packages/replay/tests/forest.rs, climate.rs and wind.rs. */
static void forest(void) {
    static uint8_t json[1 << 19];
    uint32_t length = text("packages/replay/universes/forest-0.1.json", json, sizeof json);
    uint32_t need = 0, again = 0;
    PhysZHandle id = 0;
    assert(physz_v1_forest_open(json, length - 9, &id) == PHYSZ_PRESET && !id);
    assert(physz_v1_forest_open(json, length, &id) == PHYSZ_OK && id);
    const double wet = 60, dry = 0, wrong = -1, hole[] = {100, 90, 5, 0.9};
    double value = 0;
    assert(physz_v1_forest_pass(id, 300) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "rain", &wrong, 1) == PHYSZ_PRESET);
    assert(physz_v1_forest_act(id, "rain", &wet, 1) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 900) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "dig", hole, 4) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "rain", &dry, 1) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 300) == PHYSZ_OK);
    assert(physz_v1_forest_read(id, "time", &value) == PHYSZ_OK && value == 150);
    assert(physz_v1_forest_read(id, "fire", &value) == PHYSZ_PRESET);
    assert(physz_v1_forest_field(id, "flow", NULL, 0, &need) == PHYSZ_SHORT_BUFFER);
    assert(need == 256 * 256 * 4);
    float *flow = malloc(need * sizeof *flow);
    assert(flow && physz_v1_forest_field(id, "flow", flow, need, &need) == PHYSZ_OK);
    free(flow);
    assert(physz_v1_forest_save(id, NULL, 0, &need) == PHYSZ_SHORT_BUFFER);
    uint8_t *state = malloc(need);
    assert(state && physz_v1_forest_save(id, state, need, &again) == PHYSZ_OK && again == need);
    same_bits(state, need, "benchmarks/fixtures/forest-v0.1.txt");
    assert(physz_v1_forest_load(id, state, need - 1) == PHYSZ_PRESET);
    assert(physz_v1_forest_load(id, state, need) == PHYSZ_OK);
    free(state);
    assert(physz_v1_forest_destroy(id) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 1) == PHYSZ_INVALID_HANDLE);
    const double wind[] = {3, -2};
    length = text("packages/replay/universes/forest-0.2.json", json, sizeof json);
    assert(physz_v1_forest_open(json, length, &id) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 200) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "wind", wind, 2) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "rain", &wet, 1) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 200) == PHYSZ_OK);
    assert(physz_v1_forest_save(id, NULL, 0, &need) == PHYSZ_SHORT_BUFFER);
    state = malloc(need);
    assert(state && physz_v1_forest_save(id, state, need, &again) == PHYSZ_OK);
    same_bits(state, need, "benchmarks/fixtures/forest-v0.2.txt");
    free(state);
    assert(physz_v1_forest_destroy(id) == PHYSZ_OK);

    const double storm[] = {6, 8};
    float trees[10 * 2400];
    length = text("packages/replay/universes/forest-0.3.json", json, sizeof json);
    assert(physz_v1_forest_open(json, length, &id) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "wind", storm, 2) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 200) == PHYSZ_OK);
    assert(physz_v1_forest_field(id, "trees", trees, 10 * 2400, &need) == PHYSZ_OK);
    const double cut[] = {trees[0], trees[2], 1, 0.5};
    const double flood = 40;
    assert(physz_v1_forest_act(id, "fell", cut, 4) == PHYSZ_OK);
    assert(physz_v1_forest_act(id, "inflow", &flood, 1) == PHYSZ_OK);
    assert(physz_v1_forest_pass(id, 800) == PHYSZ_OK);
    assert(physz_v1_forest_save(id, NULL, 0, &need) == PHYSZ_SHORT_BUFFER);
    state = malloc(need);
    assert(state && physz_v1_forest_save(id, state, need, &again) == PHYSZ_OK);
    same_bits(state, need, "benchmarks/fixtures/forest-v0.3.txt");
    free(state);
    assert(physz_v1_forest_destroy(id) == PHYSZ_OK);
    puts("Forest: same bits through C");
}

static void contact_heat(void) {
    FILE *file = fopen("benchmarks/fixtures/contact-heat-v1.txt", "r");
    assert(file);
    struct ContactRow rows[6];
    for (int i = 0; i < 6; i++)
        assert(fscanf(file, "%lf %u %lf %lf", &rows[i].x, &rows[i].touching,
                      &rows[i].hot, &rows[i].cold) == 4);
    assert(fscanf(file, " %*c") == EOF);
    fclose(file);
    const ContactProvider providers[] = {sphere_contact, recorded_contact};
    struct ContactFrame trace[2][6];
    for (int p = 0; p < 2; p++) {
        PhysZHandle pipeline;
        assert(physz_v1_pipeline_create(3, contact_graph, sizeof contact_graph, &pipeline) == PHYSZ_OK);
        for (uint64_t tick = 1; tick <= 6; tick++)
            assert(physz_v1_pipeline_enqueue(pipeline, tick) == PHYSZ_OK);
        struct ContactFrame frame = {0, {350, 250}, 0, 0};
        for (int i = 0; i < 6; i++) {
            const struct ContactFrame before = frame;
            if (rows[i].touching)
                assert(contact_tick(pipeline, rows, providers[p], INFINITY, 0, &frame) != PHYSZ_OK);
            assert(!memcmp(&frame, &before, sizeof frame));
            assert(contact_tick(pipeline, rows, providers[p], 10, 1, &frame) == PHYSZ_INTERNAL);
            assert(!memcmp(&frame, &before, sizeof frame));
            assert(contact_tick(pipeline, rows, providers[p], 10, 0, &frame) == PHYSZ_OK);
            assert(frame.tick == (uint64_t)i + 1 && frame.touching == rows[i].touching);
            assert(fabs(frame.temperature[0] - rows[i].hot) < 1e-10);
            assert(fabs(frame.temperature[1] - rows[i].cold) < 1e-10);
            trace[p][i] = frame;
        }
        assert(frame.events == 5);
        uint64_t status[4];
        assert(physz_v1_pipeline_status(pipeline, status) == PHYSZ_OK);
        assert(status[0] == 6 && status[1] == 6 && status[2] == 5 && status[3] == 0);
        assert(physz_v1_pipeline_destroy(pipeline) == PHYSZ_OK);
    }
    assert(!memcmp(trace[0], trace[1], sizeof trace[0]));
    puts("Native contact and heat: 2 providers, 18 rejected ticks recovered");
}

static void pipeline_rows(void) {
    FILE *file = fopen("benchmarks/fixtures/pipeline-v1.txt", "r");
    assert(file);
    unsigned count, op, value, ok, rows = 0;
    uint8_t graph[12];
    assert(fscanf(file, "%u", &count) == 1 && count == 3);
    for (int i = 0; i < 12; i++) assert(fscanf(file, "%hhu", &graph[i]) == 1);
    PhysZHandle id = 0;
    assert(physz_v1_pipeline_create(3, graph, 11, &id) == PHYSZ_PRESET && !id);
    assert(physz_v1_pipeline_create(3, NULL, 12, &id) == PHYSZ_POINTER && !id);
    assert(physz_v1_pipeline_create(3, graph, 12, &id) == PHYSZ_OK && id);
    uint64_t want[4], got[4];
    while (fscanf(file, "%u %u %u %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64, &op, &value, &ok,
                  &want[0], &want[1], &want[2], &want[3]) == 7) {
        PhysZStatus status;
        uint32_t due[2] = {7, 7}, written = 9;
        if (op == 1 && ok && value) {
            /* A short buffer must not start the tick. */
            assert(physz_v1_pipeline_begin(id, due, value - 1, &written) == PHYSZ_SHORT_BUFFER);
            assert(written == value && due[0] == 7);
        }
        switch (op) {
        case 0: status = physz_v1_pipeline_enqueue(id, value); break;
        case 1: status = physz_v1_pipeline_begin(id, due, 2, &written); break;
        case 2: status = physz_v1_pipeline_emit(id); break;
        case 3: status = physz_v1_pipeline_complete(id, value); break;
        case 4: status = physz_v1_pipeline_commit(id); break;
        default: status = physz_v1_pipeline_abort(id, value);
        }
        assert(status == (ok ? PHYSZ_OK : PHYSZ_STEP));
        if (op == 1 && ok) assert(written == value);
        assert(physz_v1_pipeline_status(id, got) == PHYSZ_OK && !memcmp(got, want, sizeof got));
        rows++;
    }
    assert(feof(file) && rows == 35);
    fclose(file);
    assert(physz_v1_pipeline_status(id, NULL) == PHYSZ_POINTER);
    assert(physz_v1_pipeline_destroy(id) == PHYSZ_OK);
    assert(physz_v1_pipeline_begin(id, NULL, 0, NULL) == PHYSZ_INVALID_HANDLE);
}

static void *foreign_thread(void *handle) {
    assert(physz_v1_step(*(PhysZHandle *)handle) == PHYSZ_INVALID_HANDLE);
    return NULL;
}

struct ReplayCheck { uint32_t mismatch, fault, calls; };
static int32_t compare_frame(void *opaque, uint32_t tick) {
    struct ReplayCheck *check = opaque;
    assert(tick == ++check->calls);
    return tick == check->fault ? -1 : tick != check->mismatch;
}

static void *foreign_bag(void *handle) {
    PhysZHandle id = *(PhysZHandle *)handle;
    double state[8];
    assert(physz_v1_bag_advance(id, 1, state) == PHYSZ_INVALID_HANDLE);
    assert(physz_v1_bag_destroy(id) == PHYSZ_INVALID_HANDLE);
    return NULL;
}

static void check_stem(void) {
    FILE *file=fopen("benchmarks/fixtures/stem-v1.txt","r");
    assert(file);
    double wood[4]={2,0.1,1e9,1e6}, state[4]={0}, result[9];
    for(int t=0;t<3;t++) {
        int64_t impulse[3];
        for(int i=0;i<3;i++) assert(fscanf(file,"%" SCNd64,&impulse[i])==1);
        assert(physz_v1_canopy_stem(wood,impulse,4,result)==PHYSZ_OK);
        assert(physz_v1_canopy_sway(state,result+2,2,1,0,4,result+5)==PHYSZ_OK);
        for(int i=0;i<9;i++) {
            double expected;
            assert(fscanf(file,"%lf",&expected)==1);
            assert(fabs(result[i]-expected)<=1e-12);
        }
        memcpy(state,result+5,sizeof state);
    }
    fclose(file);
    assert(physz_v1_canopy_sway(state,result+2,2,2,0,4,result+5)==PHYSZ_STEP);
    assert(memcmp(state,result+5,sizeof state)==0);
    assert(physz_v1_canopy_stem(wood,NULL,4,result)==PHYSZ_POINTER);
}

static void check_canopy_shares(void) {
    FILE *file=fopen("benchmarks/fixtures/canopy-shares-v1.txt","r");
    assert(file);
    int64_t words[28], out[15]={-1};
    for(int i=0;i<28;i++) assert(fscanf(file,"%" SCNd64,&words[i])==1);
    fclose(file);
    assert(physz_v1_canopy_shares(words,9,words+9,NULL,15)==PHYSZ_POINTER);
    assert(physz_v1_canopy_shares(words,8,words+9,out,15)==PHYSZ_PRESET);
    assert(physz_v1_canopy_shares(words,9,words+9,out,14)==PHYSZ_SHORT_BUFFER && out[0]==-1);
    assert(physz_v1_canopy_shares(words,9,words+9,out,15)==PHYSZ_OK);
    assert(memcmp(out,words+13,sizeof out)==0);
    words[3]=words[0];
    assert(physz_v1_canopy_shares(words,9,words+9,out,15)==PHYSZ_STEP);
    assert(memcmp(out,words+13,sizeof out)==0);
}

static void check_canopy(void) {
    int64_t initial[101]={0}, plan[140], state[16], receipt[120];
    const int64_t input[16]={1,7,2,7,3,7,4,7,5,7,6,7,150,100,600000,10};
    const int64_t mass[6]={300,0,0,0,1000000,1000};
    for(int i=0;i<6;i++) {
        int64_t row[]={i+1,7,1,4,1,1000,mass[i],0,i==4?2000000:0};
        memcpy(initial+5+16*i,row,sizeof row);
    }
    PhysZHandle id;
    assert(physz_v1_ledger_create(initial,101,&id)==PHYSZ_OK);
    const double crown[]={1,2,0};
    assert(physz_v1_ledger_canopy(id,input,1,1,1,NULL,3,plan)==PHYSZ_POINTER);
    assert(physz_v1_ledger_canopy(id,input,1,1,1,crown,2,plan)==PHYSZ_STEP);
    assert(physz_v1_ledger_canopy(id,input,1,1,1,crown,3,plan)==PHYSZ_OK && plan[5]==0);
    FILE *file=fopen("benchmarks/fixtures/canopy-exchange-v1.txt","r");
    assert(file);
    for(int tick=0;tick<2;tick++) {
        int64_t expected[11], request[134]={tick,tick+1};
        for(int i=0;i<11;i++) assert(fscanf(file,"%" SCNd64,&expected[i])==1);
        assert(physz_v1_ledger_canopy(id,input,1,1,1,NULL,0,plan)==PHYSZ_OK);
        assert(memcmp(expected,plan,8*sizeof *plan)==0);
        memcpy(request+2,plan+8,132*sizeof *plan);
        assert(physz_v1_ledger_commit(id,request,134,receipt,120)==PHYSZ_OK);
        for(int i=3;i<=5;i++) {
            assert(physz_v1_ledger_read(id,i,state)==PHYSZ_OK);
            assert(state[i==5?8:6]==expected[i+5]);
        }
        assert(physz_v1_ledger_read(id,6,state)==PHYSZ_OK && state[8]==2000000-expected[10]);
    }
    fclose(file);
    plan[0]=-1;
    assert(physz_v1_ledger_canopy(id,input,1,1,1,NULL,0,plan)==PHYSZ_STEP && plan[0]==-1);
    assert(physz_v1_ledger_read(id,1,state)==PHYSZ_OK && state[0]==2 && state[6]==0);
    assert(physz_v1_ledger_destroy(id)==PHYSZ_OK);
}

static void check_confluence(void) {
    FILE *file = fopen("benchmarks/fixtures/confluence-v1.txt", "r");
    assert(file);
    int64_t data[70], initial[213] = {0}, plan[298] = {-1}, state[16], receipts[260];
    for (int i=0; i<70; i++) assert(fscanf(file, "%" SCNd64, &data[i]) == 1);
    fclose(file);
    for (int i=1; i<=13; i++) {
        int64_t row[] = {i,(i+3)/4,1,4,1,1000,i==4 ? 90 : i==8 ? 60 : 0};
        memcpy(initial+5+16*(i-1),row,sizeof row);
    }
    PhysZHandle id;
    uint32_t size = 0;
    assert(physz_v1_ledger_create(initial,213,&id) == PHYSZ_OK);
    assert(physz_v1_ledger_catchment(id,data,54,NULL,0,&size) == PHYSZ_SHORT_BUFFER && size==298);
    assert(physz_v1_ledger_catchment(id,data,54,plan,297,&size) == PHYSZ_SHORT_BUFFER && plan[0]==-1);
    assert(physz_v1_ledger_catchment(id,data,53,plan,298,&size) == PHYSZ_PRESET);
    assert(physz_v1_ledger_catchment(id,data,54,NULL,298,&size) == PHYSZ_POINTER);
    int64_t duplicate[36];
    memcpy(duplicate,data,18*sizeof *data);
    memcpy(duplicate+18,data,18*sizeof *data);
    assert(physz_v1_ledger_catchment(id,duplicate,36,plan,298,&size) == PHYSZ_STEP && plan[0]==-1);
    const int cells[] = {4,8,12,13};
    for (int t=0; t<4; t++) {
        assert(physz_v1_ledger_catchment(id,data,54,plan,298,&size) == PHYSZ_OK && size==298);
        assert(physz_v1_ledger_read(id,4,state) == PHYSZ_OK && state[0]==t);
        int64_t request[288] = {t,t+1};
        memcpy(request+2,plan+12,286*sizeof *plan);
        assert(physz_v1_ledger_commit(id,request,288,receipts,260) == PHYSZ_OK);
        assert(physz_v1_ledger_commit(id,request,288,receipts,260) == PHYSZ_STEP);
        for (int i=0; i<4; i++) {
            assert(physz_v1_ledger_read(id,cells[i],state) == PHYSZ_OK);
            assert(state[0]==t+1 && state[6]==data[54+t*4+i]);
        }
    }
    assert(physz_v1_ledger_destroy(id) == PHYSZ_OK);
}

static void check_lowered_bed(void) {
    FILE *file=fopen("benchmarks/fixtures/bed-removal-v1.txt","r");
    assert(file);
    int64_t words[21] = {[5]=11,7,1,4,12,1000,2000000000}, state[16], bed;
    PhysZHandle id;
    assert(physz_v1_ledger_create(words,21,&id)==PHYSZ_OK);
    double area,density,depth;
    char value[32];
    int count=0;
    while(fscanf(file,"%" SCNd64 " %lf %lf %lf %31s",&bed,&area,&density,&depth,value)==5) {
        int64_t out=99, expected;
        assert(physz_v1_ledger_lowered_bed(id,11,bed,area,density,depth,NULL)==PHYSZ_POINTER);
        PhysZStatus status=physz_v1_ledger_lowered_bed(id,11,bed,area,density,depth,&out);
        if(strcmp(value,"reject")==0) assert(status==PHYSZ_STEP && out==99);
        else {
            assert(sscanf(value,"%" SCNd64,&expected)==1);
            assert(status==PHYSZ_OK && out==expected);
        }
        count++;
    }
    assert(feof(file) && count==6);
    fclose(file);
    assert(physz_v1_ledger_read(id,11,state)==PHYSZ_OK && state[0]==0 && state[6]==words[11]);
    assert(physz_v1_ledger_destroy(id)==PHYSZ_OK);
}

static void check_beds(void) {
    FILE *file=fopen("benchmarks/fixtures/bed-contact-v1.txt","r");
    assert(file);
    PhysZHandle id;
    double body[14]={[1]=2.125,[3]=2,[9]=1,[13]=-10}, out[14], bed[3]={0,2000,0.125};
    assert(physz_v1_motion_create(&id)==PHYSZ_OK);
    assert(physz_v1_motion_stage(id,body,14,2,out,14)==PHYSZ_OK);
    assert(physz_v1_motion_stage_beds(id,NULL,0,2,NULL,3,out,14)==PHYSZ_POINTER);
    assert(physz_v1_motion_commit(id)==PHYSZ_STEP);
    assert(physz_v1_motion_stage_beds(id,body,14,2,bed,3,out,13)==PHYSZ_SHORT_BUFFER);
    char line[128];
    int count=0;
    while(fgets(line,sizeof line,file)) {
        uint32_t hz;
        double x,y,vy;
        int n=sscanf(line,"%" SCNu32 " %lf %lf %lf %lf",&hz,&bed[1],&x,&y,&vy);
        assert(n==2 || n==5);
        out[0]=-1;
        PhysZStatus s=physz_v1_motion_stage_beds(id,count?NULL:body,count?0:14,hz,bed,3,out,14);
        if(n==2) assert(s==PHYSZ_STEP && out[0]==-1);
        else assert(s==PHYSZ_OK && out[0]==x && out[1]==y && out[3]==2 && out[4]==vy);
        assert(physz_v1_motion_commit(id)==s);
        count++;
    }
    assert(count==4);
    assert(physz_v1_motion_destroy(id)==PHYSZ_OK);
    fclose(file);
}

static void check_slide(void) {
    int64_t words[21] = {[5]=11,7,1,4,12,1000,1000000,321};
    const int64_t cell[4]={11,7,1,12}, body[3]={11,12,2};
    int64_t step[24]={0,1}, receipt[20], state[16];
    PhysZHandle id;
    uint32_t n;
    assert(physz_v1_ledger_create(words,21,&id)==PHYSZ_OK);
    assert(physz_v1_ledger_detach(id,cell,1,NULL,0,&n)==PHYSZ_OK && n==0);
    assert(physz_v1_ledger_detach(id,cell,0.5,NULL,0,&n)==PHYSZ_SHORT_BUFFER && n==22);
    assert(physz_v1_ledger_detach(id,cell,0.5,step+2,22,&n)==PHYSZ_OK && n==22);
    assert(physz_v1_ledger_commit(id,step,24,receipt,20)==PHYSZ_OK);
    assert(physz_v1_ledger_detach(id,cell,0.5,step+2,22,&n)==PHYSZ_STEP);
    assert(physz_v1_ledger_read(id,11,state)==PHYSZ_OK && state[1]==12 && state[2]==2);
    assert(memcmp(state+6,words+11,5*sizeof *state)==0);
    FILE *file=fopen("benchmarks/fixtures/slide-v1.txt","r");
    assert(file);
    for (int t=1;t<=3;t++) {
        int64_t row[6];
        for(int i=0;i<6;i++) assert(fscanf(file,"%" SCNd64,&row[i])==1);
        double plane[4]={3,4,row[0]/100.,10};
        assert(physz_v1_ledger_slide(id,body,plane,1,NULL)==PHYSZ_POINTER);
        assert(physz_v1_ledger_slide(id,body,plane,1,step)==PHYSZ_OK);
        assert(step[0]==row[1] && step[1]==row[2]);
        step[0]=t;
        step[1]=t+1;
        assert(physz_v1_ledger_commit(id,step,24,receipt,20)==PHYSZ_OK);
        assert(physz_v1_ledger_read(id,11,state)==PHYSZ_OK && state[6]==1000000 && state[10]==0);
        assert(memcmp(state+7,row+3,3*sizeof *state)==0);
    }
    fclose(file);
    assert(physz_v1_ledger_destroy(id)==PHYSZ_OK);
}

static void check_groundwater(void) {
    FILE *file = fopen("benchmarks/fixtures/groundwater-v1.txt","r");
    assert(file);
    int64_t words[21] = {[5]=8,7,1,4,1,1000}, ids[2] = {8}, state[16];
    double p[5], expected;
    int count = 0;
    while (fscanf(file,"%" SCNd64 " %" SCNd64 " %lf %lf %lf %lf %lf %lf",
                  &words[11], &ids[1], p,p+1,p+2,p+3,p+4,&expected)==8) {
        PhysZHandle id;
        double pressure = -99;
        assert(physz_v1_ledger_create(words,21,&id)==PHYSZ_OK);
        assert(physz_v1_ledger_pore_pressure(id,ids,p,NULL)==PHYSZ_POINTER);
        assert(physz_v1_ledger_pore_pressure(id,ids,p,&pressure)==(expected<0 ? PHYSZ_STEP : PHYSZ_OK));
        if (expected<0) assert(pressure==-99);
        else {
            assert(fabs(pressure-expected)<=1e-9);
            double slope[10] = {3,4,1,2000,45,0,0,0,p[4],pressure}, result[4];
            assert(physz_v1_slope_balance(slope,result)==PHYSZ_OK);
            assert((result[3]<1)==(expected>0));
        }
        assert(physz_v1_ledger_read(id,8,state)==PHYSZ_OK && state[0]==0 && state[6]==words[11]);
        assert(physz_v1_ledger_destroy(id)==PHYSZ_OK);
        count++;
    }
    assert(feof(file) && count==7);
    fclose(file);
}

static void check_manning(void) {
    FILE *rows = fopen("benchmarks/fixtures/manning-v1.txt", "r");
    assert(rows);
    int64_t words[21] = {[5]=1,1,1,4,1,1000}, ids[3] = {1}, expected;
    double geometry[3] = {100,4};
    uint32_t hz;
    int count = 0;
    while (fscanf(rows, "%" SCNd64 " %" SCNd64 " %lf %" SCNu32 " %" SCNd64,
                  &words[11], &ids[1], &geometry[2], &hz, &expected) == 5) {
        PhysZHandle id;
        int64_t out = -1, state[16];
        assert(physz_v1_ledger_create(words,21,&id) == PHYSZ_OK);
        assert(physz_v1_ledger_manning(id,ids,geometry,hz,NULL) == PHYSZ_POINTER);
        assert(physz_v1_ledger_manning(id,ids,geometry,hz,&out) ==
               (expected < 0 ? PHYSZ_STEP : PHYSZ_OK));
        assert(out == expected);
        assert(physz_v1_ledger_read(id,1,state) == PHYSZ_OK && state[0] == 0 && state[6] == words[11]);
        assert(physz_v1_ledger_destroy(id) == PHYSZ_OK);
        assert(physz_v1_ledger_manning(id,ids,geometry,hz,&out) == PHYSZ_INVALID_HANDLE);
        count++;
    }
    assert(feof(rows) && count == 10);
    fclose(rows);
}

static void check_bag(void) {
    PhysZHandle id = 0, other = 0;
    double state[8] = {-1}, dx = -1;
    assert(physz_v1_bag_create(35, NAN, 46, &id) == PHYSZ_PRESET && id == 0);
    assert(physz_v1_bag_create(35, 900, 46, NULL) == PHYSZ_POINTER);
    assert(physz_v1_bag_create(35, 900, 46, &id) == PHYSZ_OK);
    assert(physz_v1_bag_create(35, 900, 46, &other) == PHYSZ_OK && id != other);
    pthread_t thread;
    assert(pthread_create(&thread, NULL, foreign_bag, &id) == 0);
    assert(pthread_join(thread, NULL) == 0);
    assert(physz_v1_step(id) == PHYSZ_INVALID_HANDLE);
    assert(physz_v1_bag_strike(id, 36, 1.2, 0.04) == PHYSZ_OK);
    assert(physz_v1_bag_strike(id, 36, 1.2, 0.1) == PHYSZ_STEP);
    assert(physz_v1_bag_advance(id, 1, NULL) == PHYSZ_POINTER);
    assert(physz_v1_bag_advance(id, 241, state) == PHYSZ_LIMIT && state[0] == -1);
    assert(physz_v1_bag_advance(id, 1, state) == PHYSZ_OK);
    double angle = 36*1.2/(35*1.5681)*(1-0.58/240)/240;
    double twist = 36*0.04/(35*0.0162)*(1-3.0/240)/240;
    double dent = 3.6*(1-46.0/240)/240;
    double expected[] = {angle, twist, dent, dent, 1.2*sin(angle), -1.2*cos(angle), 1.2, 0.04};
    for (int i = 0; i < 8; i++) assert(fabs(state[i] - expected[i]) < 1e-12);
    assert(physz_v1_bag_displacement(id, NAN, 0, 0, &dx) == PHYSZ_STEP && dx == -1);
    assert(physz_v1_bag_displacement(id, -0.18, -1.2, 0.04, &dx) == PHYSZ_OK);
    assert(fabs(dx - dent) < 1e-12);
    assert(physz_v1_bag_advance(other, 0, state) == PHYSZ_OK && state[2] == 0);
    assert(physz_v1_bag_strike(other, 36, 1.2, 0.04) == PHYSZ_OK);
    assert(physz_v1_bag_advance(other, 12, state) == PHYSZ_OK);
    const double residual = state[2];
    assert(state[3] > residual && residual > 0);
    assert(physz_v1_bag_strike(other, 1, 1.2, 0.04) == PHYSZ_OK);
    assert(physz_v1_bag_advance(other, 0, state) == PHYSZ_OK && state[3] == residual);
    assert(physz_v1_bag_advance(other, 1, state) == PHYSZ_OK && state[3] == residual);
    assert(physz_v1_bag_destroy(other) == PHYSZ_OK);
    for (int i = 0; i < 20; i++) assert(physz_v1_bag_advance(id, 240, state) == PHYSZ_OK);
    assert(fabs(state[0]) < 0.01 && fabs(state[2]) < 0.0001);
    assert(physz_v1_bag_destroy(id) == PHYSZ_OK);
    assert(physz_v1_bag_destroy(id) == PHYSZ_INVALID_HANDLE);
    assert(physz_v1_bag_strike(id, 36, 1.2, 0) == PHYSZ_INVALID_HANDLE);
}

static void check_region(void) {
    PhysZHandle handle = 0;
    int64_t initial[] = {1,0,0,0,0,9,7,1,4,1,1000,48000000000,0,0,0,0,0,0,0,0,0,
        10,8,1,4,1,1000,100000000,0,0,0,0,0,0,0,0,0};
    int64_t config[] = {30,4,1,1,9,10,1,1,2,1,10,9,4,4};
    int64_t plan[45], samples[75] = {0}, request[46], receipt[40], state[16];
    uint32_t n = 0;
    assert(physz_v1_ledger_create(initial, 37, &handle) == PHYSZ_OK);
    assert(physz_v1_ledger_regional(handle, config, 14, NULL, 0, NULL, 0, &n) == PHYSZ_SHORT_BUFFER);
    assert(n == 45);
    assert(physz_v1_ledger_regional(handle, config, 14, NULL, 75, plan, 45, &n) == PHYSZ_POINTER);
    assert(physz_v1_ledger_regional(handle, config, 14, NULL, 0, NULL, 45, &n) == PHYSZ_POINTER);
    assert(physz_v1_ledger_regional(handle, config, 14, NULL, 0, plan, 45, NULL) == PHYSZ_POINTER);
    for (int tick = 0; tick < 30; tick++) {
        assert(physz_v1_ledger_regional(handle, config, 14, NULL, 0, plan, 45, &n) == PHYSZ_OK);
        assert(n == 45);
        for (int i = 0; i < 5; i++) {
            assert(plan[9*i] == 120);
            for (int j = 0; j < 9; j++) samples[15*i+j] = plan[9*i+j];
            samples[15*i+9] = 1;
            samples[15*i+10] = plan[9*i+1] == 1 ? 3 : 2;
            samples[15*i+11] = plan[9*i+1] == 1 ? 250000 : 125000;
        }
        int64_t duplicate[75];
        memcpy(duplicate, samples, sizeof duplicate);
        memcpy(duplicate+15, samples, 15*sizeof(int64_t));
        assert(physz_v1_ledger_regional(handle, config, 14, duplicate, 75, request+2, 44, &n) == PHYSZ_STEP);
        request[0] = tick;
        request[1] = tick+1;
        request[2] = -1;
        samples[69] = 0;
        assert(physz_v1_ledger_regional(handle, config, 14, samples, 75, request+2, 44, &n) == PHYSZ_STEP);
        assert(request[2] == -1 && n == 45);
        samples[69] = 1;
        assert(physz_v1_ledger_regional(handle, config, 14, samples, 75, request+2, 43, &n) == PHYSZ_SHORT_BUFFER);
        assert(n == 44 && request[2] == -1);
        assert(physz_v1_ledger_regional(handle, config, 14, samples, 75, request+2, 44, &n) == PHYSZ_OK);
        assert(n == 44);
        assert(physz_v1_ledger_commit(handle, request, 46, receipt, 40) == PHYSZ_OK);
        int64_t saved[40];
        memcpy(saved, receipt, sizeof saved);
        assert(physz_v1_ledger_commit(handle, request, 46, receipt, 40) == PHYSZ_STEP);
        assert(!memcmp(saved, receipt, sizeof saved));
        assert(physz_v1_ledger_regional(handle, config, 14, samples, 75, request+2, 44, &n) == PHYSZ_STEP);
        // Four forward windows minus one reverse window, in microjoules.
        int64_t net = 875000 * (tick+1);
        assert(physz_v1_ledger_read(handle, 9, state) == PHYSZ_OK);
        assert(state[0] == tick+1 && state[7] == -net);
        assert(physz_v1_ledger_read(handle, 10, state) == PHYSZ_OK);
        assert(state[0] == tick+1 && state[6] == 100000000 + 10*(tick+1) && state[7] == net);
    }
    assert(physz_v1_ledger_destroy(handle) == PHYSZ_OK);
}

static void check_basin_route(void) {
    PhysZHandle handle = 0;
    int64_t initial[] = {1,0,0,0,0,9,7,1,4,1,1000,48000000000,0,0,0,0,0,0,0,0,0,
        10,8,1,4,1,1000,100000000,0,0,0,0,0,0,0,0,0};
    double geometry[] = {1,1,1,4,4,3,1000,9.81,1,1,2,0.5,3,1,2,0.5};
    int64_t ids[] = {9,7,10,8}, request[46] = {0,1,-1}, receipt[40];
    assert(physz_v1_ledger_create(initial, 37, &handle) == PHYSZ_OK);
    assert(physz_v1_ledger_route(handle, ids, geometry, 16, request+2) == PHYSZ_STEP);
    assert(request[2] == -1);
    geometry[0] = 2;
    assert(physz_v1_ledger_route(handle, ids, geometry, 16, request+2) == PHYSZ_OK);
    assert(request[19] == -1047197551 && request[41] == 1047197551);
    assert(physz_v1_ledger_commit(handle, request, 46, receipt, 40) == PHYSZ_OK);
    assert(physz_v1_ledger_route(handle, ids, geometry, 16, request+2) == PHYSZ_OK);
    assert(request[19] == 0 && request[41] == 0);
    assert(physz_v1_ledger_destroy(handle) == PHYSZ_OK);
}

static void check_basin_transfer(void) {
    PhysZHandle handle = 0;
    int64_t initial[] = {1,0,0,0,0,9,7,1,4,1,1000,48000000000,0,0,0,0,0,0,0,0,0};
    double tank[] = {4,4,3,1000,9.81,1,1,2,0.5,3,1,2,0.5};
    int64_t request[24] = {0,1}, receipt[20];
    assert(physz_v1_ledger_create(initial, 21, &handle) == PHYSZ_OK);
    assert(physz_v1_ledger_basin(handle, 9, 7, tank, 13, request+2) == PHYSZ_OK);
    assert(request[19] == -1047197551 && request[9] == 46952802449);
    assert(physz_v1_ledger_commit(handle, request, 24, receipt, 20) == PHYSZ_OK);
    assert(physz_v1_ledger_basin(handle, 9, 7, tank, 13, request+2) == PHYSZ_OK);
    assert(request[19] == 0);
    assert(physz_v1_ledger_destroy(handle) == PHYSZ_OK);
}

static void check_ledger(void) {
    FILE *f = fopen("benchmarks/fixtures/ledger-v1.txt", "r");
    assert(f);
    int64_t data[81], out[20] = {-1}, state[16];
    for (int i = 0; i < 81; ++i) assert(fscanf(f, "%" SCNd64, &data[i]) == 1);
    fclose(f);
    PhysZHandle id = 0;
    int64_t *change = data + 21;
    int64_t initial[117];
    uint64_t counts[10], expected[10];
    f = fopen("benchmarks/fixtures/ledger-counts-v1.txt", "r");
    assert(f);
    for (int i=0;i<117;i++) assert(fscanf(f,"%" SCNd64,&initial[i])==1);
    for (int i=0;i<10;i++) assert(fscanf(f,"%" SCNu64,&expected[i])==1);
    fclose(f);
    PhysZHandle wide = 0;
    assert(physz_v1_ledger_create(initial,117,&wide)==PHYSZ_OK);
    assert(physz_v1_ledger_counts(wide,NULL)==PHYSZ_POINTER);
    assert(physz_v1_ledger_counts(wide,counts)==PHYSZ_OK);
    for (int i=0;i<10;i++) assert(counts[i]==expected[i]);
    assert(physz_v1_ledger_destroy(wide)==PHYSZ_OK);
    assert(physz_v1_ledger_counts(wide,counts)==PHYSZ_INVALID_HANDLE);
    for (int i=0;i<10;i++) assert(counts[i]==expected[i]);
    assert(physz_v1_ledger_create(data, 20, &id) == PHYSZ_PRESET && id == 0);
    assert(physz_v1_ledger_create(data, 21, &id) == PHYSZ_OK);
    assert(physz_v1_ledger_commit(id, change, 24, out, 19) == PHYSZ_SHORT_BUFFER);
    assert(physz_v1_ledger_commit(id, change, 24, NULL, 20) == PHYSZ_POINTER);
    change[23] = INT64_MIN;
    assert(physz_v1_ledger_commit(id, change, 24, out, 20) == PHYSZ_STEP && out[0] == -1);
    assert(physz_v1_ledger_read(id, data[5], state) == PHYSZ_OK && state[0] == 0);
    assert(physz_v1_ledger_counts(id,counts)==PHYSZ_OK && counts[2]==1000000 && counts[8]==0);
    change[23] = 0;
    assert(physz_v1_ledger_commit(id, change, 24, out, 20) == PHYSZ_OK);
    assert(physz_v1_ledger_counts(id,counts)==PHYSZ_OK && counts[2]==0 && counts[8]==64);
    for (int i = 0; i < 20; ++i) assert(out[i] == data[45+i]);
    assert(physz_v1_ledger_commit(id, change, 24, out, 20) == PHYSZ_STEP);
    assert(physz_v1_ledger_read(id, data[5], state) == PHYSZ_OK);
    for (int i = 0; i < 16; ++i) assert(state[i] == data[65+i]);
    assert(physz_v1_ledger_destroy(id) == PHYSZ_OK);
    assert(physz_v1_ledger_read(id, data[5], state) == PHYSZ_INVALID_HANDLE);
}

static void check_supports(void) {
    PhysZHandle graph;
    uint64_t link = 99;
    uint32_t anchors[] = {2,4}, flag = 99;
    assert(physz_v1_support_create(&graph) == PHYSZ_OK);
    assert(physz_v1_support_connect(graph,1,1,5,&link) == PHYSZ_PRESET && link == 99);
    assert(physz_v1_support_connect(graph,1,2,5,NULL) == PHYSZ_POINTER);
    assert(physz_v1_support_connect(graph,1,2,5,&link) == PHYSZ_OK && link == 0);
    assert(physz_v1_support_connect(graph,1,3,5,&link) == PHYSZ_OK && link == 1);
    assert(physz_v1_support_connect(graph,3,4,6,&link) == PHYSZ_OK && link == 2);
    assert(physz_v1_support_hit(graph,0,9,0,0,NULL) == PHYSZ_POINTER);
    assert(physz_v1_support_hit(graph,0,NAN,0,0,&flag) == PHYSZ_STEP && flag == 99);
    assert(physz_v1_support_hit(graph,3,9,0,0,&flag) == PHYSZ_STEP && flag == 99);
    assert(physz_v1_support_query(graph,1,NULL,1,&flag) == PHYSZ_POINTER && flag == 99);
    assert(physz_v1_support_query(graph,1,NULL,65537,&flag) == PHYSZ_LIMIT && flag == 99);
    assert(physz_v1_support_query(graph,1,NULL,0,&flag) == PHYSZ_OK && flag == 0);
    PhysZHandle other;
    assert(physz_v1_support_create(&other) == PHYSZ_OK && other != graph);
    assert(physz_v1_support_connect(other,1,2,5,&link) == PHYSZ_OK && link == 0);
    FILE *rows = fopen("benchmarks/fixtures/supports-v1.txt","r");
    assert(rows);
    unsigned id, broken, supported, count = 0;
    double x,y,z;
    while (fscanf(rows,"%u%lf%lf%lf%u%u",&id,&x,&y,&z,&broken,&supported) == 6) {
        assert(physz_v1_support_hit(graph,id,x,y,z,&flag) == PHYSZ_OK && flag == broken);
        assert(physz_v1_support_query(graph,1,anchors,2,&flag) == PHYSZ_OK && flag == supported);
        count++;
    }
    assert(feof(rows) && count == 6);
    fclose(rows);
    assert(physz_v1_support_destroy(graph) == PHYSZ_OK);
    assert(physz_v1_support_query(other,1,anchors,2,&flag) == PHYSZ_OK && flag == 1);
    assert(physz_v1_support_destroy(other) == PHYSZ_OK);
    assert(physz_v1_support_query(graph,1,anchors,2,&flag) == PHYSZ_INVALID_HANDLE);
    assert(physz_v1_support_destroy(graph) == PHYSZ_INVALID_HANDLE);
}

static void *foreign_shot(void *handle) {
    double pose[11];
    assert(physz_v1_shot_advance(*(PhysZHandle *)handle,1,pose)==PHYSZ_INVALID_HANDLE);
    return NULL;
}

static void check_shot(void) {
    FILE *rows = fopen("benchmarks/fixtures/shot-v1.txt","r");
    assert(rows);
    double input[10]={8,0,0,0.125,2,0.5,1,1,0,14}, pose[11], expected;
    PhysZHandle id=0;
    assert(physz_v1_shot_create(input,&id)==PHYSZ_PRESET && id==0);
    unsigned ticks, count=0;
    while(fscanf(rows,"%lf%lf%u",&input[1],&input[2],&ticks)==3) {
        assert(physz_v1_shot_create(input,&id)==PHYSZ_OK);
        pthread_t thread;
        assert(pthread_create(&thread,NULL,foreign_shot,&id)==0);
        assert(pthread_join(thread,NULL)==0);
        double depth=-1, delta=-1;
        assert(physz_v1_shot_depth(id,0,&depth)==PHYSZ_STEP && depth==-1);
        assert(physz_v1_shot_depth(id,100,&depth)==PHYSZ_OK && depth==0.049);
        assert(physz_v1_shot_depth(id,200,&depth)==PHYSZ_OK && depth==0.04);
        assert(physz_v1_shot_offset(id,depth,NAN,0,&delta)==PHYSZ_PRESET && delta==-1);
        assert(physz_v1_shot_offset(id,depth,3.5,0,NULL)==PHYSZ_POINTER);
        assert(physz_v1_shot_offset(id,depth,3.5,0,&delta)==PHYSZ_OK && delta==0);
        pose[0]=-1;
        assert(physz_v1_shot_advance(id,121,pose)==PHYSZ_LIMIT && pose[0]==-1);
        assert(physz_v1_shot_advance(id,1,NULL)==PHYSZ_POINTER);
        assert(physz_v1_shot_advance(id,0,pose)==PHYSZ_OK && pose[0]==0);
        while(ticks>120) {
            assert(physz_v1_shot_advance(id,120,pose)==PHYSZ_OK);
            ticks-=120;
        }
        assert(physz_v1_shot_advance(id,ticks,pose)==PHYSZ_OK);
        for(int i=0;i<11;i++) {
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(pose[i]-expected)<1e-9);
        }
        if (pose[6]>=0) {
            assert(physz_v1_shot_depth(id,200,&depth)==PHYSZ_STEP && depth==0.04);
            assert(physz_v1_shot_offset(id,depth,3.5,0,&delta)==PHYSZ_OK);
            assert(fabs(delta+depth)<1e-9);
            assert(physz_v1_shot_offset(id,depth,3.8,0.3,&delta)==PHYSZ_OK);
            assert(fabs(delta-0.024*exp(-6.5))<1e-9);
        }
        assert(physz_v1_shot_destroy(id)==PHYSZ_OK);
        assert(physz_v1_shot_offset(id,depth,0,0,&delta)==PHYSZ_INVALID_HANDLE);
        assert(physz_v1_shot_advance(id,1,pose)==PHYSZ_INVALID_HANDLE);
        count++;
    }
    assert(feof(rows) && count==6);
    fclose(rows);
}

struct MotionTransfer {
    uint64_t token, returned;
    int status;
    double body[16][14], pair[16][5];
};

static void *receive_motion(void *opaque) {
    struct MotionTransfer *job = opaque;
    PhysZHandle id = 0;
    job->status = physz_v1_motion_resume(job->token, 1, &id);
    if (job->status != PHYSZ_OK) {
        assert(job->status == PHYSZ_INVALID_HANDLE && id == 0);
        return NULL;
    }
    for (int i = 0; i < 16; i++) {
        assert(physz_v1_motion_stage(id,NULL,0,60,job->body[i],14)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(id,NULL,0,job->pair[i],5)==PHYSZ_OK);
        assert(physz_v1_motion_commit(id)==PHYSZ_OK);
    }
    assert(physz_v1_motion_park(id,17,&job->returned)==PHYSZ_OK);
    assert(physz_v1_motion_destroy(id)==PHYSZ_INVALID_HANDLE);
    return NULL;
}

static void check_motion_transfer(void) {
    double body[14]={0,10,0,2,3,0,0,0,0,1,0,1,0,-9.81};
    double pair[5]={350,250,100,100,10}, x[14], t[5];
    PhysZHandle ids[2], destination = 0;
    uint64_t token = 0;
    for (int i=0;i<2;i++) {
        assert(physz_v1_motion_create(&ids[i])==PHYSZ_OK);
        assert(physz_v1_motion_stage(ids[i],body,14,60,x,14)==PHYSZ_OK);
        assert(physz_v1_motion_park(ids[i],0,&token)==PHYSZ_STEP && token==0);
        assert(physz_v1_motion_pairs(ids[i],pair,5,t,5)==PHYSZ_OK);
        assert(physz_v1_motion_park(ids[i],0,&token)==PHYSZ_STEP && token==0);
        assert(physz_v1_motion_commit(ids[i])==PHYSZ_OK);
    }
    assert(physz_v1_motion_commit(ids[0])==PHYSZ_STEP);
    assert(physz_v1_motion_park(ids[0],0,&token)==PHYSZ_STEP && token==0);
    assert(physz_v1_motion_park(ids[0],1,NULL)==PHYSZ_POINTER);
    assert(physz_v1_motion_park(ids[0],1,&token)==PHYSZ_OK);
    assert(physz_v1_motion_commit(ids[0])==PHYSZ_INVALID_HANDLE);
    assert(physz_v1_motion_resume(token,2,&destination)==PHYSZ_STEP && destination==0);
    assert(physz_v1_motion_resume(token,1,NULL)==PHYSZ_POINTER);
    struct MotionTransfer jobs[2]={{.token=token},{.token=token}};
    pthread_t workers[2];
    for (int i=0;i<2;i++) assert(!pthread_create(&workers[i],NULL,receive_motion,&jobs[i]));
    for (int i=0;i<2;i++) assert(!pthread_join(workers[i],NULL));
    assert((jobs[0].status==PHYSZ_OK) != (jobs[1].status==PHYSZ_OK));
    struct MotionTransfer *winner = &jobs[jobs[0].status==PHYSZ_OK ? 0 : 1];
    assert(physz_v1_motion_cancel(token)==PHYSZ_INVALID_HANDLE);
    for (int i=0;i<16;i++) {
        assert(physz_v1_motion_stage(ids[1],NULL,0,60,x,14)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(ids[1],NULL,0,t,5)==PHYSZ_OK);
        assert(physz_v1_motion_commit(ids[1])==PHYSZ_OK);
        assert(memcmp(winner->body[i],x,sizeof x)==0);
        assert(memcmp(winner->pair[i],t,sizeof t)==0);
    }
    assert(physz_v1_motion_resume(winner->returned,17,&destination)==PHYSZ_OK);
    assert(destination!=ids[0] && destination!=ids[1]);
    assert(physz_v1_motion_destroy(destination)==PHYSZ_OK);
    assert(physz_v1_motion_park(ids[1],17,&token)==PHYSZ_OK);
    assert(physz_v1_motion_cancel(token)==PHYSZ_OK);
    assert(physz_v1_motion_cancel(token)==PHYSZ_INVALID_HANDLE);
    assert(physz_v1_motion_resume(token,17,&destination)==PHYSZ_INVALID_HANDLE);
}

struct SplitRows {
    uint64_t token;
    double body[16][42], pair[16][5];
};

static void *receive_split(void *opaque) {
    struct SplitRows *part = opaque;
    PhysZHandle h = 0;
    assert(physz_v1_motion_resume(part->token,1,&h)==PHYSZ_OK);
    for(int i=0;i<16;i++){
        assert(physz_v1_motion_stage(h,NULL,0,60,part->body[i],42)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(h,NULL,0,part->pair[i],5)==PHYSZ_OK);
        assert(physz_v1_motion_commit(h)==PHYSZ_OK);
    }
    assert(physz_v1_motion_destroy(h)==PHYSZ_OK);
    return NULL;
}

static void check_motion_split(void) {
    double rows[84]={0}, pairs[10]={350,250,100,100,10,400,200,100,100,20};
    double full[84], heat[10], local[42], remaining[5];
    for(int i=0;i<6;i++){
        rows[14*i]=i; rows[14*i+3]=i+1; rows[14*i+9]=1;
        rows[14*i+11]=i; rows[14*i+13]=-9.81;
    }
    PhysZHandle h[2], moved=0;
    for(int i=0;i<2;i++){
        assert(physz_v1_motion_create(&h[i])==PHYSZ_OK);
        assert(physz_v1_motion_stage(h[i],rows,84,60,full,84)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(h[i],pairs,10,heat,10)==PHYSZ_OK);
        assert(physz_v1_motion_commit(h[i])==PHYSZ_OK);
    }
    FILE *bad=fopen("benchmarks/fixtures/thermal-abort-v1.txt","r");
    assert(bad);
    double invalid[10];
    for(int i=0;i<10;i++) assert(fscanf(bad,"%lf",&invalid[i])==1);
    fclose(bad);
    assert(physz_v1_motion_stage(h[0],NULL,0,60,full,84)==PHYSZ_OK);
    for(int i=0;i<10;i++) heat[i]=-1;
    assert(physz_v1_motion_pairs(h[0],invalid,10,heat,10)==PHYSZ_STEP);
    for(int i=0;i<10;i++) assert(heat[i]==-1);
    assert(physz_v1_motion_commit(h[0])==PHYSZ_STEP);
    FILE *file=fopen("benchmarks/fixtures/motion-split-v1.txt","r");
    assert(file);
    unsigned valid;
    uint32_t mask[10];
    int cases=0;
    while(fscanf(file,"%u",&valid)==1){
        for(int i=0;i<10;i++) assert(fscanf(file,"%" SCNu32,&mask[i])==1);
        assert(physz_v1_motion_split(h[0],0,mask,10,&moved)==PHYSZ_STEP && !moved);
        int status=physz_v1_motion_split(h[0],1,mask,10,&moved);
        if(valid) assert(status==PHYSZ_OK && moved);
        else assert(status==PHYSZ_STEP && !moved);
        cases++;
    }
    assert(cases==8 && feof(file) && moved);
    fclose(file);
    struct SplitRows part={0};
    assert(physz_v1_motion_park(moved,1,&part.token)==PHYSZ_OK);
    pthread_t worker;
    assert(!pthread_create(&worker,NULL,receive_split,&part));
    assert(!pthread_join(worker,NULL));
    for(int i=0;i<16;i++){
        assert(physz_v1_motion_stage(h[1],NULL,0,60,full,84)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(h[1],NULL,0,heat,10)==PHYSZ_OK);
        assert(physz_v1_motion_commit(h[1])==PHYSZ_OK);
        assert(physz_v1_motion_stage(h[0],NULL,0,60,local,42)==PHYSZ_OK);
        assert(physz_v1_motion_pairs(h[0],NULL,0,remaining,5)==PHYSZ_OK);
        assert(physz_v1_motion_commit(h[0])==PHYSZ_OK);
        int offsets[2]={0,0};
        for(int j=0;j<6;j++){
            double *data=mask[j]?part.body[i]:local;
            assert(!memcmp(data+14*offsets[mask[j]]++,full+14*j,14*sizeof(double)));
        }
        assert(!memcmp(heat,part.pair[i],sizeof remaining));
        assert(!memcmp(heat+5,remaining,sizeof remaining));
    }
    for(int i=0;i<2;i++) assert(physz_v1_motion_destroy(h[i])==PHYSZ_OK);
}

static void near(const double *a, const double *b, unsigned n)
{
    for (unsigned i = 0; i < n; i++) assert(fabs(a[i] - b[i]) < 1e-9);
}

static void cloth_world(const char *path)
{
    static char line[65536];
    static double row[4096], out[4096];
    double summary[19];
    uint32_t faces[3];
    unsigned vertices = 0, checked = 0;
    PhysZHandle id = 0;
    FILE *file = fopen(path, "r");
    assert(file);
    while (fgets(line, sizeof line, file)) {
        char kind[16];
        int used;
        uint32_t n = 0;
        assert(sscanf(line, "%15s%n", kind, &used) == 1);
        for (char *p = line + used, *end;; p = end) {
            const double value = strtod(p, &end);
            if (end == p) break;
            assert(n < 4096);
            row[n++] = value;
        }
        if (!strcmp(kind, "pattern")) {
            double fabric[7];
            assert(physz_v1_cloth_fabric(2, fabric) == PHYSZ_OK);
            assert(physz_v1_cloth_fabric(4, fabric) == PHYSZ_PRESET);
            assert(!memcmp(fabric, row, sizeof fabric));
            assert(physz_v1_cloth_create(row, n - 1, &id) == PHYSZ_PRESET && !id);
            assert(physz_v1_cloth_create(row, n, &id) == PHYSZ_OK && id);
            vertices = (unsigned)row[11];
            assert(physz_v1_cloth_triangles(id, faces, 3) == PHYSZ_SHORT_BUFFER);
        } else if (!strcmp(kind, "limbs")) {
            assert(physz_v1_cloth_limbs(id, row, 65) == PHYSZ_PRESET);
            assert(physz_v1_cloth_limbs(id, row, n / 8) == PHYSZ_OK);
        } else if (!strcmp(kind, "pose")) {
            assert(physz_v1_cloth_stage(id, row, n - 1) == PHYSZ_PRESET);
            assert(physz_v1_cloth_stage(id, row, n) == PHYSZ_OK);
            assert(physz_v1_cloth_step(id, 1) == PHYSZ_STEP);
            assert(physz_v1_cloth_step(id, 1. / 60) == PHYSZ_OK);
        } else {
            assert(physz_v1_cloth_read(id, out, 3, summary) == PHYSZ_SHORT_BUFFER);
            assert(physz_v1_cloth_read(id, out, 4096, summary) == PHYSZ_OK);
            if (!strcmp(kind, "summary")) near(summary, row, 19);
            else near(out, row, 3 * vertices);
            checked++;
        }
    }
    assert(checked == 6);
    fclose(file);
    assert(physz_v1_cloth_destroy(id) == PHYSZ_OK);
    assert(physz_v1_cloth_step(id, 1. / 60) == PHYSZ_INVALID_HANDLE);
}

/* "kernel inputs = outputs" rows. Nothing after "=" means rejected. */
static void check_rows(const char *path, unsigned expected_rows) {
    static const struct {
        const char *name;
        PhysZStatus (*solve)(const double *, uint32_t, double *, uint32_t);
    } kernels[] = {{"basin", physz_v1_basin}, {"melt", physz_v1_melt}, {"patch", physz_v1_patch},
        {"hillside", physz_v1_hillside}, {"landscape", physz_v1_landscape},
        {"forcing", physz_v1_forcing}, {"breeze", physz_v1_breeze}, {"flame", physz_v1_flame}, {"steam", physz_v1_steam}, {"hearth", physz_v1_hearth}, {"blaze", physz_v1_blaze}, {"jet", physz_v1_jet}, {"rinse", physz_v1_rinse}, {"patter", physz_v1_patter}, {"gloss", physz_v1_gloss}, {"haze", physz_v1_haze},
        {"incandescence", physz_v1_incandescence}, {"pour", physz_v1_pour}, {"drench", physz_v1_drench}, {"wrinkles", physz_v1_wrinkles}, {"wind_waves", physz_v1_wind_waves}, {"rainfall", physz_v1_rainfall},
        {"resolve", physz_v1_resolve_weather}, {"quantiles", physz_v1_quantiles}};
    FILE *rows = fopen(path, "r");
    assert(rows);
    char line[16384];
    unsigned count = 0;
    while (fgets(line, sizeof line, rows)) {
        assert(strchr(line, '\n'));
        enum { WIDE = 512 };
        double in[WIDE], want[WIDE], got[WIDE];
        unsigned n = 0, m = 0;
        char *right = strchr(line, '='), *at = strchr(line, ' '), *end;
        assert(right && at);
        *right++ = *at++ = 0;
        for (double v; (v = strtod(at, &end), end != at); at = end) { assert(n < WIDE); in[n++] = v; }
        for (double v; (v = strtod(right, &end), end != right); right = end) { assert(m < WIDE); want[m++] = v; }
        for (int i = 0; i < WIDE; i++) got[i] = -77;
        int status = -1;
        if (!strcmp(line, "within")) {
            const int32_t inside = physz_v1_within(in[0], in[1], in[2]);
            status = inside < 0;
            if (!status) got[0] = inside;
        } else if (!strcmp(line, "overtopping") || !strcmp(line, "sound")) {
            uint32_t out[2] = {77, 77};
            status = line[0] == 'o' ? physz_v1_overtopping(in, n, out)
                                    : physz_v1_sound((uint32_t)in[0], (uint32_t)in[1], (uint32_t)in[2], out);
            assert(status == PHYSZ_OK || out[0] == 77);
            if (!status) { got[0] = out[0]; got[1] = out[1]; }
        } else if (strstr(path, "laws-v1")) {
            const uint8_t *name = (const uint8_t *)line;
            const uint32_t letters = (uint32_t)strlen(line);
            status = physz_v1_law(name, letters, in, n, got, WIDE);
            double small = -77;
            if (m > 1) assert(physz_v1_law(name, letters, in, n, &small, 1) == PHYSZ_SHORT_BUFFER && small == -77);
        } else {
            for (unsigned i = 0; i < sizeof kernels / sizeof *kernels; i++)
                if (!strcmp(line, kernels[i].name)) {
                    status = kernels[i].solve(in, n, got, WIDE);
                    double small = -77;
                    if (m > 1) assert(kernels[i].solve(in, n, &small, 1) == PHYSZ_SHORT_BUFFER && small == -77);
                }
            assert(status != -1);
        }
        assert((status == PHYSZ_OK) == (m > 0) && got[m] == -77);
        for (unsigned i = 0; i < m; i++)
            assert(fabs(got[i] - want[i]) < 1e-9 || (isnan(got[i]) && isnan(want[i])));
        count++;
    }
    fclose(rows);
    assert(count == expected_rows);
}

static void check_profiles(void) {
    const double cells[9] = {0.5, 0.002, 0.4, 0.1, 0.00025, 0.0001, 0.2, 0, 0};
    const double wet[8] = {0.0005, 0.25, 0.001, 0.5, 0.101, 0, 0, 0.2};
    double seen[8];
    assert(physz_v1_wetness(cells, 9, seen, 8) == PHYSZ_OK);
    for (int i = 0; i < 8; i++) assert(fabs(seen[i] - wet[i]) < 1e-15);
    assert(physz_v1_wetness(cells, 8, seen, 8) == PHYSZ_STEP);
    const double drop[6] = {2, 9.81, 0.4, 0.08, 9, 5};
    double entry[72], want;
    assert(physz_v1_splash(drop, 6, entry, 71) == PHYSZ_SHORT_BUFFER);
    assert(physz_v1_splash(drop, 6, entry, 72) == PHYSZ_OK);
    assert(physz_v1_splash(drop, 5, entry, 72) == PHYSZ_PRESET);
    FILE *rows = fopen("benchmarks/fixtures/splash-v1.txt", "r");
    assert(rows);
    for (int i = 0; i < 72; i++) assert(fscanf(rows, "%lf", &want) == 1 && fabs(entry[i] - want) < 1e-9 * fmax(1, fabs(want)));
    fclose(rows);
    const double stone[9] = {0.12, 2650, 2.4, 1.2, 9.81, 3, 4, 16, 6};
    double fall[173];
    assert(physz_v1_plunge(stone, 9, fall, 172) == PHYSZ_SHORT_BUFFER);
    assert(physz_v1_plunge(stone, 9, fall, 173) == PHYSZ_OK);
    assert(physz_v1_plunge(stone, 8, fall, 173) == PHYSZ_PRESET);
    rows = fopen("benchmarks/fixtures/plunge-v1.txt", "r");
    assert(rows);
    for (int i = 0; i < 173; i++) assert(fscanf(rows, "%lf", &want) == 1 && fabs(fall[i] - want) < 1e-9 * fmax(1, fabs(want)));
    fclose(rows);
    double value[4], pose[11], same[11], height, depth;
    assert(physz_v1_material((const uint8_t *)"loose@1", 7, value, 4) == PHYSZ_OK && value[3] == 1400);
    assert(physz_v1_material((const uint8_t *)"loose@2", 7, value, 4) == PHYSZ_PRESET && value[3] == 1400);
    assert(physz_v1_material((const uint8_t *)"loose@1", 7, value, 3) == PHYSZ_SHORT_BUFFER);
    const double level[9] = {8, 0, 0.25, 0.125, 2, 0.5, 1, 0, 14};
    const double steep[9] = {8, 0, 0.25, 0.125, 2, 0.5, 1, 91, 14};
    const double launch[10] = {8, 0, 0.25, 0.125, 2, 0.5, 1, 1, 0, 14};
    PhysZHandle a = 0, b = 0;
    assert(physz_v1_shot_aim(steep, &a) == PHYSZ_PRESET && a == 0);
    assert(physz_v1_shot_aim(level, &a) == PHYSZ_OK && physz_v1_shot_create(launch, &b) == PHYSZ_OK);
    assert(physz_v1_shot_depth(a, 1400, &depth) == PHYSZ_OK);
    assert(physz_v1_shot_advance(a, 90, pose) == PHYSZ_OK && physz_v1_shot_advance(b, 90, same) == PHYSZ_OK);
    assert(!memcmp(pose, same, sizeof pose));
    assert(physz_v1_shot_center(a, depth, &height) == PHYSZ_OK);
    assert(height <= pose[1] + 0.5 && height > pose[1] + 0.5 - depth - 1e-12);
    assert(physz_v1_shot_center(a, NAN, &height) == PHYSZ_STEP);
    assert(physz_v1_shot_destroy(a) == PHYSZ_OK && physz_v1_shot_destroy(b) == PHYSZ_OK);
    assert(physz_v1_shot_center(a, depth, &height) == PHYSZ_INVALID_HANDLE);
}

int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "--mixed")) {
        double input[1620], expected;
        for (int i = 0; i < 80; i++) {
            unsigned len;
            assert(scanf("%u", &len) == 1 && len <= 1620 && len && len % 10 == 0);
            for (unsigned j = 0; j < len; j++) assert(scanf("%lf", &input[j]) == 1);
            assert(physz_v1_contact_step(input, len, 60, 65536) == PHYSZ_OK);
            for (unsigned j = 0; j < len; j++) {
                assert(scanf("%lf", &expected) == 1);
                assert(fabs(input[j] - expected) < 1e-10);
            }
        }
        return 0;
    }
    check_rows("benchmarks/fixtures/storage-world-v1.txt", 112);
    check_rows("benchmarks/fixtures/weather-v1.txt", 105);
    check_rows("benchmarks/fixtures/assess-v1.txt", 87);
    check_rows("benchmarks/fixtures/environment-v1.txt", 210);
    check_rows("benchmarks/fixtures/laws-v1.txt", 48);
    check_profiles();
    check_motion_split();
    check_motion_transfer();
    check_shot();
    check_supports();
    check_ledger();
    check_basin_transfer();
    check_region();
    check_basin_route();
    check_bag();
    check_manning();
    check_groundwater();
    check_slide();
    check_beds();
    check_lowered_bed();
    check_confluence();
    check_canopy();
    check_canopy_shares();
    check_stem();
    FILE *rows = fopen("benchmarks/fixtures/mass-v1.txt", "r");
    assert(rows);
    double v[12], out[5];
    int count = 0;
    while (fscanf(rows, "%lf", &v[0]) == 1) {
        for (int i = 1; i < 11; i++) assert(fscanf(rows, "%lf", &v[i]) == 1);
        out[0] = -1;
        int status = physz_v1_mass((uint32_t)v[0], v[1], v[2], v[3], (uint32_t)v[4], v[5], 1, out);
        if (v[6] == 0) assert(status == PHYSZ_PRESET && out[0] == -1);
        else {
            assert(status == PHYSZ_OK);
            for (int i = 0; i < 5; i++) assert(fabs(out[i] - v[i+6]) < 1e-12);
        }
        count++;
    }
    assert(feof(rows) && count >= 6);
    fclose(rows);
    assert(physz_v1_mass(1, 1, 0, 0, 1, 1, 1, NULL) == PHYSZ_POINTER);
    rows = fopen("benchmarks/fixtures/material-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fscanf(rows, "%lf", &v[0]) == 1) {
        for (int i = 1; i < 6; i++) assert(fscanf(rows, "%lf", &v[i]) == 1);
        assert(v[0] == 1 || v[0] == 2);
        int status = v[0] == 1 ? physz_v1_validate_sand(v[1],v[2],v[3],v[4])
                               : physz_v1_validate_padding(v[1],v[2]);
        assert(status == (v[5] ? PHYSZ_OK : PHYSZ_PRESET));
        count++;
    }
    assert(feof(rows) && count == 13);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/water-power-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fscanf(rows, "%lf", &v[0]) == 1) {
        for (int i = 1; i < 5; i++) assert(fscanf(rows, "%lf", &v[i]) == 1);
        out[0] = 12345;
        int status = physz_v1_water_net_watts(v[0], v[1], v[2], v[3], out);
        if (v[4] == -9999) assert(status == PHYSZ_PRESET && out[0] == 12345);
        else assert(status == PHYSZ_OK && out[0] == v[4]);
        count++;
    }
    assert(feof(rows) && count == 12);
    fclose(rows);
    assert(physz_v1_water_net_watts(1, 20, 0, 20, NULL) == PHYSZ_POINTER);
    rows = fopen("benchmarks/fixtures/thermal-entity-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fscanf(rows, "%lf", &v[0]) == 1) {
        for (int i = 1; i < 9; i++) assert(fscanf(rows, "%lf", &v[i]) == 1);
        out[0] = -1;
        int status = physz_v1_thermal_properties((uint32_t)v[0], v[1], (uint32_t)v[2], v[3], v[4], out);
        if (v[6] == 0) assert(status == PHYSZ_PRESET && out[0] == -1);
        else {
            assert(status == PHYSZ_OK && fabs(out[0]-v[5]) < 1e-12 && fabs(out[1]-v[6]) < 1e-12);
            PhysZHandle store=0;
            double first[5]={out[0],250,out[1],100,10}, pair[5];
            assert(physz_v1_motion_create(&store)==PHYSZ_OK);
            assert(physz_v1_motion_stage(store,NULL,0,1,NULL,0)==PHYSZ_OK);
            assert(physz_v1_motion_pairs(store,first,5,pair,5)==PHYSZ_OK);
            assert(fabs(pair[0]-v[7])<1e-10 && fabs(pair[1]-v[8])<1e-10);
            assert(physz_v1_motion_commit(store)==PHYSZ_OK);
            assert(physz_v1_motion_stage(store,NULL,0,1,NULL,0)==PHYSZ_OK);
            assert(physz_v1_motion_commit(store)==PHYSZ_STEP);
            assert(physz_v1_motion_pairs(store,NULL,0,pair,4)==PHYSZ_SHORT_BUFFER);
            assert(physz_v1_motion_commit(store)==PHYSZ_STEP);
            assert(physz_v1_motion_stage(store,NULL,0,1,NULL,0)==PHYSZ_OK);
            assert(physz_v1_motion_pairs(store,NULL,0,pair,5)==PHYSZ_OK);
            assert(physz_v1_thermal_pair(v[7],v[8],v[6],100,10,1,out)==PHYSZ_OK);
            assert(fabs(pair[0]-out[0])<1e-10 && fabs(pair[1]-out[1])<1e-10);
            assert(physz_v1_motion_destroy(store)==PHYSZ_OK);
            assert(physz_v1_thermal_pair(first[0], 250, first[2], 100, 10, 1, out) == PHYSZ_OK);
            assert(fabs(out[0]-v[7]) < 1e-10 && fabs(out[1]-v[8]) < 1e-10);
        }
        count++;
    }
    assert(feof(rows) && count >= 7);
    fclose(rows);
    out[0] = -1;
    assert(physz_v1_thermal_pair(300, 250, 100, 100, 10, 0, out) == PHYSZ_STEP && out[0] == -1);
    assert(physz_v1_thermal_pair(1000, 0, 1, 1e20, 100, 1, out) == PHYSZ_OK);
    assert(out[0] >= out[1] && fabs(out[0]-1e-17)<1e-30 && fabs(out[1]-1e-17)<1e-30);
    rows = fopen("benchmarks/fixtures/entity-providers-v1.txt","r");
    assert(rows);
    unsigned role, capabilities, providers;
    count = 0;
    while (fscanf(rows,"%u%u%u",&role,&capabilities,&providers)==3) {
        uint32_t mask = 99;
        int status = physz_v1_entity_providers(role,capabilities,&mask);
        if (providers==255) assert(status==PHYSZ_PRESET && mask==99);
        else assert(status==PHYSZ_OK && mask==providers);
        count++;
    }
    assert(feof(rows) && count==21);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/world-profile-v1.txt","r");
    assert(rows);
    char profile[65];
    int valid;
    double g;
    count = 0;
    while (fscanf(rows,"%64s%d%lf",profile,&valid,&g)==3) {
        double actual = 42;
        int status = physz_v1_profile_gravity((const uint8_t *)profile,(uint32_t)strlen(profile),&actual);
        assert(status == (valid ? PHYSZ_OK : PHYSZ_PRESET));
        assert(actual == (valid ? g : 42));
        count++;
    }
    assert(feof(rows) && count == 6);
    fclose(rows);
    const uint8_t exact[] = "earth-vacuum@1";
    g = 42;
    assert(physz_v1_profile_gravity(exact,sizeof exact,&g)==PHYSZ_PRESET && g==42);
    assert(physz_v1_profile_gravity(exact,0,&g)==PHYSZ_PRESET && g==42);
    assert(physz_v1_profile_gravity((const uint8_t *)profile,65,&g)==PHYSZ_PRESET && g==42);
    assert(physz_v1_profile_gravity(NULL,1,&g)==PHYSZ_POINTER && g==42);
    assert(physz_v1_profile_gravity(exact,sizeof exact-1,NULL)==PHYSZ_POINTER);
    // Match core/tests/flight.rs across the C ABI, including both rotated axes.
    for (uint32_t hz = 30; hz <= 240; hz *= 2) {
        const double h = sqrt(0.5);
        double a[13] = {1, 20000, -4, 3, 8, -2, h, 0, 0, h, 3, 4, 0};
        for (uint32_t tick = 1; tick <= 60 * hz; tick++) {
            assert(physz_v1_flight_step(a, -9.81, hz) == PHYSZ_OK);
            double t = (double)tick / hz, s = sin(5*t), c = cos(5*t);
            double x = a[6], y = a[7], z = a[8], w = a[9];
            double dx = a[0] - (1+3*t), dy = a[1] - (20000+8*t-4.905*t*t);
            assert(hypot(hypot(dx, dy), a[2]+4+2*t) < 1e-7);
            assert(fabs(a[4] - (8-9.81*t)) < 1e-8);
            assert(a[3]==3 && a[5]==-2 && a[10]==3 && a[11]==4 && a[12]==0);
            assert(fabs(x*x+y*y+z*z+w*w-1) < 1e-12);
            double xx = 1-2*(y*y+z*z)-(0.36+0.64*c), xy = 2*(x*y+z*w)-0.48*(1-c);
            double yx = 2*(x*y-z*w)-0.8*s, yy = 1-2*(x*x+z*z)+0.6*s;
            assert(hypot(hypot(xx, xy), 2*(x*z-y*w)+0.8*s) < 1e-10);
            assert(hypot(hypot(yx, yy), 2*(y*z+x*w)-c) < 1e-10);
        }
    }
    rows = fopen("benchmarks/fixtures/rest-v1.txt","r");
    assert(rows);
    {
        PhysZHandle h=0;
        assert(physz_v1_motion_create(&h)==PHYSZ_OK);
        double vx,spin,g;
        count=0;
        while(fscanf(rows,"%lf%lf%lf",&vx,&spin,&g)==3) {
            double data[56]={0},result[56];
            for(int i=9;i<56;i+=14) data[i]=1;
            data[45]=vx; data[53]=spin; data[55]=g;
            const unsigned rates[]={60,60,1,120};
            for(int i=0;i<4;i++){
                assert(physz_v1_motion_stage(h,i?NULL:data,i?0:56,rates[i],result,56)==PHYSZ_OK);
                assert(physz_v1_motion_commit(h)==PHYSZ_OK);
                assert(physz_v1_flight_batch(data,56,rates[i])==PHYSZ_OK);
                assert(memcmp(data,result,sizeof data)==0);
            }
            count++;
        }
        assert(count==7 && feof(rows));
        assert(physz_v1_motion_destroy(h)==PHYSZ_OK);
    }
    fclose(rows);
    rows = fopen("benchmarks/fixtures/flight-v1.txt", "r");
    assert(rows);
    count = 0;
    double row[26], state[13];
    while (fscanf(rows, "%lf", &row[0]) == 1) {
        for (int i = 1; i < 26; i++) assert(fscanf(rows, "%lf", &row[i]) == 1);
        for (int i = 0; i < 13; i++) state[i] = row[3+i];
        int status = physz_v1_flight_step(state, row[1], (uint32_t)row[0]);
        assert(status == (row[2] ? PHYSZ_OK : PHYSZ_STEP));
        double packed[28] = {[3]=1, [9]=1};
        for (int i=0;i<13;i++) packed[14+i]=row[3+i];
        packed[27]=row[1];
        PhysZHandle motion=0;
        double candidate[28]={999};
        assert(physz_v1_motion_create(&motion)==PHYSZ_OK);
        assert(physz_v1_motion_stage(motion,packed,28,(uint32_t)row[0],candidate,28)==status);
        assert(physz_v1_motion_commit(motion)==status);
        assert(physz_v1_motion_commit(motion)==PHYSZ_STEP);
        assert(physz_v1_flight_batch(packed,28,(uint32_t)row[0])==status);
        if(status==PHYSZ_OK){
            for(int k=0;k<28;k++)assert(candidate[k]==packed[k]);
            assert(physz_v1_motion_stage(motion,NULL,0,1,candidate,27)==PHYSZ_SHORT_BUFFER);
            assert(physz_v1_motion_stage(motion,NULL,0,1,candidate,28)==PHYSZ_OK);
            assert(candidate[0]==packed[0]+1);
            assert(physz_v1_motion_stage(motion,NULL,0,0,candidate,28)==PHYSZ_STEP);
            assert(physz_v1_motion_commit(motion)==PHYSZ_STEP);
            assert(physz_v1_motion_stage(motion,NULL,0,1,candidate,28)==PHYSZ_OK);
            assert(candidate[0]==packed[0]+1);
        }else assert(candidate[0]==999);
        assert(physz_v1_motion_destroy(motion)==PHYSZ_OK);
        assert(physz_v1_motion_commit(motion)==PHYSZ_INVALID_HANDLE);
        assert(packed[0]==(row[2]?1.0/row[0]:0));
        for (int i=0;i<13;i++) assert(packed[14+i]==state[i]);
        for (int i = 0; i < 13; i++) {
            if (row[2] && i < 10) assert(fabs(state[i]-row[16+i]) < 1e-12);
            else assert(state[i] == row[3+i]);
        }
        count++;
    }
    assert(feof(rows) && count >= 5);
    fclose(rows);
    assert(physz_v1_flight_step(NULL, 0, 1) == PHYSZ_POINTER);
    rows = fopen("benchmarks/fixtures/dispatch-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fscanf(rows, "%lf", &v[0]) == 1) {
        for (int i = 1; i < 7; i++) assert(fscanf(rows, "%lf", &v[i]) == 1);
        out[0] = -1;
        int status = physz_v1_dispatch((uint32_t)v[0], (uint32_t)v[1], v[2], v[3], out);
        if (v[4] < 0) assert(status == PHYSZ_STEP && out[0] == -1);
        else {
            assert(status == PHYSZ_OK);
            for (int i = 0; i < 3; i++) assert(fabs(out[i]-v[i+4]) < 1e-13);
        }
        count++;
    }
    assert(feof(rows) && count >= 8);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/schedule-v1.txt", "r");
    assert(rows);
    count = 0;
    unsigned n, expected;
    uint8_t graph[256*257];
    uint32_t order[256];
    while (fscanf(rows, "%u", &n) == 1) {
        assert(n && n <= 256);
        unsigned length = n*(n+1);
        for (unsigned i=0; i<length; i++) assert(fscanf(rows, "%hhu", &graph[i]) == 1);
        assert(fscanf(rows, "%u", &expected) == 1);
        order[0] = 999;
        assert(physz_v1_schedule(n,graph,length,order,n-1)==PHYSZ_SHORT_BUFFER);
        int status = physz_v1_schedule(n,graph,length,order,n);
        if (expected == 255 && n < 256) assert(status == PHYSZ_PRESET && order[0] == 999);
        else {
            assert(status == PHYSZ_OK && order[0] == expected);
            for (unsigned i=1; i<n; i++) assert(fscanf(rows, "%u", &expected)==1 && order[i]==expected);
        }
        count++;
    }
    assert(feof(rows) && count >= 6);
    fclose(rows);
    for (unsigned i=0; i<256*257; i++) graph[i]=0;
    for (unsigned i=0; i<255; i++) graph[i*257+i+2]=1;
    assert(physz_v1_schedule(256,graph,sizeof graph,order,256)==PHYSZ_OK);
    for (unsigned i=0; i<256; i++) assert(order[i]==255-i);
    uint32_t diag[259];
    assert(physz_v1_schedule_diagnose(256,graph,sizeof graph,diag,2)==PHYSZ_OK);
    assert(diag[0]==PHYSZ_SCHEDULE_VALID && diag[1]==0);
    const uint8_t phase[]={0,0,1, 1,0,0};
    assert(physz_v1_schedule_diagnose(2,phase,sizeof phase,diag,4)==PHYSZ_OK);
    assert(diag[0]==PHYSZ_SCHEDULE_PHASE && diag[1]==2 && diag[2]==0 && diag[3]==1);
    const uint8_t blocked[]={2,0,1,0, 1,0,0,1, 1,0,1,0};
    assert(physz_v1_schedule_diagnose(3,blocked,sizeof blocked,diag,5)==PHYSZ_OK);
    assert(diag[0]==PHYSZ_SCHEDULE_CYCLE && diag[1]==3 && diag[2]==1 && diag[3]==2 && diag[4]==1);
    const uint8_t bad[]={0,0,1, 1,2,0};
    memset(diag,0xff,sizeof diag);
    assert(physz_v1_schedule_diagnose(2,bad,sizeof bad,diag,5)==PHYSZ_PRESET);
    assert(physz_v1_schedule_diagnose(2,NULL,sizeof bad,diag,5)==PHYSZ_POINTER);
    assert(physz_v1_schedule_diagnose(2,phase,sizeof phase,NULL,5)==PHYSZ_POINTER);
    assert(physz_v1_schedule_diagnose(2,phase,5,diag,5)==PHYSZ_PRESET);
    graph[255*257+1]=1;
    assert(physz_v1_schedule_diagnose(256,graph,sizeof graph,diag,258)==PHYSZ_SHORT_BUFFER);
    for(unsigned i=0;i<259;i++) assert(diag[i]==UINT32_MAX);
    assert(physz_v1_schedule_diagnose(256,graph,sizeof graph,diag,259)==PHYSZ_OK);
    assert(diag[0]==PHYSZ_SCHEDULE_CYCLE && diag[1]==257);
    for(unsigned i=0;i<=256;i++) assert(diag[i+2]==i%256);
    assert(physz_v1_schedule(256,graph,sizeof graph,order,256)==PHYSZ_PRESET);
    for (unsigned i=0; i<256; i++) assert(order[i]==255-i);
    rows = fopen("benchmarks/fixtures/registry-v1.txt", "r");
    assert(rows);
    count = 0;
    char line[512];
    while (fgets(line, sizeof line, rows)) {
        uint32_t data[64], size = 0, written = 0;
        int used = 0;
        for (char *p = line; size < 64 && sscanf(p,"%u%n",&data[size],&used)==1; p+=used) size++;
        assert(size>=2 && data[1]<=size-2);
        uint32_t want = size-2-data[1];
        order[0] = 999;
        int status = physz_v1_registry_edit(data[0], data+2, data[1], order, 0, &written);
        assert(order[0]==999 && written==want);
        if (!want) assert(status==PHYSZ_PRESET);
        else {
            assert(status==PHYSZ_SHORT_BUFFER);
            assert(physz_v1_registry_edit(data[0],data+2,data[1],order,want,&written)==PHYSZ_OK);
            for (unsigned i=0;i<want;i++) assert(order[i]==data[2+data[1]+i]);
        }
        count++;
    }
    assert(feof(rows) && count>=11);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/motion-wake-v1.txt", "r");
    assert(rows);
    {
        unsigned hz,limit,n,expected,ok;
        unsigned cases=0;
        while(fscanf(rows,"%u%u%u%u%u",&hz,&limit,&n,&expected,&ok)==5){
            double input[16];
            uint32_t out[2]={99,99}, written=99;
            assert(n<=2 && expected<=1);
            for(unsigned i=0;i<n*8;i++) assert(fscanf(rows,"%lf",&input[i])==1);
            if(expected) {
                assert(physz_v1_sphere_motion_pairs(input,n*8,hz,limit,out,1,&written)==PHYSZ_SHORT_BUFFER);
                assert(written==2 && out[0]==99);
            }
            int status=physz_v1_sphere_motion_pairs(input,n*8,hz,limit,out,2,&written);
            if(!ok) assert(status==PHYSZ_STEP && written==99 && out[0]==99);
            else {
                assert(status==PHYSZ_OK && written==expected*2);
                for(unsigned i=0;i<written;i++){
                    uint32_t index;
                    assert(fscanf(rows,"%" SCNu32,&index)==1 && out[i]==index);
                }
            }
            cases++;
        }
        assert(feof(rows) && cases>=9);
    }
    fclose(rows);
    rows = fopen("benchmarks/fixtures/handoff-v1.txt", "r");
    assert(rows);
    count=0;
    while(fgets(line,sizeof line,rows)){
        uint32_t data[64], size=0, out[32]={99};
        int used=0;
        for(char *p=line;size<64 && sscanf(p,"%u%n",&data[size],&used)==1;p+=used) size++;
        assert(size>=2 && data[0]<=size-2);
        uint32_t want=size-2-data[0];
        assert(want<=32);
        if(want) {
            assert(physz_v1_route_regions(data+2,data[0],out,want-1)==PHYSZ_SHORT_BUFFER);
            assert(out[0]==99);
        }
        int status=physz_v1_route_regions(data+2,data[0],out,want);
        if(data[1]){
            assert(status==PHYSZ_OK);
            for(unsigned i=0;i<want;i++) assert(out[i]==data[2+data[0]+i]);
        } else assert(status==PHYSZ_STEP && out[0]==99);
        count++;
    }
    assert(feof(rows) && count>=11);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/wake-v1.txt", "r");
    assert(rows);
    unsigned wake_length, wake_valid;
    while (fscanf(rows,"%u%u",&wake_length,&wake_valid)==2) {
        uint32_t input[32], output[16]={99};
        assert(wake_length>0 && wake_length<=32);
        for(unsigned i=0;i<wake_length;i++) assert(fscanf(rows,"%" SCNu32,&input[i])==1);
        assert(input[0]<=16);
        if(wake_valid && input[0]) {
            assert(physz_v1_wake_regions(input,wake_length,output,input[0]-1)==PHYSZ_SHORT_BUFFER);
            assert(output[0]==99);
        }
        int result=physz_v1_wake_regions(input,wake_length,output,16);
        if(!wake_valid) assert(result==PHYSZ_STEP && output[0]==99);
        else {
            assert(result==PHYSZ_OK);
            for(unsigned i=0;i<input[0];i++){
                uint32_t expected;
                assert(fscanf(rows,"%" SCNu32,&expected)==1 && output[i]==expected);
            }
        }
    }
    assert(feof(rows));
    fclose(rows);
    rows = fopen("benchmarks/fixtures/contact-step-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fgets(line, sizeof line, rows)) {
        double data[64], input[64];
        unsigned size = 0;
        int used = 0;
        for (char *p=line; size<64 && sscanf(p,"%lf%n",&data[size],&used)==1; p+=used) size++;
        assert(size>3);
        unsigned len = data[2] ? (size-3)/2 : size-3;
        memcpy(input,data+3,len*sizeof(double));
        int status=physz_v1_contact_step(input,len,(uint32_t)data[0],(uint32_t)data[1]);
        assert(status==(data[2] ? PHYSZ_OK : PHYSZ_STEP));
        assert(!memcmp(input,data+3+(data[2]?len:0),len*sizeof(double)));
        double falling[64];
        memcpy(falling,data+3,len*sizeof(double));
        assert(physz_v1_contact_step_accelerated(falling,len,(uint32_t)data[0],(uint32_t)data[1],-2*data[0]*data[0])==status);
        if (data[2]) for (unsigned i=0;i<len;i+=10) {
            input[i+3]-=1;
            input[i+8]-=2*data[0];
        }
        for (unsigned i=0;i<len;i++) assert(falling[i]==input[i]);
        count++;
    }
    assert(feof(rows) && count==12);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/spatial-v1.txt", "r");
    assert(rows);
    count = 0;
    while (fgets(line, sizeof line, rows)) {
        double data[64];
        unsigned size = 0;
        int used = 0;
        for (char *p=line; size<64 && sscanf(p,"%lf%n",&data[size],&used)==1; p+=used) size++;
        assert(size>=3);
        uint32_t len = 4*(uint32_t)data[0], written=999, limit=(uint32_t)data[1];
        assert(size>=3+len);
        order[0]=999;
        int status=physz_v1_sphere_pairs(data+3,len,limit,order,256,&written);
        if (!data[2]) assert(status==PHYSZ_STEP && written==999 && order[0]==999);
        else {
            assert(status==PHYSZ_OK && written==size-3-len);
            for(unsigned i=0;i<written;i++) assert(order[i]==data[3+len+i]);
            if (written) assert(physz_v1_sphere_pairs(data+3,len,limit,NULL,0,&written)==PHYSZ_SHORT_BUFFER);
        }
        count++;
    }
    assert(feof(rows) && count>=7);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/cloth-project-v1.txt","r");
    assert(rows);
    unsigned n_proj, n_proj_out;
    count=0;
    while(fscanf(rows,"%u%u",&n_proj,&n_proj_out)==2){
        double input[21], output[11]={99}, expected;
        assert(n_proj<=21 && n_proj_out<=11);
        for(unsigned i=0;i<n_proj;i++) assert(fscanf(rows,"%lf",&input[i])==1);
        if(n_proj_out){
            assert(physz_v1_cloth_project(input,n_proj,output,n_proj_out-1)==PHYSZ_SHORT_BUFFER);
            assert(output[0]==99);
            assert(physz_v1_cloth_project(input,n_proj,output,n_proj_out)==PHYSZ_OK);
            for(unsigned i=0;i<n_proj_out;i++){
                assert(fscanf(rows,"%lf",&expected)==1);
                assert(output[i]==expected);
            }
        } else {
            assert(physz_v1_cloth_project(input,n_proj,output,11)==PHYSZ_STEP);
            assert(output[0]==99);
        }
        count++;
    }
    assert(feof(rows) && count==10);
    fclose(rows);
    rows=fopen("benchmarks/fixtures/cloth-correct-v1.txt","r");
    assert(rows);
    unsigned op,n_in,n_expected;
    count=0;
    while(fscanf(rows,"%u%u%u",&op,&n_in,&n_expected)==3){
        double input[17],output[6]={99},expected;
        assert(n_in<=17 && n_expected<=6 && op<=1);
        for(unsigned i=0;i<n_in;i++) assert(fscanf(rows,"%lf",&input[i])==1);
        PhysZStatus (*solve)(const double*,uint32_t,double*,uint32_t)=
            op ? physz_v1_cloth_velocity : physz_v1_cloth_reach;
        if(n_expected){
            assert(solve(input,n_in,output,n_expected-1)==PHYSZ_SHORT_BUFFER);
            assert(output[0]==99);
            assert(solve(input,n_in,output,n_expected)==PHYSZ_OK);
            for(unsigned i=0;i<n_expected;i++){
                assert(fscanf(rows,"%lf",&expected)==1);
                assert(fabs(output[i]-expected)<1e-12);
            }
        } else {
            assert(solve(input,n_in,output,6)==PHYSZ_STEP);
            assert(output[0]==99);
        }
        count++;
    }
    assert(feof(rows) && count==9);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/cloth-predict-v1.txt","r");
    assert(rows);
    for(int test=0;test<6;test++){
        double input[32],output[9]={99},expected;
        for(int i=0;i<32;i++) assert(fscanf(rows,"%lf",&input[i])==1);
        if(test<4){
            assert(physz_v1_cloth_predict(input,32,output,8)==PHYSZ_SHORT_BUFFER);
            assert(output[0]==99);
            assert(physz_v1_cloth_predict(input,32,output,9)==PHYSZ_OK);
            for(int i=0;i<9;i++){
                assert(fscanf(rows,"%lf",&expected)==1);
                assert(output[i]==expected);
            }
        } else {
            assert(physz_v1_cloth_predict(input,32,output,9)==PHYSZ_STEP);
            assert(output[0]==99);
        }
    }
    fclose(rows);
    rows = fopen("benchmarks/fixtures/cloth-mass-v1.txt","r");
    assert(rows);
    unsigned n_mass, n_out;
    count=0;
    while(fscanf(rows,"%u%u",&n_mass,&n_out)==2){
        double input[20], output[11]={99}, expected;
        assert(n_mass<=20 && n_out<=11);
        for(unsigned i=0;i<n_mass;i++) assert(fscanf(rows,"%lf",&input[i])==1);
        if(n_out){
            assert(physz_v1_cloth_mass(input,n_mass,output,n_out-1)==PHYSZ_SHORT_BUFFER);
            assert(output[0]==99);
            assert(physz_v1_cloth_mass(input,n_mass,output,n_out)==PHYSZ_OK);
            for(unsigned i=0;i<n_out;i++){
                assert(fscanf(rows,"%lf",&expected)==1);
                assert(output[i]==expected);
            }
        } else {
            assert(physz_v1_cloth_mass(input,n_mass,output,11)==PHYSZ_STEP);
            assert(output[0]==99);
        }
        count++;
    }
    assert(feof(rows) && count==8);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/cloth-faces-v1.txt","r");
    assert(rows);
    unsigned words, valid_faces;
    count=0;
    while(fscanf(rows,"%u%u",&words,&valid_faces)==2){
        uint32_t faces[7], ordered[6]={99}, expected;
        assert(words>0 && words<=7);
        for(unsigned i=0;i<words;i++) assert(fscanf(rows,"%" SCNu32,&faces[i])==1);
        if(valid_faces){
            assert(physz_v1_cloth_faces(faces,words,ordered,words-2)==PHYSZ_SHORT_BUFFER);
            assert(ordered[0]==99);
            assert(physz_v1_cloth_faces(faces,words,ordered,6)==PHYSZ_OK);
            for(unsigned i=0;i<words-1;i++){
                assert(fscanf(rows,"%" SCNu32,&expected)==1);
                assert(ordered[i]==expected);
            }
        } else {
            assert(physz_v1_cloth_faces(faces,words,ordered,6)==PHYSZ_STEP);
            assert(ordered[0]==99);
        }
        count++;
    }
    assert(feof(rows) && count==7);
    fclose(rows);
    {
        double mesh[33]={3,1,1,0,0,0,1,1,1,-1,.5,0,1,.5,0,0,2,0,-1,.5,0,1,.5,0,0,2,0,0,1,2,0,1,3};
        double xyz[9]={99};
        assert(physz_v1_cloth_endpoint_batch(mesh,33,xyz,9)==PHYSZ_STEP && xyz[0]==99);
        assert(physz_v1_cloth_endpoint_batch(mesh,30,xyz,8)==PHYSZ_SHORT_BUFFER && xyz[0]==99);
        assert(physz_v1_cloth_face_batch(mesh,30,xyz,9)==PHYSZ_OK);
        assert(xyz[1]==.5 && xyz[4]==.5);
        assert(physz_v1_cloth_endpoint_batch(mesh,30,xyz,9)==PHYSZ_OK);
        assert(xyz[1]==1 && xyz[4]==1 && xyz[7]==2);
    }
    rows = fopen("benchmarks/fixtures/face-sweep-v1.txt","r");
    assert(rows);
    count=0;
    double face[33], delta[9];
    while(fscanf(rows,"%lf",face)==1){
        for(int i=1;i<33;i++) assert(fscanf(rows,"%lf",&face[i])==1);
        delta[0]=999;
        int status=physz_v1_face_sweep(face,delta);
        if(!face[23]) assert(status==PHYSZ_STEP && delta[0]==999);
        else {
            assert(status==PHYSZ_OK);
            for(int i=0;i<9;i++) assert(fabs(delta[i]-face[24+i])<1e-12);
        }
        count++;
    }
    assert(feof(rows) && count==8);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/surface-depth-v1.txt", "r");
    assert(rows);
    count = 0;
    while(fscanf(rows,"%lf",&v[0])==1){
        for(int i=1;i<11;i++) assert(fscanf(rows,"%lf",&v[i])==1);
        out[0]=999;
        int status=physz_v1_surface_depth(v,10,out);
        if(v[10]<0) assert(status==PHYSZ_STEP && out[0]==999);
        else assert(status==PHYSZ_OK && fabs(out[0]-v[10])<1e-12);
        count++;
    }
    assert(feof(rows) && count==8);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/friction-v1.txt", "r");
    assert(rows);
    count = 0;
    while(fscanf(rows,"%lf",&v[0])==1){
        for(int i=1;i<11;i++) assert(fscanf(rows,"%lf",&v[i])==1);
        out[0]=999;
        int status=physz_v1_friction(v,out);
        if(!v[7]) assert(status==PHYSZ_STEP && out[0]==999);
        else {
            assert(status==PHYSZ_OK);
            for(int i=0;i<3;i++) assert(fabs(out[i]-v[8+i])<1e-12);
        }
        count++;
    }
    assert(feof(rows) && count==8);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/sweep-radius-v1.txt", "r");
    assert(rows);
    count = 0;
    while(fscanf(rows,"%lf",&v[0])==1){
        for(int i=1;i<12;i++) assert(fscanf(rows,"%lf",&v[i])==1);
        out[0]=999;
        int status=physz_v1_sweep_radius(v,out);
        if(!v[8]) assert(status==PHYSZ_STEP && out[0]==999);
        else {
            assert(status==PHYSZ_OK);
            for(int i=0;i<3;i++) assert(fabs(out[i]-v[9+i])<1e-12);
        }
        count++;
    }
    assert(feof(rows) && count==9);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/sweep-v1.txt", "r");
    assert(rows);
    count = 0;
    while(fscanf(rows,"%lf",&v[0])==1){
        for(int i=1;i<11;i++) assert(fscanf(rows,"%lf",&v[i])==1);
        out[0]=999;
        int status=physz_v1_sweep_sphere(v,out);
        if(!v[7]) assert(status==PHYSZ_STEP && out[0]==999);
        else {
            assert(status==PHYSZ_OK);
            for(int i=0;i<3;i++) assert(fabs(out[i]-v[8+i])<1e-12);
        }
        count++;
    }
    assert(feof(rows) && count>=6);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/observation-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double a,b,level,tolerance;
        int before,after,edge;
        assert(sscanf(line,"%lf%lf%lf%lf%d%d%d",&a,&b,&level,&tolerance,&before,&after,&edge)==7);
        assert(physz_v1_observed_elevation(a,level,tolerance)==before);
        assert(physz_v1_observed_elevation(b,level,tolerance)==after);
        assert(physz_v1_observed_transition(before,after)==edge);
        count++;
    }
    assert(feof(rows) && count>=11);
    fclose(rows);
    {
        double flux[]={1500,10,0,5,3000,10}, dose[3]={-1,-1,-1};
        assert(physz_v1_cloth_exposure(flux,6,dose,2)==PHYSZ_SHORT_BUFFER && dose[0]==-1);
        assert(physz_v1_cloth_exposure(flux,6,dose,3)==PHYSZ_OK);
        assert(dose[0]==15000 && dose[1]==15000 && dose[2]==45000);
        flux[5]=-1;
        assert(physz_v1_cloth_exposure(flux,6,dose,3)==PHYSZ_STEP && dose[2]==45000);
        double load[]={0.5,1,0.25,20,1,835360}, out[6], expected[]={0.25,0.25,0.25,0.75,100,0};
        assert(physz_v1_cloth_moisture(load,out)==PHYSZ_OK);
        for(int i=0;i<6;i++) assert(out[i]==expected[i]);
        load[4]=-1;
        assert(physz_v1_cloth_moisture(load,out)==PHYSZ_STEP && out[0]==0.25);
    }
    rows=fopen("benchmarks/fixtures/pressure-v1.txt","r");
    assert(rows);
    {
        double input[10],out[4]={999},expected;
        for(int i=0;i<10;i++) assert(fscanf(rows,"%lf",input+i)==1);
        assert(physz_v1_pressure(input,10,out,3)==PHYSZ_SHORT_BUFFER && out[0]==999);
        assert(physz_v1_pressure(input,9,out,4)==PHYSZ_STEP && out[0]==999);
        assert(physz_v1_pressure(input,6,out,2)==PHYSZ_OK);
        assert(fabs(out[0]+0.002)<1e-13 && fabs(out[1])<1e-13);
        double field[]={0.01,1e-6,3,4,2,0.5,-1,0,0,0,0};
        double pair[]={0.01,1e-6,5,1,0,0,5,-2,0,0};
        double periodic[]={6.283185307179586,6.283185307179586,0.25,0.01,1e-6,3,4,2,0.5,-1,0,0,0,0};
        double result[14]={999};
        assert(physz_v1_periodic_pressure(periodic,14,result,13)==PHYSZ_SHORT_BUFFER && result[0]==999);
        assert(physz_v1_periodic_pressure(periodic,14,result,14)==PHYSZ_OK);
        assert(result[12]>0 && fabs(result[13])<=0.5);
        double direct[12], mapped[12]={999};
        assert(physz_v1_spectral_pressure(field,11,mapped,11)==PHYSZ_SHORT_BUFFER && mapped[0]==999);
        assert(physz_v1_spectral_pressure(field,11,mapped,12)==PHYSZ_OK);
        assert(physz_v1_pressure_budget(pair,10,direct,12)==PHYSZ_OK);
        assert(!memcmp(mapped,direct,sizeof mapped));
        assert(!memcmp(result,direct,sizeof direct));
        double budget[12]={999};
        assert(physz_v1_pressure_budget(input,10,budget,11)==PHYSZ_SHORT_BUFFER && budget[0]==999);
        assert(physz_v1_pressure_budget(input,9,budget,12)==PHYSZ_STEP && budget[0]==999);
        assert(physz_v1_pressure_budget(input,10,budget,12)==PHYSZ_OK);
        assert(fabs(budget[4]-0.009810072)<1e-13);
        assert(fabs(budget[5])<1e-13 && fabs(budget[11])<1e-13);
        assert(physz_v1_pressure(input,10,out,4)==PHYSZ_OK);
        for(int i=0;i<4;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-13);
        }
    }
    fclose(rows);
    {
        double bins[]={1000,0.009,1,1,2,1}, spectrum[]={0,0,0,0};
        assert(physz_v1_rain_spectrum(bins,6,spectrum,3)==PHYSZ_SHORT_BUFFER);
        assert(physz_v1_rain_spectrum(bins,5,spectrum,4)==PHYSZ_STEP);
        for(int i=0;i<4;i++) assert(spectrum[i]==0);
        assert(physz_v1_rain_spectrum(bins,6,spectrum,4)==PHYSZ_OK);
        assert(fabs(spectrum[1]-12000000/acos(-1))<1e-8);
        assert(fabs(spectrum[2]-9*spectrum[0])<1e-12);
        assert(spectrum[3]>4.5*spectrum[0]*spectrum[0]);
        double rain[]={2,1000,0.001}, out[]={1,1,1,1};
        assert(physz_v1_still_rain(rain,3,out,3)==PHYSZ_SHORT_BUFFER);
        for(int i=0;i<4;i++) assert(out[i]==1);
        assert(physz_v1_still_rain(rain,3,out,4)==PHYSZ_OK);
        assert(fabs(out[0]-6.49)<0.13 && fabs(out[1]-750000/acos(-1))<1e-8);
        assert(out[2]==out[0] && out[3]==0.5*out[0]*out[0]);
    }
    rows=fopen("benchmarks/fixtures/arrivals-v1.txt","r");
    assert(rows);
    {
        double input[11],out[18],expected;
        for(int i=0;i<11;i++) assert(fscanf(rows,"%lf",input+i)==1);
        for(int i=0;i<18;i++) out[i]=999;
        assert(physz_v1_arrivals(input,11,out,17)==PHYSZ_SHORT_BUFFER);
        assert(physz_v1_arrivals(input,10,out,18)==PHYSZ_PRESET);
        double volume=input[9];
        input[9]=-1;
        assert(physz_v1_arrivals(input,11,out,18)==PHYSZ_STEP);
        for(int i=0;i<18;i++) assert(out[i]==999);
        input[9]=volume;
        assert(physz_v1_arrivals(input,11,out,18)==PHYSZ_OK);
        for(int i=0;i<18;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-14);
        }
    }
    fclose(rows);
    rows=fopen("benchmarks/fixtures/ripple-v1.txt","r");
    assert(rows);
    {
        double input[9],out[4]={999},expected;
        for(int i=0;i<9;i++) assert(fscanf(rows,"%lf",input+i)==1);
        assert(physz_v1_ripple(input,9,out,3)==PHYSZ_SHORT_BUFFER && out[0]==999);
        assert(physz_v1_ripple(input,8,out,4)==PHYSZ_PRESET && out[0]==999);
        assert(physz_v1_ripple(input,9,out,4)==PHYSZ_OK);
        for(int i=0;i<4;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-13);
        }
    }
    fclose(rows);
    rows=fopen("benchmarks/fixtures/field-v1.txt","r");
    assert(rows);
    {
        double input[16],out[4]={999},expected;
        for(int i=0;i<16;i++) assert(fscanf(rows,"%lf",input+i)==1);
        assert(physz_v1_field(input,16,out,3)==PHYSZ_SHORT_BUFFER && out[0]==999);
        assert(physz_v1_field(input,15,out,4)==PHYSZ_STEP && out[0]==999);
        assert(physz_v1_field(input,16,out,4)==PHYSZ_OK);
        double bands[]={613,1,0,0.25,2,2,7,1,input[6],0,3,1,0,8,1,0,1,2,0,0,0,0,1,0};
        double sum[6]={999};
        assert(physz_v1_field_spectrum(bands,24,sum,5)==PHYSZ_SHORT_BUFFER && sum[0]==999);
        assert(physz_v1_field_spectrum(bands,24,sum,6)==PHYSZ_OK);
        for(int i=0;i<2;i++) assert(sum[i]==out[i] && sum[i+4]==out[i+2]+2*sum[2]);
        double tile[10]={input[6],input[7],input[8],input[9],out[0],out[1],input[12],input[13],input[14],input[15]},values[2]={999};
        assert(physz_v1_field_sample(tile,9,values,2)==PHYSZ_STEP && values[0]==999);
        assert(physz_v1_field_sample(tile,10,values,2)==PHYSZ_OK);
        assert(values[0]==out[2] && values[1]==out[3]);
        for(int i=0;i<4;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-13);
        }
    }
    fclose(rows);
    rows=fopen("benchmarks/fixtures/waves-v1.txt","r");
    assert(rows);
    {
        double input[11],out[53]={999},expected;
        for(int i=0;i<11;i++) assert(fscanf(rows,"%lf",input+i)==1);
        assert(physz_v1_waves(input,11,out,52)==PHYSZ_SHORT_BUFFER && out[0]==999);
        assert(physz_v1_waves(input,10,out,53)==PHYSZ_STEP && out[0]==999);
        assert(physz_v1_waves(input,11,out,53)==PHYSZ_OK);
        for(int i=5;i<11;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-12);
        }
    }
    fclose(rows);
    rows=fopen("benchmarks/fixtures/erosion-v1.txt","r");
    assert(rows);
    for(int r=0;r<6;r++){
        double input[20],out[12]={999},expected;
        for(int i=0;i<20;i++)assert(fscanf(rows,"%lf",input+i)==1);
        assert(physz_v1_erosion(input,20,out,11)==PHYSZ_SHORT_BUFFER && out[0]==999);
        assert(physz_v1_erosion(input,20,out,12)==PHYSZ_OK);
        for(int i=7;i<12;i++){
            assert(fscanf(rows,"%lf",&expected)==1);
            assert(fabs(out[i]-expected)<1e-12);
        }
        input[2]=0;
        assert(physz_v1_erosion(input,20,out,12)==PHYSZ_STEP);
    }
    fclose(rows);
    rows=fopen("benchmarks/fixtures/runoff-v1.txt","r");
    assert(rows);
    count=0;
    while(fgets(line,sizeof line,rows)){
        double input[17],expected[3],out[10]={999};
        char *pos=line,*next;
        for(int i=0;i<17;i++){input[i]=strtod(pos,&next);assert(next!=pos);pos=next;}
        int status=physz_v1_runoff(input,17,out,10);
        if(sscanf(pos,"%lf%lf%lf",expected,expected+1,expected+2)==3){
            assert(status==PHYSZ_OK);
            assert(fabs(out[0]-expected[0])<1e-12 && fabs(out[5]-expected[1])<1e-12 && fabs(out[8]-expected[2])<1e-12);
        }else assert(status==PHYSZ_STEP && out[0]==999);
        count++;
    }
    assert(count==5);
    fclose(rows);
    rows=fopen("benchmarks/fixtures/soil-v1.txt","r");
    assert(rows);
    count=0;
    while(fgets(line,sizeof line,rows)){
        double input[10],expected[6],out[6]={999};
        char *pos=line,*next;
        for(int i=0;i<10;i++){input[i]=strtod(pos,&next); assert(next!=pos);pos=next;}
        int status=physz_v1_soil_step(input,out);
        if(sscanf(pos,"%lf%lf%lf%lf%lf%lf",expected,expected+1,expected+2,expected+3,expected+4,expected+5)==6){
            assert(status==PHYSZ_OK);
            for(int i=0;i<6;i++)assert(fabs(expected[i]-out[i])<1e-12);
        }else assert(status==PHYSZ_STEP && out[0]==999);
        count++;
    }
    assert(count==7);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/storage-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double v[10], out[2]={999,888};
        assert(sscanf(line,"%lf%lf%lf%lf%lf%lf%lf%lf%lf%lf",
            v,v+1,v+2,v+3,v+4,v+5,v+6,v+7,v+8,v+9)==10);
        int status=physz_v1_storage_balance(v,out);
        if(v[7]==0) assert(status==PHYSZ_STEP && out[0]==999 && out[1]==888);
        else assert(status==PHYSZ_OK && fabs(out[0]-v[8])<1e-12 && fabs(out[1]-v[9])<1e-12);
        count++;
    }
    assert(feof(rows) && count>=10);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/guided-bed-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double data[64], result[64]={999};
        unsigned size=0;
        int used=0;
        for(char *p=line;size<64 && sscanf(p,"%lf%n",&data[size],&used)==1;p+=used) size++;
        assert(size>0 && data[0]>=6 && data[0]<size);
        unsigned len=(unsigned)data[0], nout=len-2;
        assert(physz_v1_guided_bed(data+1,len,result,nout-1)==PHYSZ_SHORT_BUFFER && result[0]==999);
        int status=physz_v1_guided_bed(data+1,len,result,nout);
        if(size==len+1) assert(status==PHYSZ_STEP && result[0]==999);
        else {
            assert(status==PHYSZ_OK && size==len+1+nout);
            for(unsigned i=0;i<nout;i++) assert(fabs(result[i]-data[len+1+i])<1e-9);
        }
        count++;
    }
    assert(feof(rows) && count==11);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/solar-tick-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double data[64], result[6]={999,999,999,999,999,999};
        unsigned size=0;
        int used=0;
        for(char *p=line;size<64 && sscanf(p,"%lf%n",&data[size],&used)==1;p+=used) size++;
        assert(size==6 || size==12);
        double input[22]={1,1,0,0,100,110,data[2],0,data[3],500,data[4],0,0,1,2,0.25,50,2,1,0,0,64};
        double heights[2]={0,data[5]};
        assert(physz_v1_solar_tick(input,NULL,2,1,0,result)==PHYSZ_POINTER);
        assert(physz_v1_solar_tick(input,heights,2,1,2,result)==PHYSZ_PRESET);
        assert(physz_v1_solar_tick(input,heights,2,(uint32_t)data[0],(uint32_t)data[1],result)==(size==6 ? PHYSZ_STEP : PHYSZ_OK));
        for(int i=0;i<6;i++)
            assert(size==6 ? result[i]==999 : fabs(result[i]-data[6+i])<=1e-9);
        count++;
    }
    assert(count==7);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/slope-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double data[64], result[4]={999,999,999,999};
        unsigned size=0;
        int used=0;
        for(char *p=line;size<64 && sscanf(p,"%lf%n",&data[size],&used)==1;p+=used) size++;
        assert(size==10 || size==14);
        assert(physz_v1_slope_balance(NULL,result)==PHYSZ_POINTER);
        assert(physz_v1_slope_balance(data,NULL)==PHYSZ_POINTER);
        assert(physz_v1_slope_balance(data,result)==(size==10 ? PHYSZ_STEP : PHYSZ_OK));
        for(int i=0;i<4;i++)
            assert(size==10 ? result[i]==999 : fabs(result[i]-data[10+i])<=(i==3 ? 1e-12 : 1e-9));
        count++;
    }
    assert(count==6);
    fclose(rows);
    rows = fopen("benchmarks/fixtures/hydrostatic-v1.txt","r");
    assert(rows);
    count = 0;
    while(fgets(line,sizeof line,rows)){
        double data[64], result[64]={999};
        unsigned size=0;
        int used=0;
        for(char *p=line;size<64 && sscanf(p,"%lf%n",&data[size],&used)==1;p+=used) size++;
        assert(size>0 && data[0]>=6 && data[0]<size);
        unsigned len=(unsigned)data[0], nout=6+(len-6)/2;
        assert(physz_v1_hydrostatic(data+1,len,result,nout-1)==PHYSZ_SHORT_BUFFER && result[0]==999);
        int status=physz_v1_hydrostatic(data+1,len,result,nout);
        if(size==len+1) assert(status==PHYSZ_STEP && result[0]==999);
        else {
            assert(status==PHYSZ_OK && size==len+1+nout);
            for(unsigned i=0;i<nout;i++) assert(fabs(result[i]-data[len+1+i])<(i==4?1e-8:i>=5&&i%2?1e-7:1e-10));
        }
        count++;
    }
    assert(feof(rows) && count>=11);
    fclose(rows);
    PhysZHandle timeline=0;
    assert(physz_v1_timeline_create(&timeline)==PHYSZ_OK && timeline);
    rows=fopen("benchmarks/fixtures/timeline-v1.txt","r");
    assert(rows);
    count=0;
    while(fgets(line,sizeof line,rows)){
        unsigned long long fields[16];
        unsigned size=0;
        int used=0;
        for(char *p=line;size<16 && sscanf(p,"%llu%n",&fields[size],&used)==1;p+=used) size++;
        assert(size>=4);
        int status=fields[0]?physz_v1_timeline_commit(timeline,fields[1],(uint32_t)fields[2]):physz_v1_timeline_enqueue(timeline,fields[1]);
        assert(status==(fields[3]?PHYSZ_OK:PHYSZ_STEP));
        uint32_t written=999;
        assert(physz_v1_timeline_due(timeline,NULL,0,&written)==(size>4?PHYSZ_SHORT_BUFFER:PHYSZ_OK));
        assert(written==size-4);
        assert(physz_v1_timeline_due(timeline,order,256,&written)==PHYSZ_OK);
        for(unsigned i=0;i<written;i++) assert(order[i]==fields[i+4]);
        count++;
    }
    assert(feof(rows) && count>=13);
    fclose(rows);
    assert(physz_v1_timeline_destroy(timeline)==PHYSZ_OK);
    assert(physz_v1_timeline_enqueue(timeline,5)==PHYSZ_INVALID_HANDLE);
    rows=fopen("benchmarks/fixtures/replay-driver-v1.txt","r");
    assert(rows);
    count=0;
    unsigned ticks, verdict, first, calls;
    struct ReplayCheck test={0};
    while(fscanf(rows,"%u%u%u%u%u%u",&ticks,&test.mismatch,&test.fault,&verdict,&first,&calls)==6){
        test.calls=0;
        uint32_t actual=999;
        int status=physz_v1_replay_frames(ticks,&test,compare_frame,&actual);
        assert(status==(verdict==3?PHYSZ_LIMIT:verdict==2?PHYSZ_STEP:PHYSZ_OK));
        assert(actual==(verdict>=2?999:first) && calls==test.calls);
        count++;
    }
    assert(feof(rows) && count==9);
    fclose(rows);
    assert(physz_v1_replay_frames(1,&test,NULL,&first)==PHYSZ_POINTER);
    uint32_t abi = 0;
    assert(physz_negotiate(2, 3, &abi) == PHYSZ_VERSION && abi == 0);
    assert(physz_negotiate(1, 1, NULL) == PHYSZ_POINTER);
    assert(physz_negotiate(1, 2, &abi) == PHYSZ_OK && abi == PHYSZ_ABI_V1);
    pipeline_rows();
    contact_heat();
    forest();
    cloth_world("benchmarks/fixtures/cloth-world-v1.txt");
    cloth_world("benchmarks/fixtures/cloth-limbs-v1.txt");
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
