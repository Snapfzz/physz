//! UNI-1 to UNI-4 and UNI-6 for forest@0.3: wind in the trees, and what falls into water.
use physz_replay::forest::Forest;

const TEXT: &str = include_str!("../universes/forest-0.3.json");

fn forest() -> Forest {
    Forest::open(TEXT).unwrap()
}
/// How far tall trees stand from upright on average, and how much that changes, m.
fn sway(f: &mut Forest) -> [f64; 2] {
    let tall: Vec<bool> = (f.field("trees").unwrap().chunks_exact(10))
        .map(|t| t[3] > 18.)
        .collect();
    let mut sums = vec![[0.; 3]; tall.len()];
    let n = 60.;
    for _ in 0..60 {
        f.pass(10).unwrap();
        let bends = f.field("sway").unwrap();
        for (sum, b) in sums.iter_mut().zip(bends.chunks_exact(4)) {
            let [x, z] = [b[0], b[1]].map(f64::from);
            *sum = [sum[0] + x, sum[1] + z, sum[2] + x * x + z * z];
        }
    }
    let (mut mean, mut spread, mut count) = (0., 0., 0.);
    for (sum, _) in sums.iter().zip(&tall).filter(|(_, t)| **t) {
        let still = (sum[0] / n).powi(2) + (sum[1] / n).powi(2);
        mean += still.sqrt();
        spread += (sum[2] / n - still).max(0.).sqrt();
        count += 1.;
    }
    [mean / count, spread / count]
}

#[test]
fn trees_sway_more_in_more_wind_and_come_to_rest_without_it() {
    let mut f = forest();
    f.pass(100).unwrap();
    let mut before = [0.; 2];
    for speed in [2., 10., 20.] {
        f.act("wind", &[0.55 * speed, 0.835 * speed]).unwrap();
        f.pass(600).unwrap();
        let now = sway(&mut f);
        let grass = f.field("grass").unwrap();
        let lean = grass
            .chunks_exact(2)
            .map(|g| g[0].hypot(g[1]))
            .fold(0., f32::max);
        println!(
            "{speed} m/s above: held {:.3} m, sways {:.3} m, grass {lean:.3}",
            now[0], now[1]
        );
        assert!(now[1] > before[1] && now[0] > before[0]);
        before = now;
    }
    assert!((0.03..1.5).contains(&before[1]), "tall trees under a gale");
    assert_eq!(f.read("treesFalling"), Some(0.));
    f.act("wind", &[0., 0.]).unwrap();
    f.pass(3000).unwrap();
    let calm = sway(&mut f);
    println!("after five calm minutes {calm:?}");
    assert!(calm[1] < 0.1 * before[1]);
}

#[test]
fn a_tree_that_falls_into_the_river_throws_water_up_and_none_is_lost() {
    let mut f = forest();
    f.pass(20).unwrap();
    let depth =
        |f: &Forest, x: f64, z: f64| f.field("flow").unwrap()[4 * (z as usize * 256 + x as usize)];
    // The tall tree nearest to the river, felled over it.
    let trees = f.field("trees").unwrap();
    let flow = f.field("flow").unwrap();
    let mut best = (f64::MAX, [0.; 4]);
    for t in trees.chunks_exact(10).filter(|t| t[3] > 18.) {
        let (x, z) = (f64::from(t[0]), f64::from(t[2]));
        for c in 0..256 {
            let i = z as usize * 256 + c;
            let away = c as f64 + 0.5 - x;
            // Its limbs begin at 0.4 of its height, so a nearer one lies over the water.
            if flow[4 * i] > 0.5 && away.abs() > 8. && away.abs() < best.0 {
                best = (away.abs(), [x, z, away.signum(), 0.]);
            }
        }
    }
    let [x, z, east, _] = best.1;
    let still = f.field("spray").unwrap();
    f.act("fell", &[x, z, east, 0.]).unwrap();
    let (mut high, mut cells, mut wave) = (0_f32, 0, 0_f32);
    let before: Vec<f32> = (0..256).map(|c| depth(&f, c as f64, z + 2.)).collect();
    while f.read("treesFalling") == Some(1.) {
        f.pass(1).unwrap();
        for (now, was) in (f.field("spray").unwrap().chunks_exact(2)).zip(still.chunks_exact(2)) {
            if now[0] > was[0] + 0.2 {
                high = high.max(now[0]);
                cells += 1;
            }
        }
        for (c, was) in before.iter().enumerate() {
            wave = wave.max(depth(&f, c as f64, z + 2.) - was);
        }
    }
    println!(
        "{:.1} m from the river: drops up to {high:.1} m from {cells} cells, wave {wave:.2} m",
        best.0
    );
    assert!((0.5..8.).contains(&high) && cells > 4 && wave > 0.02);
    #[cfg(feature = "instruments")]
    assert!(f.residual().abs() < 1e-6, "{} m³", f.residual());
}

