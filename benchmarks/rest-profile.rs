//! Solver only. Compare every final component with independent scalar stepping.
use physz_core::flight::{Motion, step};
use std::hint::black_box;
use std::time::Instant;

fn main() {
    let stride: usize = std::env::args().nth(1).unwrap().parse().unwrap();
    let mut rows = vec![0.; 14 * 65536];
    for (i, row) in rows.as_chunks_mut::<14>().0.iter_mut().enumerate() {
        row[0] = i as f64;
        row[9] = 1.;
        if stride != 0 && i % stride == 0 {
            row[3] = 1.;
            row[11] = 0.1;
            row[13] = -9.81;
        }
    }
    let mut m = Motion::default();
    m.stage(Some(&rows), 60).unwrap();
    assert!(m.commit());
    let mut ns = Vec::new();
    for i in 0..35 {
        let start = Instant::now();
        black_box(m.stage(None, 60).unwrap());
        assert!(m.commit());
        if i >= 5 {
            ns.push(start.elapsed().as_nanos());
        }
    }
    let result = m.stage(None, 60).unwrap();
    assert_eq!(result.len(), rows.len());
    for (row, actual) in rows
        .as_chunks::<14>()
        .0
        .iter()
        .zip(result.as_chunks::<14>().0)
    {
        let mut expected = row[..13].try_into().unwrap();
        for _ in 0..37 {
            expected = step(expected, row[13], 60).unwrap();
        }
        assert_eq!(actual[13], row[13]);
        for (a, b) in actual.iter().zip(expected) {
            assert_eq!(a.to_bits(), b.to_bits());
        }
    }
    println!("{{\"stride\":{stride},\"ns\":{ns:?}}}");
}
