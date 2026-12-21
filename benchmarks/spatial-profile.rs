//! Single-threaded instantaneous overlap profile. No rendering or time integration.
use physz_core::spatial::overlaps;
use std::time::Instant;

fn main() {
    let mut args = std::env::args().skip(1);
    let count: u32 = args.next().unwrap().parse().unwrap();
    let pairs: u32 = args.next().unwrap().parse().unwrap();
    let samples: usize = args.next().unwrap().parse().unwrap();
    assert!(args.next().is_none() && samples > 0 && count > 0 && pairs <= count / 2);
    let mut data = Vec::with_capacity(count as usize * 4);
    for i in 0..count {
        let cell = i / 2;
        let shift = if i % 2 == 0 {
            0.
        } else if cell < pairs {
            1.
        } else {
            2.
        };
        data.extend([
            f64::from(cell % 100) * 4. + shift,
            f64::from(cell / 100 % 100) * 4.,
            f64::from(cell / 10000) * 4.,
            0.5,
        ]);
    }
    let mut times = Vec::with_capacity(samples);
    for run in 0..=samples {
        let start = Instant::now();
        let ids = overlaps(&data, pairs).expect("unexpected pair budget overflow");
        let elapsed = start.elapsed().as_micros();
        assert_eq!(ids.len(), pairs as usize * 2);
        assert!(ids.iter().copied().eq(0..pairs * 2));
        if run > 0 {
            times.push(elapsed);
        }
    }
    if pairs > 0 {
        assert!(overlaps(&data, pairs - 1).is_none());
    }
    let mut sorted = times.clone();
    sorted.sort_unstable();
    let median = sorted[(samples - 1) / 2];
    let p95 = sorted[(samples * 95).div_ceil(100) - 1];
    println!(
        r#"{{"protocol":"spatial-profile-v1","backend":"rust-cpu","total":{count},"resident":{count},"active":{count},"visible":0,"pairs":{pairs},"medianUs":{median},"p95Us":{p95},"samplesUs":{times:?}}}"#
    );
}
