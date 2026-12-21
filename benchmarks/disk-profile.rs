//! Disk-backed, two-page contact groups. Each row's generation is its stable
//! one-based file position. Only the host publishes complete snapshots.
use physz_core::spatial::{IslandBudget, SpherePage, SphereState};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    time::Instant,
};

const WIDTH: u32 = 32;
fn body(id: u32, advanced: bool) -> SphereState {
    let page = (id - 1) / WIDTH;
    let left = page.is_multiple_of(2);
    let x = 512. * f64::from(page / 2) + if left { -1. } else { 1. };
    SphereState {
        sphere: [
            x + if advanced { 2. } else { 0. },
            4. * f64::from((id - 1) % WIDTH),
            0.,
            1.,
        ],
        mass_kg: 1.,
        velocity_mps: [
            if advanced {
                2.
            } else if left {
                4.
            } else {
                0.
            },
            0.,
            0.,
        ],
    }
}
fn write_row(w: &mut impl Write, b: SphereState) -> io::Result<()> {
    for v in b
        .sphere
        .into_iter()
        .chain([b.mass_kg])
        .chain(b.velocity_mps)
    {
        w.write_all(&v.to_le_bytes())?;
    }
    Ok(())
}
fn read_row(r: &mut impl Read) -> io::Result<SphereState> {
    let mut values = [0.; 8];
    for v in &mut values {
        let mut bytes = [0; 8];
        r.read_exact(&mut bytes)?;
        *v = f64::from_le_bytes(bytes);
    }
    let [x, y, z, r, m, vx, vy, vz] = values;
    Ok(SphereState {
        sphere: [x, y, z, r],
        mass_kg: m,
        velocity_mps: [vx, vy, vz],
    })
}
fn main() -> io::Result<()> {
    let n: u32 = std::env::args().nth(1).unwrap().parse().unwrap();
    assert!(n > 0 && n.is_multiple_of(2 * WIDTH));
    let dir = std::env::temp_dir().join(format!("physz-disk-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let live = dir.join("live");
    let staged = dir.join("next");
    let mut directory = BTreeMap::new();
    let mut pages = Vec::new();
    {
        let mut w = BufWriter::new(File::create_new(&live)?);
        for page in 0..n / WIDTH {
            let mut ids = Vec::new();
            let mut spheres = Vec::new();
            for i in 1..=WIDTH {
                let id = page * WIDTH + i;
                let b = body(id, false);
                ids.push(id);
                spheres.push(b.sphere);
                directory.insert(id, page);
                write_row(&mut w, b)?;
            }
            pages.push(SpherePage::committed(0, page, &ids, &spheres).unwrap());
        }
        w.flush()?;
    }
    let budget = IslandBudget {
        max_pairs: WIDTH,
        max_sweeps: 8,
        tolerance_mps: 1e-12,
        max_threads: 1,
    };
    #[derive(Debug, PartialEq)]
    enum Mode {
        RejectRow,
        FlushError,
        Publish,
    }
    for mode in [Mode::RejectRow, Mode::FlushError, Mode::Publish] {
        let mut r = BufReader::new(File::open(&live)?);
        let mut w = BufWriter::new(File::create_new(&staged)?);
        let mut written = 0;
        let start = Instant::now();
        let result = SpherePage::stage_groups(
            0,
            1,
            &pages,
            &directory,
            (n / (2 * WIDTH), 2 * WIDTH, budget),
            |page| {
                r.seek(SeekFrom::Start(u64::from(page * WIDTH) * 64)).ok()?;
                (1..=WIDTH)
                    .map(|i| Some((page * WIDTH + i, read_row(&mut r).ok()?)))
                    .collect()
            },
            |id, b| {
                assert_eq!(id, written + 1);
                if id == n {
                    match mode {
                        Mode::RejectRow => return None,
                        Mode::FlushError => {
                            // Force a real OS write failure only when the final buffer drains.
                            w.flush().unwrap();
                            let mut file = File::open(&staged).unwrap();
                            file.seek(SeekFrom::End(0)).unwrap();
                            w = BufWriter::new(file);
                        }
                        Mode::Publish => {}
                    }
                }
                write_row(&mut w, b).ok()?;
                written += 1;
                Some(())
            },
        );
        let accepted = result.is_some();
        assert_eq!(accepted, mode != Mode::RejectRow);
        assert_eq!(written, if accepted { n } else { n - 1 });
        let commit = if accepted {
            w.flush().and_then(|_| w.get_ref().sync_all())
        } else {
            Err(io::Error::other("staging rejected"))
        };
        drop(w);
        match commit {
            Ok(()) => {
                assert_eq!(mode, Mode::Publish);
                fs::rename(&staged, &live)?;
            }
            Err(error) => {
                assert_ne!(mode, Mode::Publish, "{error}");
                if mode == Mode::FlushError {
                    assert!(error.raw_os_error().is_some());
                    assert_eq!(fs::metadata(&staged)?.len(), u64::from(n - 1) * 64);
                    println!("flush failed: {error}");
                }
                fs::remove_file(&staged)?;
            }
        }
        assert!(!staged.exists());
        println!(
            "rows={n} mode={mode:?} buffered_rows={written} elapsed={:?}",
            start.elapsed()
        );
        let mut check = BufReader::new(File::open(&live)?);
        assert_eq!(check.get_ref().metadata()?.len(), u64::from(n) * 64);
        for id in 1..=n {
            assert_eq!(read_row(&mut check)?, body(id, mode == Mode::Publish));
        }
    }
    fs::remove_file(live)?;
    fs::remove_dir(dir)
}
