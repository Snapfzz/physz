//! Thread-affine native simulations. Only the C boundary handles raw pointers.
use physz_replay::world::ThermalWorld;
use std::cell::RefCell;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicU64, Ordering};

const ABI: u32 = 1;
#[repr(i32)]
#[derive(Debug)]
enum Error {
    Version = 1,
    Handle,
    Pointer,
    Short,
    Preset,
    Step,
    Internal,
    Limit,
}
type Result<T> = std::result::Result<T, Error>;
thread_local! {
    static SHOTS: RefCell<HashMap<u64, physz_replay::SphereFlight>> = RefCell::new(HashMap::new());
    static SUPPORTS: RefCell<HashMap<u64, physz_core::mechanics::Supports>> = RefCell::new(HashMap::new());
    static LEDGERS: RefCell<HashMap<u64, physz_core::ledger::PackedLedger>> = RefCell::new(HashMap::new());
    static BAGS: RefCell<HashMap<u64, physz_core::bag::Bag>> = RefCell::new(HashMap::new());
    static CLOTHS: RefCell<HashMap<u64, physz_thermal::cloth::Cloth>> = RefCell::new(HashMap::new());
    static MOTION:RefCell<HashMap<u64,physz_thermal::WorldState>>=RefCell::new(HashMap::new());
    static TIMELINES:RefCell<HashMap<u64,physz_core::timeline::Timeline>>=RefCell::new(HashMap::new());
    static PIPELINES:RefCell<HashMap<u64,physz_core::pipeline::Pipeline>>=RefCell::new(HashMap::new());
    static FORESTS: RefCell<HashMap<u64, physz_replay::forest::Forest>> = RefCell::new(HashMap::new());
    static WORLDS: RefCell<HashMap<u64, ThermalWorld>> = RefCell::new(HashMap::new());
}
// Only parked buffers cross threads. Live handles remain thread-local.
static TRANSFERS: std::sync::LazyLock<std::sync::Mutex<HashMap<u64, physz_thermal::WorldState>>> =
    std::sync::LazyLock::new(Default::default);

fn fresh_id() -> Result<u64> {
    NEXT.try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
        .map_err(|_| Error::Limit)
}

static NEXT: AtomicU64 = AtomicU64::new(1);

fn boundary(f: impl FnOnce() -> Result<()>) -> i32 {
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(Ok(())) => 0,
        Ok(Err(error)) => error as i32,
        Err(_) => Error::Internal as i32,
    }
}

fn forest<T>(id: u64, f: impl FnOnce(&mut physz_replay::forest::Forest) -> Result<T>) -> Result<T> {
    FORESTS.with_borrow_mut(|all| f(all.get_mut(&id).ok_or(Error::Handle)?))
}

fn check<T>(p: *const T) -> Result<()> {
    if p.is_null() || !p.is_aligned() {
        Err(Error::Pointer)
    } else {
        Ok(())
    }
}

