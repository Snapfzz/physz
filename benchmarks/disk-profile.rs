//! Disk-backed, two-page contact groups. Each row's generation is its stable
//! one-based file position. Only the host publishes complete snapshots.
use physz_core::spatial::{IslandBudget, SpherePage, SphereState};
use std::{
    fs::{self, File},
    io::{self, BufReader, BufWriter, Seek, SeekFrom, Write},
    time::Instant,
};

mod sphere_rows;
use sphere_rows::{read_row, write_row};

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
fn main() -> io::Result<()> {
    let n: u32 = std::env::args().nth(1).unwrap().parse().unwrap();
    assert!(n > 0 && n.is_multiple_of(2 * WIDTH));
    let dir = std::env::temp_dir().join(format!("physz-disk-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let live = dir.join("live");
    let staged = dir.join("next");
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
                write_row(&mut w, b)?;
            }
            pages.push(SpherePage::committed(0, ids[0], &ids, &spheres).unwrap());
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
        Full,
        RejectRow,
        FlushError,
        Publish,
    }
    let modes = if std::env::args().nth(2).as_deref() == Some("--full") {
        assert_eq!(n, 196608);
        vec![Mode::Full, Mode::Publish]
    } else {
        vec![Mode::RejectRow, Mode::FlushError, Mode::Publish]
    };
    let reserve = dir.join("reserve");
    for mode in modes {
        if mode == Mode::Full {
            let mut pad = File::create_new(&reserve)?;
            for _ in 0..192 {
                pad.write_all(&[1; 65536])?;
            }
            pad.sync_all()?;
        }
        let mut failure = None;
        let mut r = BufReader::new(File::open(&live)?);
        let mut w = BufWriter::new(File::create_new(&staged)?);
        let mut written = 0;
        let start = Instant::now();
        let result = SpherePage::stage_ranges(
            0,
            1,
            &pages,
            (n / (2 * WIDTH), 2 * WIDTH, budget),
            |first| {
                r.seek(SeekFrom::Start(u64::from(first - 1) * 64)).ok()?;
                (0..WIDTH)
                    .map(|i| Some((first + i, read_row(&mut r).ok()?)))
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
                        Mode::Full | Mode::Publish => {}
                    }
                }
                if let Err(error) = write_row(&mut w, b) {
                    failure = Some(error);
                    return None;
                }
                written += 1;
                Some(())
            },
        );
        if mode == Mode::Full {
            let error = failure.expect("expected a mid-stream disk write failure");
            assert_eq!(error.kind(), io::ErrorKind::StorageFull);
            assert!(result.is_none() && written > 0 && written < n);
            println!("staging failed: {error}");
        } else {
            assert!(failure.is_none());
            let accepted = mode != Mode::RejectRow;
            assert_eq!(result.is_some(), accepted);
            assert_eq!(written, if accepted { n } else { n - 1 });
        }
        if mode == Mode::Publish {
            w.flush()?;
            w.get_ref().sync_all()?;
            drop(w);
            fs::rename(&staged, &live)?;
        } else {
            if mode == Mode::FlushError {
                let error = w.flush().unwrap_err();
                assert!(error.raw_os_error().is_some());
                assert_eq!(fs::metadata(&staged)?.len(), u64::from(n - 1) * 64);
                println!("flush failed: {error}");
            }
            drop(w);
            fs::remove_file(&staged)?;
            if mode == Mode::Full {
                fs::remove_file(&reserve)?;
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
