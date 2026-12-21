use physz_core::spatial::ContactExchange;
use std::time::Instant;
fn main() {
    let n = 1_048_576_u32;
    let mut rows: Vec<_> = (0..n)
        .map(|i| {
            [
                f64::from(i + 1),
                f64::from(i % 4),
                2. * f64::from(i),
                0.,
                0.,
                1.,
                1.,
                if i == 0 { 4. } else { 0. },
                0.,
                0.,
            ]
        })
        .collect();
    let start = Instant::now();
    ContactExchange::step_rows(rows.as_flattened_mut(), 1, n - 1).unwrap();
    let elapsed = start.elapsed();
    let speed = 4. / f64::from(n);
    for (i, row) in rows.iter().enumerate() {
        assert!((row[7] - speed).abs() < 1e-15);
        assert!((row[2] - (2. * i as f64 + speed)).abs() < 1e-12);
    }
    println!("bodies={n} speed={speed} step={elapsed:?}");
}
