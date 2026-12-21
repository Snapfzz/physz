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
    let order = std::env::args().nth(1).unwrap_or_else(|| "sorted".into());
    match order.as_str() {
        "sorted" => {}
        "reverse" => rows.reverse(),
        "shuffle" => {
            let mut seed = 613_u64;
            for i in (1..rows.len()).rev() {
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                rows.swap(i, (seed >> 32) as usize % (i + 1));
            }
        }
        _ => panic!("expected sorted, reverse or shuffle"),
    }
    let ids: Vec<_> = rows.iter().map(|r| r[0]).collect();
    let start = Instant::now();
    ContactExchange::step_rows(rows.as_flattened_mut(), 1, n - 1).unwrap();
    let elapsed = start.elapsed();
    let speed = 4. / f64::from(n);
    for (id, row) in ids.iter().zip(&rows) {
        assert_eq!(*id, row[0]);
        assert!((row[7] - speed).abs() < 1e-15);
        assert!((row[2] - (2. * (id - 1.) + speed)).abs() < 1e-12);
    }
    println!("order={order} bodies={n} speed={speed} step={elapsed:?}");
}