// SAFETY: each exported name is unique in this library. C callers uphold the
// pointer validity and exclusivity contract in include/physz.h.
#[allow(unsafe_code)]
mod ffi {
    use super::*;

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_validate_sand(
        restitution: f64,
        friction: f64,
        rolling: f64,
        stopping: f64,
    ) -> i32 {
        if physz_core::projectile::valid_sand(restitution, friction, rolling, stopping) {
            0
        } else {
            Error::Preset as i32
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_validate_padding(spring: f64, damping: f64) -> i32 {
        if physz_core::bag::valid_padding(spring, damping) {
            0
        } else {
            Error::Preset as i32
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_create(
        words: *const i64,
        length: u32,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            check(words)?;
            check(out)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies length readable words.
            let data = unsafe { std::slice::from_raw_parts(words, length as usize) };
            let ledger = physz_core::ledger::PackedLedger::new(data).ok_or(Error::Preset)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            LEDGERS.with_borrow_mut(|all| all.insert(id, ledger));
            // SAFETY: caller provides a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_counts(id: u64, out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            LEDGERS.with_borrow(|all| {
                let counts = all.get(&id).ok_or(Error::Handle)?.counts();
                // SAFETY: caller provides ten writable words.
                unsafe { out.cast::<[u64; 10]>().write(counts) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_read(id: u64, parcel: i64, out: *mut i64) -> i32 {
        boundary(|| {
            check(out)?;
            LEDGERS.with_borrow(|all| {
                let row = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .read(parcel)
                    .ok_or(Error::Step)?;
                // SAFETY: caller provides sixteen writable words.
                unsafe { out.cast::<[i64; 16]>().write(row) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_basin(
        id: u64,
        parcel: i64,
        owner: i64,
        input: *const f64,
        length: u32,
        out: *mut i64,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies length readable doubles.
            let geometry = unsafe { std::slice::from_raw_parts(input, length as usize) };
            LEDGERS.with_borrow(|all| {
                let row = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .basin(parcel, owner, geometry)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies 22 writable words.
                unsafe { out.cast::<[i64; 22]>().write(row) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_pore_pressure(
        id: u64,
        ids: *const i64,
        geometry: *const f64,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(ids)?;
            check(geometry)?;
            check(out)?;
            // SAFETY: caller supplies two readable words and five doubles.
            let ids = unsafe { std::slice::from_raw_parts(ids, 2) };
            let geometry = unsafe { std::slice::from_raw_parts(geometry, 5) };
            LEDGERS.with_borrow(|all| {
                let pressure = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .pore_pressure(ids, geometry)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies one writable double.
                unsafe { out.write(pressure) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_manning(
        id: u64,
        ids: *const i64,
        geometry: *const f64,
        hz: u32,
        out: *mut i64,
    ) -> i32 {
        boundary(|| {
            check(ids)?;
            check(geometry)?;
            check(out)?;
            // SAFETY: caller supplies three readable words and three doubles.
            let ids = unsafe { std::slice::from_raw_parts(ids, 3) };
            let geometry = unsafe { std::slice::from_raw_parts(geometry, 3) };
            LEDGERS.with_borrow(|all| {
                let flow = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .manning(ids, geometry, hz)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies one writable word.
                unsafe { out.write(flow) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_route(
        id: u64,
        ids: *const i64,
        input: *const f64,
        length: u32,
        out: *mut i64,
    ) -> i32 {
        boundary(|| {
            check(ids)?;
            check(input)?;
            check(out)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies length readable doubles.
            let geometry = unsafe { std::slice::from_raw_parts(input, length as usize) };
            // SAFETY: caller supplies four readable identifiers.
            let ids = unsafe { std::slice::from_raw_parts(ids, 4) };
            LEDGERS.with_borrow(|all| {
                let row = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .route(ids, geometry)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies 44 writable words.
                unsafe { out.cast::<[i64; 44]>().write(row) };
                Ok(())
            })
        })
    }

    unsafe fn write_plan(
        rows: &[i64],
        out: *mut i64,
        capacity: u32,
        written: *mut u32,
    ) -> Result<()> {
        let required = u32::try_from(rows.len()).map_err(|_| Error::Limit)?;
        if capacity < required {
            // SAFETY: caller provides a writable size even for queries.
            unsafe { written.write(required) };
            return Err(Error::Short);
        }
        if required > 0 {
            check(out)?;
            // SAFETY: capacity covers every word and Rust owns the source.
            unsafe { out.copy_from_nonoverlapping(rows.as_ptr(), rows.len()) };
        }
        // SAFETY: caller provides one writable size.
        unsafe { written.write(required) };
        Ok(())
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_lowered_bed(
        id: u64,
        parcel: i64,
        bed_mm: i64,
        area: f64,
        density: f64,
        depth: f64,
        out: *mut i64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            LEDGERS.with_borrow(|all| {
                let bed = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .lowered_bed(parcel, bed_mm, area, density, depth)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies one writable elevation.
                unsafe { out.write(bed) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_detach(
        id: u64,
        ids: *const [i64; 4],
        factor: f64,
        out: *mut i64,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(ids)?;
            check(written)?;
            // SAFETY: caller supplies four readable identifiers.
            let ids = unsafe { ids.read() };
            LEDGERS.with_borrow(|all| {
                let row = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .detach(&ids, factor)
                    .ok_or(Error::Step)?;
                // SAFETY: written was checked and caller supplies capacity words.
                unsafe { write_plan(&row, out, capacity, written) }
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_slide(
        id: u64,
        ids: *const [i64; 3],
        plane: *const [f64; 4],
        hz: u32,
        out: *mut [i64; 24],
    ) -> i32 {
        boundary(|| {
            check(ids)?;
            check(plane)?;
            check(out)?;
            // SAFETY: caller supplies three identifiers and four plane parameters.
            let (ids, plane) = unsafe { (ids.read(), plane.read()) };
            LEDGERS.with_borrow(|all| {
                let row = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .slide(&ids, &plane, hz)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies 24 writable words.
                unsafe { out.write(row.try_into().map_err(|_| Error::Internal)?) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_canopy_stem(
        material: *const [f64; 4],
        impulse: *const [i64; 3],
        hz: u32,
        out: *mut [f64; 5],
    ) -> i32 {
        boundary(|| {
            check(material)?;
            check(impulse)?;
            check(out)?;
            let rate = std::num::NonZeroU32::new(hz).ok_or(Error::Step)?;
            // SAFETY: caller supplies four material parameters and three impulse components.
            let (wood, load) = unsafe { (material.read(), impulse.read()) };
            let result = physz_core::canopy::stem(&wood, &load, rate).ok_or(Error::Step)?;
            // SAFETY: caller supplies five writable doubles.
            unsafe { out.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_canopy_sway(
        state: *const [f64; 4],
        target: *const [f64; 2],
        height: f64,
        frequency: f64,
        damping: f64,
        hz: u32,
        out: *mut [f64; 4],
    ) -> i32 {
        boundary(|| {
            check(state)?;
            check(target)?;
            check(out)?;
            let rate = std::num::NonZeroU32::new(hz).ok_or(Error::Step)?;
            // SAFETY: caller supplies four state values and two equilibrium displacements.
            let (previous, equilibrium) = unsafe { (state.read(), target.read()) };
            let next =
                physz_core::canopy::sway(&previous, &equilibrium, height, frequency, damping, rate)
                    .ok_or(Error::Step)?;
            // SAFETY: caller supplies four writable doubles.
            unsafe { out.write(next) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_canopy_shares(
        trees: *const i64,
        length: u32,
        totals: *const [i64; 4],
        out: *mut i64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(trees)?;
            check(totals)?;
            if length == 0 || !length.is_multiple_of(3) {
                return Err(Error::Preset);
            }
            let required = (length / 3).checked_mul(5).ok_or(Error::Limit)?;
            if required as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            if capacity < required {
                return Err(Error::Short);
            }
            check(out)?;
            // SAFETY: caller supplies length input words and four totals.
            let trees = unsafe { std::slice::from_raw_parts(trees, length as usize) };
            let totals = unsafe { totals.read() };
            let shares = physz_core::canopy::refine(trees, &totals).ok_or(Error::Step)?;
            if shares.len() != required as usize {
                return Err(Error::Internal);
            }
            // SAFETY: capacity covers five words per tree.
            unsafe { out.copy_from_nonoverlapping(shares.as_ptr(), shares.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_canopy(
        id: u64,
        words: *const [i64; 16],
        hz: u32,
        density: f64,
        area: f64,
        crowns: *const f64,
        count: u32,
        out: *mut [i64; 140],
    ) -> i32 {
        boundary(|| {
            check(words)?;
            check(out)?;
            let crowns = if count == 0 {
                &[][..]
            } else {
                check(crowns)?;
                if count as usize > isize::MAX as usize / 8 {
                    return Err(Error::Limit);
                }
                // SAFETY: caller supplies count readable doubles.
                unsafe { std::slice::from_raw_parts(crowns, count as usize) }
            };
            // SAFETY: caller supplies sixteen readable words.
            let input = unsafe { words.read() };
            LEDGERS.with_borrow(|all| {
                let plan = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .moving_canopy(&input, hz, density, area, crowns)
                    .ok_or(Error::Step)?;
                // SAFETY: caller supplies eight diagnostics and six 22-word rows.
                unsafe { out.write(plan.try_into().map_err(|_| Error::Internal)?) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_catchment(
        id: u64,
        words: *const i64,
        length: u32,
        out: *mut i64,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(words)?;
            check(written)?;
            if length > 18 * 65536 {
                return Err(Error::Limit);
            }
            if length == 0 || !length.is_multiple_of(18) {
                return Err(Error::Preset);
            }
            // SAFETY: caller supplies length readable words.
            let input = unsafe { std::slice::from_raw_parts(words, length as usize) };
            LEDGERS.with_borrow(|all| {
                let rows = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .catchment(input)
                    .ok_or(Error::Step)?;
                // SAFETY: written was checked and caller supplies capacity words.
                unsafe { write_plan(&rows, out, capacity, written) }
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_regional(
        id: u64,
        config: *const i64,
        length: u32,
        samples: *const i64,
        count: u32,
        out: *mut i64,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(config)?;
            check(written)?;
            if length > 2 + 6 * 65536 || count > 15 * 65536 {
                return Err(Error::Limit);
            }
            // SAFETY: caller provides the bounded number of readable words.
            let config = unsafe { std::slice::from_raw_parts(config, length as usize) };
            let samples = if samples.is_null() && count == 0 {
                None
            } else {
                check(samples)?;
                // SAFETY: caller provides count readable words.
                Some(unsafe { std::slice::from_raw_parts(samples, count as usize) })
            };
            LEDGERS.with_borrow(|all| {
                let rows = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .regional(config, samples)
                    .ok_or(Error::Step)?;
                // SAFETY: written was checked and caller supplies capacity words.
                unsafe { write_plan(&rows, out, capacity, written) }
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ledger_commit(
        id: u64,
        words: *const i64,
        length: u32,
        out: *mut i64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(words)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            if length < 2 || !(length - 2).is_multiple_of(22) {
                return Err(Error::Preset);
            }
            let required = (length - 2) / 22 * 20;
            if capacity < required {
                return Err(Error::Short);
            }
            if required > 0 {
                check(out)?;
            }
            // SAFETY: caller supplies length readable words.
            let data = unsafe { std::slice::from_raw_parts(words, length as usize) };
            LEDGERS.with_borrow_mut(|all| {
                let result = all
                    .get_mut(&id)
                    .ok_or(Error::Handle)?
                    .commit(data)
                    .ok_or(Error::Step)?;
                if !result.is_empty() {
                    // SAFETY: capacity was checked before committing. Output is separate from Rust storage.
                    unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
                }
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_ledger_destroy(id: u64) -> i32 {
        boundary(|| LEDGERS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_create(input: *const [f64; 10], out: *mut u64) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller supplies ten readable doubles.
            let shot = physz_replay::SphereFlight::launch(unsafe { &*input })
                .map_err(|_| Error::Preset)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            SHOTS.with_borrow_mut(|all| all.insert(id, shot));
            // SAFETY: caller supplies a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_advance(
        id: u64,
        ticks: u32,
        out: *mut [f64; 11],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let pose = SHOTS.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .advance(ticks)
                    .map_err(|_| Error::Limit)
            })?;
            // SAFETY: caller supplies eleven writable doubles.
            unsafe { out.write(pose.try_into().map_err(|_| Error::Internal)?) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_depth(id: u64, stopping: f64, out: *mut f64) -> i32 {
        boundary(|| {
            check(out)?;
            let depth = SHOTS.with_borrow(|all| {
                all.get(&id)
                    .ok_or(Error::Handle)?
                    .sand_depth(stopping)
                    .map_err(|_| Error::Step)
            })?;
            // SAFETY: caller supplies one writable double.
            unsafe { out.write(depth) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_offset(
        id: u64,
        depth: f64,
        x: f64,
        z: f64,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let offset = SHOTS.with_borrow(|all| {
                all.get(&id)
                    .ok_or(Error::Handle)?
                    .sand_offset(depth, x, z)
                    .map_err(|_| Error::Preset)
            })?;
            // SAFETY: caller supplies one writable double.
            unsafe { out.write(offset) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_shot_destroy(id: u64) -> i32 {
        boundary(|| SHOTS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_bag_create(
        mass: f64,
        spring: f64,
        damping: f64,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let bag =
                physz_core::bag::Bag::new(mass, spring, damping).map_err(|_| Error::Preset)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            BAGS.with_borrow_mut(|all| all.insert(id, bag));
            // SAFETY: caller provides a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_bag_strike(id: u64, impulse: f64, height: f64, offset: f64) -> i32 {
        boundary(|| {
            BAGS.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .strike(impulse, height, offset)
                    .map_err(|_| Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_bag_advance(id: u64, ticks: u32, out: *mut f64) -> i32 {
        boundary(|| {
            check(out)?;
            BAGS.with_borrow_mut(|all| {
                let state = all
                    .get_mut(&id)
                    .ok_or(Error::Handle)?
                    .advance(ticks)
                    .ok_or(Error::Limit)?;
                // SAFETY: caller provides eight writable doubles.
                unsafe { out.cast::<[f64; 8]>().write(state) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_bag_displacement(
        id: u64,
        x: f64,
        y: f64,
        z: f64,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            BAGS.with_borrow(|all| {
                let dx = all
                    .get(&id)
                    .ok_or(Error::Handle)?
                    .displacement(x, y, z)
                    .ok_or(Error::Step)?;
                // SAFETY: caller provides a writable double.
                unsafe { out.write(dx) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_bag_destroy(id: u64) -> i32 {
        boundary(|| BAGS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_fabric(index: u32, out: *mut [f64; 7]) -> i32 {
        boundary(|| {
            check(out)?;
            let fabric = physz_thermal::cloth::FABRICS
                .get(index as usize)
                .ok_or(Error::Preset)?;
            // SAFETY: caller supplies seven writable doubles.
            unsafe { out.write(*fabric) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_create(
        input: *const f64,
        length: u32,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let cloth = physz_thermal::cloth::Cloth::decode(data).ok_or(Error::Preset)?;
            let id = fresh_id()?;
            CLOTHS.with_borrow_mut(|all| all.insert(id, cloth));
            // SAFETY: caller provides a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_stage(id: u64, input: *const f64, length: u32) -> i32 {
        boundary(|| {
            check(input)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            CLOTHS.with_borrow_mut(|all| {
                let cloth = all.get_mut(&id).ok_or(Error::Handle)?;
                cloth.stage(data).ok_or(Error::Preset)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_limbs(id: u64, rows: *const f64, count: u32) -> i32 {
        boundary(|| {
            if count > 64 {
                return Err(Error::Preset);
            }
            let data = if count == 0 {
                &[]
            } else {
                check(rows)?;
                // SAFETY: caller provides eight initialized doubles per limb.
                unsafe { std::slice::from_raw_parts(rows, 8 * count as usize) }
            };
            CLOTHS.with_borrow_mut(|all| {
                let cloth = all.get_mut(&id).ok_or(Error::Handle)?;
                cloth.limbs(data).ok_or(Error::Preset)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_cloth_step(id: u64, seconds: f64) -> i32 {
        boundary(|| {
            CLOTHS.with_borrow_mut(|all| {
                let cloth = all.get_mut(&id).ok_or(Error::Handle)?;
                cloth.step(seconds).ok_or(Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_read(
        id: u64,
        out: *mut f64,
        capacity: u32,
        summary: *mut [f64; 19],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            check(summary)?;
            CLOTHS.with_borrow(|all| {
                let cloth = all.get(&id).ok_or(Error::Handle)?;
                let positions = cloth.positions();
                if positions.len() > capacity as usize {
                    return Err(Error::Short);
                }
                // SAFETY: capacity covers positions, summary holds 19 doubles.
                unsafe {
                    out.copy_from_nonoverlapping(positions.as_ptr(), positions.len());
                    summary.write(cloth.summary());
                }
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_triangles(
        id: u64,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            CLOTHS.with_borrow(|all| {
                let cloth = all.get(&id).ok_or(Error::Handle)?;
                let ids: Vec<u32> = cloth.triangles().collect();
                if ids.len() > capacity as usize {
                    return Err(Error::Short);
                }
                // SAFETY: capacity covers every index.
                unsafe { out.copy_from_nonoverlapping(ids.as_ptr(), ids.len()) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_cloth_destroy(id: u64) -> i32 {
        boundary(|| CLOTHS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_create(out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            let id = fresh_id()?;
            MOTION.with_borrow_mut(|all| all.insert(id, Default::default()));
            // SAFETY: caller provides a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_split(
        id: u64,
        tick: u64,
        words: *const u32,
        length: u32,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            check(words)?;
            if length as usize > isize::MAX as usize / 4 {
                return Err(Error::Limit);
            }
            // SAFETY: caller provides length readable words.
            let plan = unsafe { std::slice::from_raw_parts(words, length as usize) };
            MOTION.with_borrow_mut(|live| {
                let source = live.get_mut(&id).ok_or(Error::Handle)?;
                let new_id = fresh_id()?;
                let moved = source.split(tick, plan).ok_or(Error::Step)?;
                live.insert(new_id, moved);
                // SAFETY: caller supplies a writable handle slot.
                unsafe { out.write(new_id) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_park(id: u64, tick: u64, out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            MOTION.with_borrow_mut(|live| {
                if !live.get(&id).ok_or(Error::Handle)?.at_boundary(tick) {
                    return Err(Error::Step);
                }
                let mut parked = TRANSFERS.lock().map_err(|_| Error::Internal)?;
                let token = fresh_id()?;
                parked.insert(token, live.remove(&id).ok_or(Error::Handle)?);
                // SAFETY: caller supplies a writable token slot.
                unsafe { out.write(token) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_resume(token: u64, tick: u64, out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            MOTION.with_borrow_mut(|live| {
                let mut parked = TRANSFERS.lock().map_err(|_| Error::Internal)?;
                if !parked.get(&token).ok_or(Error::Handle)?.at_boundary(tick) {
                    return Err(Error::Step);
                }
                let id = fresh_id()?;
                live.insert(id, parked.remove(&token).ok_or(Error::Handle)?);
                // SAFETY: caller supplies a writable handle slot.
                unsafe { out.write(id) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_motion_cancel(token: u64) -> i32 {
        boundary(|| {
            let state = TRANSFERS
                .lock()
                .map_err(|_| Error::Internal)?
                .remove(&token)
                .ok_or(Error::Handle)?;
            drop(state);
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_stage(
        id: u64,
        rows: *const f64,
        length: u32,
        hz: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: the exported function requires the same buffer contract.
        unsafe {
            stage_buffer(
                id,
                rows,
                length,
                hz,
                out,
                capacity,
                Some((std::ptr::null(), 0)),
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_stage_beds(
        id: u64,
        rows: *const f64,
        length: u32,
        hz: u32,
        beds: *const f64,
        count: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: the exported function requires the same buffer contract.
        unsafe { stage_buffer(id, rows, length, hz, out, capacity, Some((beds, count))) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_motion_pairs(
        id: u64,
        rows: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: the exported function requires the same buffer contract.
        unsafe { stage_buffer(id, rows, length, 0, out, capacity, None) }
    }

    unsafe fn stage_buffer(
        id: u64,
        rows: *const f64,
        length: u32,
        hz: u32,
        out: *mut f64,
        capacity: u32,
        beds: Option<(*const f64, u32)>,
    ) -> i32 {
        boundary(|| {
            MOTION.with_borrow_mut(|all| {
                let motion = all.get_mut(&id).ok_or(Error::Handle)?;
                let result = (|| {
                    let replacement = if rows.is_null() {
                        if length != 0 {
                            return Err(Error::Pointer);
                        }
                        None
                    } else {
                        check(rows)?;
                        if length as usize > isize::MAX as usize / 8 {
                            return Err(Error::Limit);
                        }
                        // SAFETY: caller provides length initialized doubles.
                        Some(unsafe { std::slice::from_raw_parts(rows, length as usize) })
                    };
                    let required = replacement.map_or_else(
                        || {
                            if beds.is_none() {
                                motion.pair_words()
                            } else {
                                motion.len_words()
                            }
                        },
                        |v| v.len(),
                    );
                    if required > capacity as usize {
                        return Err(Error::Short);
                    }
                    if required > 0 {
                        check(out)?;
                    }
                    let result = (if let Some((data, count)) = beds {
                        let contacts = if count == 0 {
                            &[][..]
                        } else {
                            check(data)?;
                            if count as usize > isize::MAX as usize / 8 {
                                return Err(Error::Limit);
                            }
                            // SAFETY: caller supplies count initialized doubles.
                            unsafe { std::slice::from_raw_parts(data, count as usize) }
                        };
                        motion.stage_beds(replacement, hz, contacts)
                    } else {
                        motion.stage_pairs(replacement)
                    })
                    .ok_or(Error::Step)?;
                    if !result.is_empty() {
                        // SAFETY: output capacity covers one result per input value.
                        unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
                    }
                    Ok(())
                })();
                if result.is_err() {
                    motion.discard();
                }
                result
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_motion_commit(id: u64) -> i32 {
        boundary(|| {
            MOTION.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .commit()
                    .then_some(())
                    .ok_or(Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_motion_destroy(id: u64) -> i32 {
        boundary(|| MOTION.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_replay_frames(
        ticks: u32,
        host: *mut std::ffi::c_void,
        frame: Option<unsafe extern "C" fn(*mut std::ffi::c_void, u32) -> i32>,
        first: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(first)?;
            let callback = frame.ok_or(Error::Pointer)?;
            let result = physz_core::timeline::replay_bounded(
                ticks,
                || Error::Limit,
                |tick| {
                    // SAFETY: synchronous callback and context stay live throughout replay.
                    match unsafe { callback(host, tick) } {
                        1 => Ok(true),
                        0 => Ok(false),
                        _ => Err(Error::Step),
                    }
                },
            )?;
            // SAFETY: caller supplies one writable result outside callback storage.
            unsafe { first.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_support_create(out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            SUPPORTS.with_borrow_mut(|all| all.insert(id, Default::default()));
            // SAFETY: caller supplies a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_support_connect(
        id: u64,
        a: u32,
        b: u32,
        threshold: f64,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let link = SUPPORTS.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .connect(a, b, threshold)
                    .map_err(|_| Error::Preset)
            })?;
            // SAFETY: caller supplies a writable link index.
            unsafe { out.write(link as u64) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_support_hit(
        id: u64,
        link: u64,
        x: f64,
        y: f64,
        z: f64,
        out: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let index = usize::try_from(link).map_err(|_| Error::Step)?;
            let event = SUPPORTS.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .apply_impulse(index, [x, y, z])
                    .map_err(|_| Error::Step)
            })?;
            // SAFETY: caller supplies a writable flag.
            unsafe { out.write(u32::from(event.is_some())) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_support_query(
        id: u64,
        body: u32,
        anchors: *const u32,
        count: u32,
        out: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let anchors = if count == 0 {
                &[]
            } else {
                if count > 65536 {
                    return Err(Error::Limit);
                }
                check(anchors)?;
                // SAFETY: caller supplies count readable anchor IDs.
                unsafe { std::slice::from_raw_parts(anchors, count as usize) }
            };
            let found = SUPPORTS.with_borrow(|all| {
                all.get(&id)
                    .ok_or(Error::Handle)
                    .map(|g| g.supported(body, anchors))
            })?;
            // SAFETY: caller supplies a writable flag.
            unsafe { out.write(u32::from(found)) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_support_destroy(id: u64) -> i32 {
        boundary(|| SUPPORTS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_timeline_create(out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            TIMELINES.with_borrow_mut(|all| all.insert(id, Default::default()));
            // SAFETY: caller supplies one writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_timeline_enqueue(id: u64, tick: u64) -> i32 {
        boundary(|| {
            TIMELINES.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .enqueue(tick)
                    .then_some(())
                    .ok_or(Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_timeline_due(
        id: u64,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            TIMELINES.with_borrow(|all| {
                let due = all.get(&id).ok_or(Error::Handle)?.due();
                check(written)?;
                // SAFETY: caller supplies a separate writable count.
                unsafe { written.write(due.len() as u32) };
                if (capacity as usize) < due.len() {
                    return Err(Error::Short);
                }
                if !due.is_empty() {
                    check(out)?;
                    // SAFETY: capacity covers the entire batch.
                    unsafe { out.copy_from_nonoverlapping(due.as_ptr(), due.len()) };
                }
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_timeline_commit(id: u64, tick: u64, count: u32) -> i32 {
        boundary(|| {
            TIMELINES.with_borrow_mut(|all| {
                all.get_mut(&id)
                    .ok_or(Error::Handle)?
                    .commit(tick, count)
                    .then_some(())
                    .ok_or(Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_timeline_destroy(id: u64) -> i32 {
        boundary(|| TIMELINES.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    fn pipeline(id: u64, f: impl FnOnce(&mut physz_core::pipeline::Pipeline) -> bool) -> i32 {
        boundary(|| {
            PIPELINES.with_borrow_mut(|all| {
                f(all.get_mut(&id).ok_or(Error::Handle)?)
                    .then_some(())
                    .ok_or(Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pipeline_create(
        count: u32,
        graph: *const u8,
        length: u32,
        out: *mut u64,
    ) -> i32 {
        boundary(|| {
            if !(1..=256).contains(&count) || length != count * (count + 1) {
                return Err(Error::Preset);
            }
            check(graph)?;
            check(out)?;
            // SAFETY: caller supplies length readable bytes. Length is bounded above.
            let rows = unsafe { std::slice::from_raw_parts(graph, length as usize) };
            let value = physz_core::pipeline::Pipeline::new(count as usize, rows)
                .map_err(|_| Error::Preset)?;
            let id = fresh_id()?;
            PIPELINES.with_borrow_mut(|all| all.insert(id, value));
            // SAFETY: caller supplies one writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_enqueue(id: u64, tick: u64) -> i32 {
        pipeline(id, |p| p.enqueue(tick))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pipeline_begin(
        id: u64,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            PIPELINES.with_borrow_mut(|all| {
                let p = all.get_mut(&id).ok_or(Error::Handle)?;
                check(written)?;
                let count = p.due().len();
                if (capacity as usize) < count {
                    // SAFETY: caller supplies a separate writable count.
                    unsafe { written.write(count as u32) };
                    return Err(Error::Short);
                }
                if count > 0 {
                    check(out)?;
                }
                if !p.begin() {
                    return Err(Error::Step);
                }
                // SAFETY: capacity covers the batch and the count is separate.
                unsafe {
                    written.write(count as u32);
                    if count > 0 {
                        out.copy_from_nonoverlapping(p.due().as_ptr(), count);
                    }
                }
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_emit(id: u64) -> i32 {
        pipeline(id, |p| p.emit())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_complete(id: u64, provider: u32) -> i32 {
        pipeline(id, |p| p.complete(provider))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_commit(id: u64) -> i32 {
        pipeline(id, |p| p.commit())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_abort(id: u64, retry: u32) -> i32 {
        pipeline(id, |p| retry <= 1 && p.abort(retry == 1))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pipeline_status(id: u64, out: *mut [u64; 4]) -> i32 {
        boundary(|| {
            PIPELINES.with_borrow(|all| {
                let status = all.get(&id).ok_or(Error::Handle)?.status();
                check(out)?;
                // SAFETY: caller supplies four writable words.
                unsafe { out.write(status) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_pipeline_destroy(id: u64) -> i32 {
        boundary(|| PIPELINES.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_observed_elevation(surface: f64, level: f64, tolerance: f64) -> i32 {
        physz_core::observation::elevation(surface, level, tolerance)
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_observed_transition(before: i32, after: i32) -> i32 {
        physz_core::observation::transition(before, after)
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_moisture(
        input: *const [f64; 6],
        out: *mut [f64; 6],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides six initialized doubles and six writable doubles.
            let data = unsafe { input.read() };
            let result = physz_thermal::cloth_moisture(data).ok_or(Error::Step)?;
            // SAFETY: only write after validation and a successful step.
            unsafe { out.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_storage_balance(
        input: *const [f64; 7],
        out: *mut [f64; 2],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides seven initialized doubles and two writable doubles.
            let data = unsafe { input.read() };
            let result = physz_core::storage::balance(data).ok_or(Error::Step)?;
            // SAFETY: only write after validation and a successful step.
            unsafe { out.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_soil_step(
        input: *const [f64; 10],
        out: *mut [f64; 6],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides ten initialized doubles and six writable doubles.
            let data = unsafe { input.read() };
            let result = physz_core::storage::soil(data).ok_or(Error::Step)?;
            // SAFETY: only write after validation and a successful step.
            unsafe { out.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_exposure(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length < 2 || length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let result = physz_thermal::cloth_exposure(data).ok_or(Error::Step)?;
            if result.len() > capacity as usize {
                return Err(Error::Short);
            }
            // SAFETY: capacity covers every output double.
            unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_project(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<9>(
                input,
                length,
                out,
                capacity,
                physz_core::spatial::cloth_project,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_predict(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::fabric::predict) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_reach(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<9>(
                input,
                length,
                out,
                capacity,
                physz_core::spatial::cloth_reach,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_runoff(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::storage::runoff) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_basin(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<9>(input, length, out, capacity, |v| {
                physz_core::storage::basin(v.try_into().ok()?).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_melt(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<5>(input, length, out, capacity, |v| {
                physz_core::storage::melt(v.try_into().ok()?).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_patch(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<13>(input, length, out, capacity, |v| {
                physz_core::storage::patch(v.try_into().ok()?).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_hillside(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<26>(input, length, out, capacity, physz_core::storage::hillside) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_landscape(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<37>(
                input,
                length,
                out,
                capacity,
                physz_core::environment::landscape,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forcing(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<10>(input, length, out, capacity, |row| {
                physz_core::environment::forcing(row.try_into().ok()?).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_wind_waves(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<12>(input, length, out, capacity, physz_core::waves::wind_waves) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_breeze(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<4>(input, length, out, capacity, physz_core::waves::breeze) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_flame(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::plume::flame) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_steam(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<8>(input, length, out, capacity, physz_core::plume::steam) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_hearth(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<7>(input, length, out, capacity, |row| {
                physz_core::plume::hearth(row).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_blaze(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<25>(input, length, out, capacity, physz_core::blaze::blaze) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_jet(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<20>(input, length, out, capacity, physz_core::jet::jet) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_rinse(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<12>(input, length, out, capacity, physz_core::jet::rinse) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_patter(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<7>(input, length, out, capacity, physz_core::splash::patter) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_haze(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<1>(input, length, out, capacity, physz_core::look::haze) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_gloss(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<4>(input, length, out, capacity, physz_core::look::gloss) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_incandescence(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<2>(
                input,
                length,
                out,
                capacity,
                physz_core::look::incandescence,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pour(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<3>(input, length, out, capacity, |row| {
                physz_core::storage::pour(row).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_drench(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<17>(input, length, out, capacity, |row| {
                physz_core::environment::drench(row).map(Vec::from)
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_wrinkles(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<28>(input, length, out, capacity, physz_core::fabric::wrinkles) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_wetness(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<6>(input, length, out, capacity, physz_core::storage::wetness) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_splash(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<6>(input, length, out, capacity, physz_core::splash::splash) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_plunge(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::splash::plunge) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_rainfall(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<2>(input, length, out, capacity, |v| {
                physz_core::weather::rainfall(v).ok()
            })
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_resolve_weather(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<2>(input, length, out, capacity, physz_core::weather::resolve) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_quantiles(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<3>(input, length, out, capacity, physz_core::weather::quantiles) }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_within(value: f64, low: f64, high: f64) -> i32 {
        physz_core::weather::within(value, low, high).map_or(-1, i32::from)
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_overtopping(
        input: *const f64,
        length: u32,
        out: *mut [u32; 2],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length < 1 || length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let verdict = physz_core::assess::overtopping(data).ok_or(Error::Step)?;
            // SAFETY: caller supplies two writable words.
            unsafe { out.write(verdict) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_sound(
        model: u32,
        yes: u32,
        no: u32,
        out: *mut [u32; 2],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let verdict = physz_core::assess::sound(model, yes, no).ok_or(Error::Preset)?;
            // SAFETY: caller supplies two writable words.
            unsafe { out.write(verdict) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_material(
        profile: *const u8,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(profile)?;
            check(out)?;
            if !(1..=64).contains(&length) {
                return Err(Error::Preset);
            }
            // SAFETY: the caller supplies length readable bytes, bounded above.
            let bytes = unsafe { std::slice::from_raw_parts(profile, length as usize) };
            let values = physz_core::material(bytes).ok_or(Error::Preset)?;
            if values.len() > capacity as usize {
                return Err(Error::Short);
            }
            // SAFETY: capacity covers every output double.
            unsafe { out.copy_from_nonoverlapping(values.as_ptr(), values.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_law(
        name: *const u8,
        letters: u32,
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(name)?;
            check(input)?;
            check(out)?;
            if !(1..=64).contains(&letters) || length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: the caller supplies readable bytes and doubles of these lengths.
            let (name, data) = unsafe {
                (
                    std::slice::from_raw_parts(name, letters as usize),
                    std::slice::from_raw_parts(input, length as usize),
                )
            };
            let values = physz_core::laws::law(name, data).ok_or(Error::Preset)?;
            if values.len() > capacity as usize {
                return Err(Error::Short);
            }
            // SAFETY: capacity covers every output double.
            unsafe { out.copy_from_nonoverlapping(values.as_ptr(), values.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_aim(input: *const [f64; 9], out: *mut u64) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller supplies nine readable doubles.
            let shot =
                physz_replay::SphereFlight::aim(unsafe { &*input }).map_err(|_| Error::Preset)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            SHOTS.with_borrow_mut(|all| all.insert(id, shot));
            // SAFETY: caller supplies a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_shot_center(id: u64, depth: f64, out: *mut f64) -> i32 {
        boundary(|| {
            check(out)?;
            let height = SHOTS.with_borrow(|all| {
                all.get(&id)
                    .ok_or(Error::Handle)?
                    .center(depth)
                    .map_err(|_| Error::Step)
            })?;
            // SAFETY: caller supplies one writable double.
            unsafe { out.write(height) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_erosion(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::storage::erosion) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_waves(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::waves::waves) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pressure(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<6>(input, length, out, capacity, physz_core::waves::pressure) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_pressure_budget(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<6>(
                input,
                length,
                out,
                capacity,
                physz_core::waves::pressure_budget,
            )
        }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_spectral_pressure(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<11>(
                input,
                length,
                out,
                capacity,
                physz_core::waves::spectral_pressure,
            )
        }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_periodic_pressure(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<14>(
                input,
                length,
                out,
                capacity,
                physz_core::waves::periodic_pressure,
            )
        }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_rain_spectrum(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<4>(
                input,
                length,
                out,
                capacity,
                physz_core::arrivals::rain_spectrum,
            )
        }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_still_rain(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<3>(
                input,
                length,
                out,
                capacity,
                physz_core::arrivals::still_rain,
            )
        }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_arrivals(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        unsafe { packed_buffer::<11>(input, length, out, capacity, physz_core::arrivals::arrivals) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_ripple(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::waves::ripple) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_field(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<12>(input, length, out, capacity, physz_core::field::field) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_field_spectrum(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<13>(input, length, out, capacity, physz_core::field::spectrum) }
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_field_sample(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<8>(input, length, out, capacity, physz_core::field::sample) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_velocity(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::fabric::velocity) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_mass(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe { packed_buffer::<9>(input, length, out, capacity, physz_core::mass::cloth_mass) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_face_batch(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<9>(
                input,
                length,
                out,
                capacity,
                physz_core::spatial::cloth_face_batch,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_endpoint_batch(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        // SAFETY: same buffer contract as the exported function.
        unsafe {
            packed_buffer::<9>(
                input,
                length,
                out,
                capacity,
                physz_core::spatial::cloth_endpoint_batch,
            )
        }
    }

    unsafe fn packed_buffer<const MIN: u32>(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
        solve: fn(&[f64]) -> Option<Vec<f64>>,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length < MIN || length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let result = solve(data).ok_or(Error::Step)?;
            if result.len() > capacity as usize {
                return Err(Error::Short);
            }
            // SAFETY: capacity covers every output double.
            unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_guided_bed(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length < 9 || length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            if capacity < length - 2 {
                return Err(Error::Short);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let result = physz_core::channel::guided_bed_v1(data).ok_or(Error::Step)?;
            if result.len() != length as usize - 2 {
                return Err(Error::Step);
            }
            // SAFETY: four totals replace the six header words.
            unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_hydrostatic(
        input: *const f64,
        length: u32,
        out: *mut f64,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length < 6
                || !(length - 6).is_multiple_of(4)
                || length as usize > isize::MAX as usize / 8
            {
                return Err(Error::Preset);
            }
            if capacity < 6 + (length - 6) / 2 {
                return Err(Error::Short);
            }
            // SAFETY: caller provides length initialized doubles.
            let data = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let result = physz_core::hydrostatic::solve(data).ok_or(Error::Step)?;
            // SAFETY: capacity covers six totals and two outputs per sphere.
            unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_sweep_sphere(
        input: *const [f64; 7],
        out: *mut [f64; 3],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides seven initialized input doubles.
            let [x, y, z, u, v, w, r] = unsafe { input.read() };
            let correction =
                physz_core::spatial::sweep([x, y, z], [u, v, w], r).ok_or(Error::Step)?;
            // SAFETY: caller provides three writable doubles.
            unsafe { out.write(correction) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_surface_depth(
        input: *const f64,
        length: u32,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Preset);
            }
            // SAFETY: caller provides length initialized doubles.
            let row = unsafe { std::slice::from_raw_parts(input, length as usize) };
            let depth = physz_core::spatial::surface_depth(row).ok_or(Error::Step)?;
            // SAFETY: caller provides one writable double.
            unsafe { out.write(depth) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_face_sweep(
        input: *const [f64; 23],
        out: *mut [f64; 9],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides 23 initialized input doubles.
            let row = unsafe { input.read() };
            let correction = physz_core::spatial::face_sweep(row).ok_or(Error::Step)?;
            // SAFETY: caller provides nine writable doubles.
            unsafe { out.write(correction) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_friction(input: *const [f64; 7], out: *mut [f64; 3]) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides seven initialized input doubles.
            let row = unsafe { input.read() };
            let correction = physz_core::spatial::friction(row).ok_or(Error::Step)?;
            // SAFETY: caller provides three writable doubles.
            unsafe { out.write(correction) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_solar_tick(
        input: *const [f64; 22],
        heights: *const f64,
        count: u32,
        hz: u32,
        automatic: u32,
        out: *mut [f64; 6],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(heights)?;
            check(out)?;
            if automatic > 1 {
                return Err(Error::Preset);
            }
            if count as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies 22 parameters and count readable heights.
            let row = unsafe { input.read() };
            let terrain = unsafe { std::slice::from_raw_parts(heights, count as usize) };
            let energy = physz_core::solar::tick(&row, terrain, hz, automatic == 1)
                .map_err(|_| Error::Step)?;
            // SAFETY: caller supplies six writable doubles.
            unsafe { out.write(energy) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_slope_balance(
        input: *const [f64; 10],
        out: *mut [f64; 4],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides ten initialized input doubles.
            let row = unsafe { input.read() };
            let result = physz_core::slope::balance(row).ok_or(Error::Step)?;
            // SAFETY: caller provides four writable doubles.
            unsafe { out.write(result) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_sweep_radius(
        input: *const [f64; 8],
        out: *mut [f64; 3],
    ) -> i32 {
        boundary(|| {
            check(input)?;
            check(out)?;
            // SAFETY: caller provides eight initialized input doubles.
            let row = unsafe { input.read() };
            let correction = physz_core::spatial::sweep_radius(row).ok_or(Error::Step)?;
            // SAFETY: caller provides three writable doubles.
            unsafe { out.write(correction) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_cloth_faces(
        data: *const u32,
        length: u32,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        // SAFETY: both queries use the same word buffer contract.
        unsafe {
            region_query(
                data,
                length,
                out,
                capacity,
                physz_core::spatial::cloth_faces,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_wake_regions(
        data: *const u32,
        length: u32,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        // SAFETY: both queries use the same word buffer contract.
        unsafe {
            region_query(
                data,
                length,
                out,
                capacity,
                physz_core::spatial::wake_regions,
            )
        }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_route_regions(
        data: *const u32,
        length: u32,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        // SAFETY: both queries use the same word buffer contract.
        unsafe {
            region_query(
                data,
                length,
                out,
                capacity,
                physz_core::spatial::route_regions,
            )
        }
    }

    unsafe fn region_query(
        data: *const u32,
        length: u32,
        out: *mut u32,
        capacity: u32,
        query: fn(&[u32]) -> Option<Vec<u32>>,
    ) -> i32 {
        boundary(|| {
            check(data)?;
            if length as usize > isize::MAX as usize / 4 {
                return Err(Error::Limit);
            }
            // SAFETY: the caller supplies length readable words.
            let input = unsafe { std::slice::from_raw_parts(data, length as usize) };
            let plan = query(input).ok_or(Error::Step)?;
            if (capacity as usize) < plan.len() {
                return Err(Error::Short);
            }
            if !plan.is_empty() {
                check(out)?;
                // SAFETY: the caller supplies capacity writable words.
                unsafe { out.copy_from_nonoverlapping(plan.as_ptr(), plan.len()) };
            }
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_sphere_pairs(
        data: *const f64,
        length: u32,
        limit: u32,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        // SAFETY: both entry points have the same buffer contract.
        unsafe { pair_query(data, length, limit, out, capacity, written, None) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_sphere_motion_pairs(
        data: *const f64,
        length: u32,
        hz: u32,
        limit: u32,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        // SAFETY: both entry points have the same buffer contract.
        unsafe { pair_query(data, length, limit, out, capacity, written, Some(hz)) }
    }

    unsafe fn pair_query(
        data: *const f64,
        length: u32,
        limit: u32,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
        rate: Option<u32>,
    ) -> i32 {
        boundary(|| {
            check(written)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            let rows = if length == 0 {
                &[][..]
            } else {
                check(data)?;
                // SAFETY: caller supplies length readable doubles.
                unsafe { std::slice::from_raw_parts(data, length as usize) }
            };
            let pairs = match rate {
                Some(hz) => physz_core::spatial::motion_pairs(rows, hz, limit),
                None => physz_core::spatial::overlaps(rows, limit),
            }
            .ok_or(Error::Step)?;
            // SAFETY: caller supplies one separate writable count.
            unsafe { written.write(pairs.len() as u32) };
            if (capacity as usize) < pairs.len() {
                return Err(Error::Short);
            }
            if !pairs.is_empty() {
                check(out)?;
                // SAFETY: caller supplies capacity writable indices.
                unsafe { out.copy_from_nonoverlapping(pairs.as_ptr(), pairs.len()) };
            }
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_contact_step(
        data: *mut f64,
        length: u32,
        hz: u32,
        limit: u32,
    ) -> i32 {
        // SAFETY: same caller buffer contract.
        unsafe { physz_v1_contact_step_accelerated(data, length, hz, limit, 0.) }
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_contact_step_accelerated(
        data: *mut f64,
        length: u32,
        hz: u32,
        limit: u32,
        acceleration_y: f64,
    ) -> i32 {
        boundary(|| {
            check(data)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies length initialized, exclusively writable doubles.
            let rows = unsafe { std::slice::from_raw_parts_mut(data, length as usize) };
            physz_core::spatial::ContactExchange::step_rows_accelerated(
                rows,
                hz,
                limit,
                acceleration_y,
            )
            .ok_or(Error::Step)
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_flight_batch(data: *mut f64, length: u32, hz: u32) -> i32 {
        boundary(|| {
            check(data)?;
            if length as usize > isize::MAX as usize / 8 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies length initialized, exclusively writable doubles.
            let rows = unsafe { std::slice::from_raw_parts_mut(data, length as usize) };
            physz_core::flight::batch(rows, hz).ok_or(Error::Step)
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_registry_edit(
        serial: u32,
        words: *const u32,
        length: u32,
        out: *mut u32,
        capacity: u32,
        written: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(written)?;
            if !(length as usize).is_multiple_of(4) || length as usize > isize::MAX as usize / 4 {
                return Err(Error::Preset);
            }
            let input = if length == 0 {
                &[][..]
            } else {
                check(words)?;
                // SAFETY: the caller supplies length readable words.
                unsafe { std::slice::from_raw_parts(words, length as usize) }
            };
            let result = physz_core::registry::transact(serial, input).ok_or(Error::Preset)?;
            // SAFETY: caller supplies one writable length, separate from both buffers.
            unsafe { written.write(result.len() as u32) };
            if (capacity as usize) < result.len() {
                return Err(Error::Short);
            }
            check(out)?;
            // SAFETY: capacity covers the entire result, separate from Rust storage.
            unsafe { out.copy_from_nonoverlapping(result.as_ptr(), result.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_dispatch(
        hz: u32,
        limit: u32,
        fraction: f64,
        seconds: f64,
        out: *mut [f64; 3],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let next = physz_core::clock::plan(hz, limit, fraction, seconds).ok_or(Error::Step)?;
            // SAFETY: caller provides three writable doubles.
            unsafe { out.write(next) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_schedule(
        count: u32,
        graph: *const u8,
        length: u32,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        boundary(|| {
            if !(1..=256).contains(&count) || length != count * (count + 1) {
                return Err(Error::Preset);
            }
            if capacity < count {
                return Err(Error::Short);
            }
            check(graph)?;
            check(out)?;
            // SAFETY: caller supplies length readable bytes. Length is bounded above.
            let rows = unsafe { std::slice::from_raw_parts(graph, length as usize) };
            let plan = physz_core::modules::schedule(count as usize, rows).ok_or(Error::Preset)?;
            // SAFETY: the output holds at least count indices and cannot alias plan.
            unsafe { out.copy_from_nonoverlapping(plan.as_ptr(), plan.len()) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_schedule_diagnose(
        count: u32,
        graph: *const u8,
        length: u32,
        out: *mut u32,
        capacity: u32,
    ) -> i32 {
        use physz_core::modules::{ScheduleError, inspect_schedule};
        boundary(|| {
            if !(1..=256).contains(&count) || length != count * (count + 1) {
                return Err(Error::Preset);
            }
            check(graph)?;
            check(out)?;
            // SAFETY: the caller supplies length readable bytes, bounded above.
            let rows = unsafe { std::slice::from_raw_parts(graph, length as usize) };
            let result = inspect_schedule(count as usize, rows);
            let (kind, path): (u32, &[u32]) = match &result {
                Ok(_) => (0, &[]),
                Err(ScheduleError::Phase(edge)) => (1, edge),
                Err(ScheduleError::Cycle(path)) => (2, path),
                Err(_) => return Err(Error::Preset),
            };
            if (capacity as usize) < path.len() + 2 {
                return Err(Error::Short);
            }
            // SAFETY: the caller supplies capacity writable words, checked above.
            unsafe {
                out.write(kind);
                out.add(1).write(path.len() as u32);
                out.add(2)
                    .copy_from_nonoverlapping(path.as_ptr(), path.len());
            }
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_entity_providers(
        role: u32,
        capabilities: u32,
        out: *mut u32,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let mask =
                physz_core::registry::entity_providers(role, capabilities).ok_or(Error::Preset)?;
            // SAFETY: caller supplies one writable provider mask.
            unsafe { out.write(mask) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_profile_gravity(
        profile: *const u8,
        length: u32,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(profile)?;
            check(out)?;
            if !(1..=64).contains(&length) {
                return Err(Error::Preset);
            }
            // SAFETY: the caller supplies length readable bytes, bounded above.
            let bytes = unsafe { std::slice::from_raw_parts(profile, length as usize) };
            let gravity = physz_core::profile_gravity(bytes).ok_or(Error::Preset)?;
            // SAFETY: caller supplies one writable double.
            unsafe { out.write(gravity) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_flight_step(
        state: *mut [f64; 13],
        acceleration: f64,
        hz: u32,
    ) -> i32 {
        boundary(|| {
            check(state)?;
            // SAFETY: caller provides thirteen initialized, writable doubles.
            let input = unsafe { state.read() };
            let next = physz_core::flight::step(input, acceleration, hz).ok_or(Error::Step)?;
            // SAFETY: the same exclusive buffer remains valid for this call.
            unsafe { state.write(next) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_water_net_watts(
        kg: f64,
        celsius: f64,
        watts: f64,
        air: f64,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let net =
                physz_replay::water_net_watts(kg, celsius, watts, air).ok_or(Error::Preset)?;
            // SAFETY: caller provides one writable double.
            unsafe { out.write(net) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_thermal_properties(
        unit: u32,
        t: f64,
        source: u32,
        value: f64,
        mass: f64,
        out: *mut [f64; 2],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let props = physz_thermal::properties(unit, t, source, value, mass)
                .map_err(|_| Error::Preset)?;
            // SAFETY: caller provides two writable doubles.
            unsafe { out.write(props) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_thermal_pair(
        a: f64,
        b: f64,
        ca: f64,
        cb: f64,
        g: f64,
        hz: u32,
        out: *mut [f64; 2],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            let hz = std::num::NonZeroU32::new(hz).ok_or(Error::Step)?;
            let next = physz_thermal::step_pair([a, b], [ca, cb], g, hz).ok_or(Error::Step)?;
            // SAFETY: caller provides two writable doubles.
            unsafe { out.write(next) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_mass(
        shape: u32,
        x: f64,
        y: f64,
        z: f64,
        source: u32,
        value: f64,
        spin: u32,
        out: *mut [f64; 5],
    ) -> i32 {
        boundary(|| {
            check(out)?;
            if spin > 1 {
                return Err(Error::Preset);
            }
            let props = physz_core::mass::properties(shape, [x, y, z], source, value, spin == 1)
                .map_err(|_| Error::Preset)?;
            // SAFETY: caller provides five writable doubles.
            unsafe { out.write(props) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_negotiate(min: u32, max: u32, out: *mut u32) -> i32 {
        boundary(|| {
            if !(min..=max).contains(&ABI) {
                return Err(Error::Version);
            }
            check(out)?;
            // SAFETY: caller provides one writable u32.
            unsafe { out.write(ABI) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_create(data: *const u8, len: u32, out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            check(data)?;
            if len > 4194304 {
                return Err(Error::Limit);
            }
            // SAFETY: caller guarantees len readable bytes for this call.
            let bytes = unsafe { std::slice::from_raw_parts(data, len as usize) };
            let json = std::str::from_utf8(bytes).map_err(|_| Error::Preset)?;
            let world = ThermalWorld::create(json, 0).map_err(|_| Error::Preset)?;
            let id = NEXT
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |x| x.checked_add(1))
                .map_err(|_| Error::Limit)?;
            WORLDS.with_borrow_mut(|worlds| worlds.insert(id, world));
            // SAFETY: caller provides a separate writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_step(id: u64) -> i32 {
        boundary(|| {
            WORLDS.with_borrow_mut(|worlds| {
                worlds
                    .get_mut(&id)
                    .ok_or(Error::Handle)?
                    .step()
                    .map_err(|_| Error::Step)
            })
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_read(
        id: u64,
        values: *mut f64,
        capacity: u32,
        required: *mut u32,
        tick: *mut u64,
    ) -> i32 {
        boundary(|| {
            WORLDS.with_borrow(|worlds| {
                let world = worlds.get(&id).ok_or(Error::Handle)?;
                check(required)?;
                let (index, snapshot) = world.snapshot();
                let count = u32::try_from(snapshot.len()).map_err(|_| Error::Limit)?;
                // SAFETY: required points to one writable u32, including size queries.
                unsafe { required.write(count) };
                if capacity < count {
                    return Err(Error::Short);
                }
                check(tick)?;
                if count > 0 {
                    check(values)?;
                    // SAFETY: capacity covers the snapshot and the host owns the output.
                    unsafe { values.copy_from_nonoverlapping(snapshot.as_ptr(), snapshot.len()) };
                }
                // SAFETY: tick points to one writable u64.
                unsafe { tick.write(index) };
                Ok(())
            })
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_destroy(id: u64) -> i32 {
        boundary(|| {
            WORLDS.with_borrow_mut(|worlds| worlds.remove(&id).ok_or(Error::Handle).map(drop))
        })
    }

    /// # Safety
    /// `text` ends with a NUL and lives as long as the call.
    unsafe fn name<'a>(text: *const std::ffi::c_char) -> Result<&'a str> {
        check(text)?;
        // SAFETY: the caller supplies a string that ends with a NUL.
        unsafe { std::ffi::CStr::from_ptr(text) }
            .to_str()
            .map_err(|_| Error::Preset)
    }

    /// Copy a row out, or only say how long it is.
    ///
    /// # Safety
    /// `out` holds `capacity` items and `required` one u32.
    unsafe fn hand<T: Copy>(
        row: &[T],
        out: *mut T,
        capacity: u32,
        required: *mut u32,
    ) -> Result<()> {
        check(required)?;
        let count = u32::try_from(row.len()).map_err(|_| Error::Limit)?;
        // SAFETY: required points to one writable u32, including size queries.
        unsafe { required.write(count) };
        if capacity < count {
            return Err(Error::Short);
        }
        check(out)?;
        // SAFETY: capacity covers the row and the host owns the output.
        unsafe { out.copy_from_nonoverlapping(row.as_ptr(), row.len()) };
        Ok(())
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_open(data: *const u8, len: u32, out: *mut u64) -> i32 {
        boundary(|| {
            check(out)?;
            check(data)?;
            if len > 4194304 {
                return Err(Error::Limit);
            }
            // SAFETY: caller guarantees len readable bytes for this call.
            let bytes = unsafe { std::slice::from_raw_parts(data, len as usize) };
            let text = std::str::from_utf8(bytes).map_err(|_| Error::Preset)?;
            let made = physz_replay::forest::Forest::open(text).map_err(|_| Error::Preset)?;
            let id = fresh_id()?;
            FORESTS.with_borrow_mut(|all| all.insert(id, made));
            // SAFETY: caller provides a writable handle.
            unsafe { out.write(id) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_forest_pass(id: u64, ticks: u32) -> i32 {
        boundary(|| forest(id, |f| f.pass(ticks).map_err(|_| Error::Step)))
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_act(
        id: u64,
        act: *const std::ffi::c_char,
        values: *const f64,
        count: u32,
    ) -> i32 {
        boundary(|| {
            check(values)?;
            if count > 16 {
                return Err(Error::Limit);
            }
            // SAFETY: caller supplies a string and count readable doubles.
            let (act, values) = unsafe {
                (
                    name(act)?,
                    std::slice::from_raw_parts(values, count as usize),
                )
            };
            forest(id, |f| f.act(act, values).map_err(|_| Error::Preset))
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_read(
        id: u64,
        what: *const std::ffi::c_char,
        out: *mut f64,
    ) -> i32 {
        boundary(|| {
            check(out)?;
            // SAFETY: caller supplies a string that ends with a NUL.
            let what = unsafe { name(what)? };
            let value = forest(id, |f| f.read(what).ok_or(Error::Preset))?;
            // SAFETY: caller provides one writable double.
            unsafe { out.write(value) };
            Ok(())
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_field(
        id: u64,
        what: *const std::ffi::c_char,
        out: *mut f32,
        capacity: u32,
        required: *mut u32,
    ) -> i32 {
        boundary(|| {
            // SAFETY: caller supplies a string that ends with a NUL.
            let what = unsafe { name(what)? };
            let row = forest(id, |f| f.field(what).ok_or(Error::Preset))?;
            // SAFETY: the caller upholds the contract of `hand`.
            unsafe { hand(&row, out, capacity, required) }
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_save(
        id: u64,
        out: *mut u8,
        capacity: u32,
        required: *mut u32,
    ) -> i32 {
        boundary(|| {
            let state = forest(id, |f| f.save().map_err(|_| Error::Step))?;
            // SAFETY: the caller upholds the contract of `hand`.
            unsafe { hand(&state, out, capacity, required) }
        })
    }

    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn physz_v1_forest_load(id: u64, state: *const u8, len: u32) -> i32 {
        boundary(|| {
            check(state)?;
            // SAFETY: caller guarantees len readable bytes for this call.
            let state = unsafe { std::slice::from_raw_parts(state, len as usize) };
            forest(id, |f| f.load(state).map_err(|_| Error::Preset))
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn physz_v1_forest_destroy(id: u64) -> i32 {
        boundary(|| FORESTS.with_borrow_mut(|all| all.remove(&id).ok_or(Error::Handle).map(drop)))
    }
}

#[test]
fn unwind_becomes_status() {
    assert_eq!(boundary(|| panic!("fixture")), Error::Internal as i32);
}
