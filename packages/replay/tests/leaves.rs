//! Leaves under the rain of forest@0.3: they shake and hang lower in heavier rain, upper
//! ones shelter lower ones and drip on them, and the forest does not notice them.
use physz_replay::forest::Forest;
use physz_replay::forest::leaves::Leaves;

const TEXT: &str = include_str!("../universes/forest-0.3.json");
/// Two leaves of 7 cm, one right under the other, and one that nothing covers.
const BLADES: [[f64; 10]; 3] = [
    [0., 0., 1., 0., 0.07, 0., 0., 0., 0., 0.03],
    [0., 0., 0.8, 0., 0.07, 0., 0., 0., 0., 0.03],
    [0., 0.2, 0.5, 0., 0.07, 0., 0., 0., 0., 0.03],
];
fn plants(n: usize) -> Vec<f64> {
    (0..n)
        .flat_map(|i| {
            let x = 100. + 0.5 * i as f64;
            [0., 1., 0., 0., 0., 1., 0., 0., 0., 1., x, 0., 100.]
        })
        .collect()
}
fn forest(rain: f64) -> Forest {
    let mut f = Forest::open(TEXT).unwrap();
    f.act("wind", &[0., 0.]).unwrap();
    f.act("rain", &[rain]).unwrap();
    f.pass(10).unwrap();
    f
}
/// Mean bend and spread of each of the three leaves over the last 30 s of 60.
fn hangs(rain: f64) -> [[f64; 2]; 3] {
    let f = forest(rain);
    let mut l = Leaves::grow(BLADES.as_flattened(), &plants(20), 7).unwrap();
    assert!(l.near(&f, 105., 1., 100.) && !l.near(&f, 105., 1., 100.));
    let mut sums = [[0.; 3]; 3];
    for k in 0..3600 {
        l.pass(&f, 1. / 60.);
        if k < 1800 {
            continue;
        }
        for (i, b) in l.bends()[6..].as_chunks::<2>().0.iter().enumerate() {
            let v = f64::from(b[0]);
            let s = &mut sums[i % 3];
            *s = [s[0] + 1., s[1] + v, s[2] + v * v];
        }
    }
    sums.map(|[n, a, b]| [a / n, (b / n - a / n * (a / n)).sqrt()].map(f64::to_degrees))
}

#[test]
fn leaves_hang_lower_and_shake_more_in_heavier_rain() {
    let mut before = [0.; 2];
    for rain in [0., 5., 25., 100.] {
        let [top, under, free] = hangs(rain);
        println!("{rain} mm/h: top {top:.1?}, under {under:.1?}, free {free:.1?} degrees");
        if rain == 0. {
            assert_eq!([top, under, free], [[0.; 2]; 3]);
            continue;
        }
        assert!(free[0] > before[0] + 3. && free[1] > before[1]);
        // The rain falls straight here, so the lower one only gets what drips from the
        // upper one. In light rain that is next to nothing.
        assert!(under[0] < top[0] && (top[0] / free[0] - 1.).abs() < 0.3);
        assert!(if rain < 10. {
            under[0] < 1.
        } else {
            under[0] > 5.
        });
        before = free;
    }
}

#[test]
fn each_leaf_moves_by_its_own_drops_and_the_forest_stays_the_same() {
    let (mut f, mut same) = (forest(50.), forest(50.));
    let mut l = Leaves::grow(BLADES.as_flattened(), &plants(200), 7).unwrap();
    l.near(&f, 105., 1., 100.);
    for _ in 0..30 {
        f.pass(1).unwrap();
        same.pass(1).unwrap();
        for _ in 0..6 {
            l.pass(&f, 1. / 60.);
        }
    }
    assert_eq!(f.save().unwrap(), same.save().unwrap());
    // A leaf that nobody follows would stay as it is.
    assert_eq!(l.bends().len(), 2 * 3 * l.rows().len());
    assert!(l.rows().len() > 25 && l.bends().len() <= 2 * l.most() as usize);
    let bends = l.bends();
    let same = (bends.as_chunks::<2>().0.iter().enumerate())
        .filter(|(i, b)| i % 3 == 0 && b[..] == bends[6..8])
        .count();
    assert_eq!(same, 1, "two plants moved alike");
    let drops = l.drops();
    assert!(!drops.is_empty() && drops.iter().all(|v| v.is_finite()));
    for d in drops.as_chunks::<9>().0 {
        assert!((-0.2..=0.1).contains(&d[4]) && (0.2..1.1).contains(&d[2]) && d[5] >= 1.);
    }
    // Away from all plants only the one that stands for the far ones is left.
    assert!(l.near(&f, 10., 1., 10.) && l.rows().len() == 1);
}

#[test]
fn wrong_plants_are_refused() {
    let blades = BLADES.as_flattened();
    assert!(Leaves::grow(blades, &plants(1), 0).is_ok());
    assert!(Leaves::grow(&blades[1..], &plants(1), 0).is_err());
    assert!(Leaves::grow(blades, &plants(1)[1..], 0).is_err());
    assert!(Leaves::grow(blades, &[], 0).is_err());
    let mut far = plants(1);
    far[10] = f64::NAN;
    assert!(Leaves::grow(blades, &far, 0).is_err());
    far = plants(1);
    far[0] = 1.;
    assert!(Leaves::grow(blades, &far, 0).is_err());
}

/// Cost of the leaves of 8 bushes, for the record.
#[test]
#[ignore = "a measurement"]
fn costs() {
    let blades: Vec<f64> = (0..340)
        .flat_map(|i| {
            let v = |k: i32| f64::from((i * k) % 97) / 97.;
            [
                0.,
                0.6 * v(31),
                0.7 * v(57),
                0.4 * v(11),
                0.03,
                0.02,
                0.01,
                0.,
                0.,
                0.015,
            ]
        })
        .collect();
    let mut bushes = plants(12);
    for row in bushes.as_chunks_mut::<13>().0 {
        for k in [1, 5, 9] {
            row[k] = 2.2;
        }
    }
    for rain in [0., 25., 100.] {
        let f = forest(rain);
        let mut l = Leaves::grow(&blades, &bushes, 7).unwrap();
        l.near(&f, 103., 1., 100.);
        l.pass(&f, 0.25);
        let from = std::time::Instant::now();
        for _ in 0..600 {
            l.pass(&f, 1. / 60.);
            std::hint::black_box((l.bends(), l.drops()));
        }
        println!(
            "{rain} mm/h: {:.3} ms a frame",
            from.elapsed().as_secs_f64() * 1e3 / 600.
        );
    }
}