#[test]
fn a_thrown_stone_splashes_only_in_water() {
    let mut f = forest();
    let flow = f.field("flow").unwrap();
    let wet = (0..256)
        .max_by(|&a, &b| flow[4 * (128 * 256 + a)].total_cmp(&flow[4 * (128 * 256 + b)]))
        .unwrap();
    f.act("toss", &[wet as f64 + 0.5, 128.5, 2., 8.]).unwrap();
    assert!(f.field("spray").unwrap()[2 * (128 * 256 + wet)] > 0.5);
    assert!(f.act("toss", &[1., 1., 2., 8.]).is_err());
    assert!(f.act("toss", &[wet as f64, 128.5, 2., f64::NAN]).is_err());
    f.pass(10).unwrap();
}

#[test]
fn pressed_plants_spring_back_and_change_nothing_else() {
    let (mut f, mut same) = (forest(), forest());
    f.act("brush", &[100., 100., 0.8, 0.]).unwrap();
    assert!(f.act("brush", &[100., 100., 0.8, 0.8]).is_err());
    assert_eq!(f.field("pressed").unwrap(), [100., 100., 0.8, 0.]);
    f.pass(5).unwrap();
    assert!(f.field("pressed").unwrap()[2] < 0.);
    f.pass(195).unwrap();
    assert!(f.field("pressed").unwrap().is_empty());
    same.pass(200).unwrap();
    assert!(f.save() == same.save());
}

#[test]
fn rain_for_a_picture_carries_the_water_of_the_model() {
    let mut f = forest();
    assert_eq!(f.field("drops").unwrap()[..3], [0., 0., 0.]);
    f.act("rain", &[90.]).unwrap();
    f.pass(3000).unwrap();
    let drops = f.field("drops").unwrap();
    let (all, drips, sizes) = (drops[0], &drops[2..5], drops[5..].as_chunks::<2>().0);
    // Litres a second on a square metre under the crowns.
    let litre = |mm: f32| std::f32::consts::PI / 6. * mm * mm * mm * 1e-6;
    let falls = drips[0] * litre(drips[1]) * drips[2] * 3600.;
    assert!((falls / f.read("drip").unwrap() as f32 - 1.).abs() < 1e-3);
    assert!(falls > 30., "{falls}");
    // Rain over 1 mm is most of the rain in the open.
    let lands: f32 = sizes
        .iter()
        .map(|d| all / 16. * litre(d[0]) * d[1] * 3600.)
        .sum();
    assert!((0.6..1.2).contains(&(lands / 90.)), "{lands}");
    assert!(sizes.is_sorted_by(|a, b| a[0] < b[0] && a[1] < b[1]));
    let cover = f.field("cover").unwrap();
    assert!(cover.contains(&0.) && cover.contains(&0.9));
    // Every drop leans as the wind over its own speed.
    let slants = f.field("slants").unwrap();
    let blows = f.field("wind").unwrap();
    let mean = blows.iter().step_by(2).sum::<f32>() / (blows.len() / 2) as f32;
    let each = slants[2..].as_chunks::<2>().0;
    assert_eq!(each.len(), 17);
    for (lean, falls) in each.iter().zip(drops[4..].iter().step_by(2)) {
        assert!((slants[0] * lean[0] - mean / falls).abs() < 1e-4);
    }
    let through = f.field("through").unwrap();
    assert!((cover.iter().zip(&through)).all(|(c, t)| (1. - 0.6 * c - t).abs() < 1e-6));
    let sheets = f.field("sheets").unwrap();
    assert!((sheets.iter().sum::<f32>() / sheets.len() as f32 - 1.).abs() < 0.1);
    assert_eq!(f.read("pelt"), Some(1.));
    let wind = f.field("wind").unwrap();
    assert_eq!(wind.len(), f.field("grass").unwrap().len());
    assert!(wind.iter().any(|v| *v != wind[0]));
}

