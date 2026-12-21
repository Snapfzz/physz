use physz_core::spatial::validate_routing;
use std::time::Instant;

fn main() {
    let mut args = std::env::args().skip(1);
    let count: u32 = args.next().unwrap().parse().unwrap();
    let stride: u32 = args.next().unwrap().parse().unwrap();
    let samples: usize = args.next().unwrap().parse().unwrap();
    assert!(args.next().is_none() && samples > 0 && stride > 0 && count / stride >= 256);
    let mut pages = vec![Vec::new(); 256];
    let assignments: Vec<_> = (1..=count)
        .map(|id| {
            let page = if id % stride == 0 {
                (id / stride % 256) as usize
            } else {
                0
            };
            pages[page].push(id);
            (id, page)
        })
        .collect();
    let ids: Vec<_> = pages.iter().map(Vec::as_slice).collect();
    let mut times = Vec::with_capacity(samples);
    for run in 0..=samples {
        let start = Instant::now();
        validate_routing(assignments.iter().copied(), &ids).unwrap();
        let elapsed = start.elapsed().as_micros();
        if run > 0 {
            times.push(elapsed);
        }
    }
    let mut sorted = times.clone();
    sorted.sort_unstable();
    let median = sorted[(samples - 1) / 2];
    let p95 = sorted[(samples * 95).div_ceil(100) - 1];
    println!(
        r#"{{"protocol":"routing-profile-v1","total":{count},"stride":{stride},"medianUs":{median},"p95Us":{p95},"samplesUs":{times:?}}}"#
    );
}