/// The script that WASM and C run too. See benchmarks/forest.ts.
#[test]
fn same_bits_in_every_build_and_after_a_save() {
    let mut f = forest();
    f.act("wind", &[6., 8.]).unwrap();
    f.pass(200).unwrap();
    let state = f.save().unwrap();
    let mut g = forest();
    g.load(&state).unwrap();
    for f in [&mut f, &mut g] {
        let t = f.field("trees").unwrap();
        f.act("fell", &[f64::from(t[0]), f64::from(t[2]), 1., 0.5])
            .unwrap();
        f.act("inflow", &[40.]).unwrap();
        f.pass(800).unwrap();
        // The bits of wood that drifts count too.
        assert!(f.read("woodMoving").unwrap() > 5.);
    }
    let state = f.save().unwrap();
    assert!(state == g.save().unwrap());
    let hash = state.iter().fold(0xcbf2_9ce4_8422_2325, |h: u64, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3)
    });
    let expected = include_str!("../../../benchmarks/fixtures/forest-v0.3.txt").trim();
    assert_eq!(format!("{hash:016x}"), expected);
    assert!(Forest::open(&TEXT.replace("forest@0.3", "forest@0.1")).is_err());
}

#[test]
fn light_for_a_picture_agrees_with_the_air() {
    let f = forest();
    let [beam, below, sky, under, ..] = f.field("light").unwrap()[..] else {
        panic!()
    };
    assert!(beam >= below && below > 0. && under > 0.);
    // The same sun as on flat ground.
    let low = f.read("sunUp").unwrap().max(0.1);
    assert!((f64::from(beam) * low - f.read("sunlight").unwrap()).abs() < 1e-2);
    let [air, veil] = ["air", "veil"].map(|name| f.field(name).unwrap());
    let (air, veil) = (air.as_chunks::<6>().0, veil.as_chunks::<2>().0);
    assert_eq!(air.len(), veil.len());
    assert!(
        air.iter()
            .zip(veil)
            .all(|(a, v)| (a[5] > 0.) == (v[0] > 0.))
    );
    let n = f.field("wind").unwrap().len() / 2;
    // Light that reaches the lowest cell has met all the mist above.
    assert!((n..veil.len()).all(|i| veil[i - n][1] >= veil[i][1]));
    println!(
        "{beam} {below} {sky} {under} W/m2, most mist {:?}",
        veil.iter().map(|v| v[0]).fold(0., f32::max)
    );
    let warm = air[..n].iter().map(|a| f64::from(a[3])).sum::<f64>() / n as f64;
    assert!((warm - f.read("warmthUnder").unwrap()).abs() < 1e-3);
    let about: serde_json::Value = serde_json::from_str(&f.about()).unwrap();
    for row in about["fields"].as_array().unwrap() {
        assert!(f.field(row["name"].as_str().unwrap()).is_some(), "{row}");
    }
    for row in about["reads"].as_array().unwrap() {
        assert!(f.read(row["name"].as_str().unwrap()).is_some(), "{row}");
    }
}
