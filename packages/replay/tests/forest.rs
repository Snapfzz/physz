//! UNI-1 to UNI-4 and UNI-6 for forest@0.1.
use physz_replay::forest::Forest;

const TEXT: &str = include_str!("../universes/forest-0.1.json");

/// The same land with other cells, rain and inflow.
fn forest(cell: u32, rain: &str, inflow: &str) -> Forest {
    let text = TEXT
        .replace("[256, 256]", &format!("[{0}, {0}]", 256 / cell))
        .replace("\"cellM\": 1", &format!("\"cellM\": {cell}"))
        .replace("[[0, 0]]", rain)
        .replace("[[0, 1.8]]", inflow);
    Forest::open(&text).unwrap()
}
fn hash(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3)
    })
}

/// The script that WASM and C run too. See benchmarks/forest.ts.
fn script(f: &mut Forest) {
    f.pass(300).unwrap();
    f.act("rain", &[60.]).unwrap();
    f.pass(900).unwrap();
    f.act("dig", &[100., 90., 5., 0.9]).unwrap();
    f.act("rain", &[0.]).unwrap();
    f.pass(300).unwrap();
}

#[test]
fn same_bits_in_every_build() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    script(&mut f);
    let expected = include_str!("../../../benchmarks/fixtures/forest-v0.1.txt").trim();
    assert_eq!(format!("{:016x}", hash(&f.save().unwrap())), expected);
}

#[test]
fn continues_from_a_save() {
    let mut a = forest(2, "[[0, 20], [90, 0]]", "[[0, 1.8]]");
    a.pass(500).unwrap();
    let state = a.save().unwrap();
    let mut b = forest(2, "[[0, 20], [90, 0]]", "[[0, 1.8]]");
    b.load(&state).unwrap();
    a.pass(900).unwrap();
    b.pass(900).unwrap();
    assert!(a.save().unwrap() == b.save().unwrap());
    // A state that does not fit changes nothing.
    let mut bad = state.clone();
    let end = bad.len();
    bad[end - 8..].copy_from_slice(&f64::NAN.to_le_bytes());
    for wrong in [&bad[..], &state[1..], &state[..end - 8], &[]] {
        assert!(b.load(wrong).is_err());
    }
    // Nor does a rate, a tick or a discharge that no forest reaches.
    let word = "forest@0.1".len() + 8;
    let mut tick = state.clone();
    tick[word..word + 8].copy_from_slice(&u64::MAX.to_le_bytes());
    let mut rain = state.clone();
    rain[word + 8..word + 16].copy_from_slice(&(-1e6_f64).to_le_bytes());
    assert!(b.load(&tick).is_err() && b.load(&rain).is_err());
    assert!(a.save().unwrap() == b.save().unwrap());
    let mut other = forest(2, "[[0, 20], [90, 1]]", "[[0, 1.8]]");
    assert!(other.load(&state).is_err());
    let mut wild = state.clone();
    // The two rows of discharge, before loose soil, silt, lift, stones and trees.
    let after = 3 * 128 * 128 + stones(&a).len() * 14 + trees(&a).len() * 7;
    let end = wild.len() - after * 8;
    let rows = end - 128 * 128 * 16..end;
    for at in rows.step_by(8) {
        wild[at..at + 8].copy_from_slice(&1e308_f64.to_le_bytes());
    }
    b.load(&wild).unwrap();
    assert!(b.pass(1).is_err() && b.save().is_err());
    b.load(&state).unwrap();
    b.pass(900).unwrap();
    assert!(a.save().unwrap() == b.save().unwrap());
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn rain_reaches_the_river_at_two_cell_sizes() {
    // Four hours at 25 mm/h, then the peak and the water left behind. One metre
    // takes minutes: 1.927 m3/s and 5974 m3 on 2026-12-24.
    let mut peaks = Vec::new();
    for cell in [4, 2] {
        let mut f = forest(cell, "[[0, 0], [600, 25], [15000, 0]]", "[[0, 1.8]]");
        f.pass(6000).unwrap();
        let (dry, ground) = (f.read("outflow").unwrap(), f.read("groundWater").unwrap());
        let mut peak = 0_f64;
        for _ in 0..160 {
            f.pass(1000).unwrap();
            peak = peak.max(f.read("outflow").unwrap());
        }
        let soaked = f.read("groundWater").unwrap() - ground;
        println!("{cell} m: dry {dry:.3}, peak {peak:.3} m3/s, soaked {soaked:.0} m3");
        assert!((dry - 1.8).abs() < 0.1 && peak > 1.02 * dry && soaked > 1000.);
        peaks.push(peak);
    }
    assert!((peaks[0] / peaks[1] - 1.).abs() < 0.05, "{peaks:?}");
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn a_long_storm_swells_the_river_and_keeps_it_in_its_bed() {
    // At 1 m cells, rain that stood in a hollow of the first row once drew the
    // whole river away after 55 minutes.
    let mut f = forest(2, "[[0, 0], [600, 100]]", "[[0, 1.8]]");
    f.pass(6000).unwrap();
    let dry = f.read("outflow").unwrap();
    let mut rows = Vec::new();
    for _ in 0..9 {
        f.pass(6000).unwrap();
        rows.push((f.read("inflow").unwrap(), f.read("outflow").unwrap()));
    }
    println!("dry {dry:.2}, in and out every ten minutes {rows:.2?}");
    // 100 mm/h on 0.5 km², of which 0.3 runs off.
    assert!((f.read("runoff").unwrap() - 0.15e6 * 0.1 / 3600.).abs() < 1e-3);
    assert!(rows[1].1 > 2. * dry);
    assert!(rows[2..].iter().all(|(i, o)| *o > 0.9 * i), "{rows:?}");
}

/// Middle, radius, mass and turn of every stone.
fn stones(f: &Forest) -> Vec<[f32; 9]> {
    f.field("stones").unwrap().as_chunks::<9>().0.to_vec()
}
/// How far each stone went.
fn gone(before: &[[f32; 9]], f: &Forest) -> Vec<f32> {
    let far =
        |(a, b): (&[f32; 9], [f32; 9])| ((a[0] - b[0]).powi(2) + (a[2] - b[2]).powi(2)).sqrt();
    before.iter().zip(stones(f)).map(far).collect()
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn a_flood_carries_small_stones_and_leaves_boulders() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8], [60, 40]]");
    let start = stones(&f);
    f.pass(600).unwrap();
    let calm = gone(&start, &f);
    let moved = |list: &[f32], least: f32, most: f32| {
        let of = |s: &&([f32; 9], f32)| (least..most).contains(&s.0[3]);
        let rows: Vec<_> = start.iter().copied().zip(list.iter().copied()).collect();
        let all = rows.iter().filter(of).count();
        (rows.iter().filter(of).filter(|s| s.1 > 1.).count(), all)
    };
    println!("calm: {:?} of all", moved(&calm, 0., 9.));
    assert!(moved(&calm, 0., 9.).0 < 10);
    f.pass(3000).unwrap();
    let flood = gone(&start, &f);
    let (small, middle, large) = (
        moved(&flood, 0., 0.15),
        moved(&flood, 0.15, 0.5),
        moved(&flood, 0.6, 9.),
    );
    println!(
        "40 m3/s moved {small:?} small, {middle:?} middle, {large:?} boulders, farthest {:.0} m",
        flood.iter().copied().fold(0., f32::max)
    );
    assert!(small.0 * middle.1 > middle.0 * small.1 && middle.0 > 0);
    assert_eq!(large.0, 0);
    // A state with stones under way continues to the same history.
    assert!(f.read("stonesMoving").unwrap() > 0.);
    let state = f.save().unwrap();
    let mut other = forest(1, "[[0, 0]]", "[[0, 1.8], [60, 40]]");
    other.load(&state).unwrap();
    f.pass(200).unwrap();
    other.pass(200).unwrap();
    assert!(f.save().unwrap() == other.save().unwrap());
}

#[test]
fn a_stone_falls_into_a_hole_and_rolls_when_pushed() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    f.pass(10).unwrap();
    let start = stones(&f);
    // A boulder on land, half buried.
    let i = (0..start.len())
        .find(|&i| start[i][3] > 0.6 && (start[i][0] - 128.).abs() > 40.)
        .unwrap();
    let [x, y, z, r, ..] = start[i].map(f64::from);
    f.act("push", &[x, z, 1e5, 0.]).unwrap();
    f.pass(20).unwrap();
    assert!(gone(&start, &f)[i] < 0.01, "buried");
    f.act("dig", &[x, z, 4. * r, 1.4]).unwrap();
    f.pass(50).unwrap();
    let fell = y - f64::from(stones(&f)[i][1]);
    println!("a boulder of {r:.2} m fell {fell:.2} m");
    assert!(fell > 0.1);
    let from = stones(&f);
    // 4 m/s for a stone of this size.
    f.act(
        "push",
        &[
            from[i][0].into(),
            from[i][2].into(),
            0.,
            4. * from[i][4] as f64,
        ],
    )
    .unwrap();
    // It rolls up the side of the hole and may come back.
    let rolled = (0..20).fold(0_f32, |most, _| {
        f.pass(1).unwrap();
        most.max(gone(&from, &f)[i])
    });
    println!("and rolled {rolled:.2} m");
    assert!(rolled > 0.3);
    assert!(from[i][5..] != stones(&f)[i][5..]);
    assert!(f.act("push", &[1., 1., 1., 0.]).is_err());
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn a_dug_pond_fills_from_the_ground() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    f.pass(600).unwrap();
    let depth = |f: &Forest, i: usize| f.field("flow").unwrap()[4 * i];
    let (flow, table, bed) = (
        f.field("flow").unwrap(),
        f.field("table").unwrap(),
        f.field("bed").unwrap(),
    );
    // Dry ground near the river, away from the stones, with water half a metre down.
    let spot = (0..256 * 256)
        .filter(|i| (40..216).contains(&(i % 256)) && (40..216).contains(&(i / 256)))
        .filter(|&i| flow[4 * i] == 0. && (0.3..0.5).contains(&(bed[i] - table[i])))
        .filter(|&i| (0..7).all(|k| flow[4 * (i + k)] == 0. && flow[4 * (i - k)] == 0.))
        .min_by(|&a, &b| table[a].total_cmp(&table[b]))
        .unwrap();
    let at = |k: usize| k as f64 + 0.5;
    f.act("dig", &[at(spot % 256), at(spot / 256), 4., 1.2])
        .unwrap();
    let mut history = vec![depth(&f, spot)];
    for _ in 0..6 {
        f.pass(6000).unwrap();
        history.push(depth(&f, spot));
    }
    println!("pond depth every ten minutes {history:?}");
    assert!(history.windows(2).all(|w| w[1] >= w[0] - 1e-4));
    assert!(history[6] > 0.2);
}

/// Foot, height, width, lean, way and hold of every tree.
fn trees(f: &Forest) -> Vec<[f32; 10]> {
    f.field("trees").unwrap().as_chunks::<10>().0.to_vec()
}
/// Soil that lies, floats and has left, m³.
fn soil(f: &Forest) -> f64 {
    let sum = |name: &str| {
        let row = f.field(name).unwrap();
        row.iter().map(|&v| f64::from(v)).sum::<f64>()
    };
    let solid = 2650. * (1. - 0.435);
    let deep = f.field("flow").unwrap();
    let cloud = f.field("silt").unwrap();
    let cloud = cloud.iter().zip(deep.chunks(4));
    let floats: f64 = cloud.map(|(&c, f)| f64::from(c * f[0]) / solid).sum();
    sum("ground") + floats + f.read("soilGone").unwrap()
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn banks_and_trees_stand_until_something_takes_their_ground() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    let (all, before) = (trees(&f), soil(&f));
    f.pass(1200).unwrap();
    assert_eq!(f.read("treesStanding"), Some(all.len() as f64));
    // The land may still creep where the first ground water finds its place.
    let calm = f.read("soilMoved").unwrap();
    assert!(calm < 10., "{calm}");
    // Dig half of the roots away. The tree falls into the hole.
    let near = |t: &[f32; 10]| (t[0] - 128.).abs() < 90. && (t[2] - 128.).abs() < 90.;
    let i = all.iter().position(|t| near(t) && t[3] > 18.).unwrap();
    let [x, _, z, tall, ..] = all[i].map(f64::from);
    f.act("dig", &[x + 1.5, z, 3., 1.4]).unwrap();
    f.pass(10).unwrap();
    assert!(f.read("treesFalling").unwrap() > 0.);
    let mut other = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    other.load(&f.save().unwrap()).unwrap();
    f.pass(120).unwrap();
    other.pass(120).unwrap();
    assert!(f.save().unwrap() == other.save().unwrap());
    let tree = trees(&f)[i];
    println!(
        "a tree of {tall:.1} m lies {tree:?}, soil moved {:?}",
        f.read("soilMoved")
    );
    assert!(tree[9] == 0. && tree[5] > 0.9 && tree[7] > 0.7);
    assert!(f.read("soilMoved").unwrap() > calm);
    let after = soil(&f);
    println!("soil {before:.2} then {after:.2} m3");
    assert!((after - before).abs() < 0.05);
    // Cut another one. It falls to the side it is cut to.
    let i = trees(&f)
        .iter()
        .rposition(|t| near(t) && t[9] == 1.)
        .unwrap();
    let [x, _, z, ..] = all[i].map(f64::from);
    f.act("fell", &[x, z, 0., 1.]).unwrap();
    f.pass(120).unwrap();
    assert!(trees(&f)[i][8] > 0.99 && trees(&f)[i][5] > 0.8);
    assert!(f.act("fell", &[x, z, 0., 1.]).is_err());
}

#[test]
#[cfg_attr(debug_assertions, ignore = "takes minutes without --release")]
fn a_flood_cuts_the_banks_and_turns_brown() {
    let mud = |f: &Forest| {
        let (cloud, flow) = (f.field("silt").unwrap(), f.field("flow").unwrap());
        let wet = cloud.iter().zip(flow.chunks(4)).filter(|(_, f)| f[0] > 0.3);
        let (sum, n) = wet.fold((0., 0.), |(s, n), (c, _)| (s + c, n + 1.));
        sum / n
    };
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8], [120, 40]]");
    f.pass(1200).unwrap();
    let (clear, calm, before) = (mud(&f), f.read("soilMoved").unwrap(), soil(&f));
    f.pass(12000).unwrap();
    let (brown, moved) = (mud(&f), f.read("soilMoved").unwrap() - calm);
    println!("cloud {clear:.4} then {brown:.4} kg/m3, {moved:.2} m3 moved");
    assert!(brown > 5. * clear && moved > 0.5);
    assert!((soil(&f) - before).abs() < 0.1);
}

#[test]
fn crowns_hold_the_first_rain_and_drip_after_the_last() {
    let mut f = forest(4, "[[0, 0], [60, 60], [360, 0]]", "[[0, 1.8]]");
    f.pass(900).unwrap();
    assert_eq!(f.read("drip"), Some(0.));
    f.pass(2700).unwrap();
    let wet = f.read("drip").unwrap();
    f.pass(1200).unwrap();
    let later = f.read("drip").unwrap();
    println!("drip {wet:.1} mm/h when the rain ends, {later:.1} after two minutes");
    assert!(wet > 5. && later > 0. && later < wet);
}

#[test]
fn a_hole_throws_the_river_up() {
    let mut f = forest(1, "[[0, 0]]", "[[0, 1.8]]");
    f.pass(300).unwrap();
    let high = |f: &Forest| -> f32 {
        let spray = f.field("spray").unwrap();
        spray.chunks(2).fold(0., |a, v| a.max(v[0]))
    };
    println!("river {:.3} m", high(&f));
    assert!(high(&f) < 0.05, "a river at rest does not spray");
    // The deepest water of the middle row.
    let flow = f.field("flow").unwrap();
    let deep =
        (0..256).max_by(|&a, &b| flow[4 * (128 * 256 + a)].total_cmp(&flow[4 * (128 * 256 + b)]));
    let x = deep.unwrap() as f64 + 0.5;
    f.act("dig", &[x, 128.5, 3., 0.8]).unwrap();
    println!("hole {:.3} m", high(&f));
    assert!((0.6..=0.8001).contains(&high(&f)));
    // The walls of water that rush in meet, and in the end the river is quiet.
    f.pass(1).unwrap();
    let mut met = 0_f32;
    for _ in 0..40 {
        f.pass(1).unwrap();
        met = met.max(high(&f));
    }
    println!("rush {met:.3} m");
    assert!((0.01..0.8).contains(&met));
}

#[test]
fn says_what_it_is_and_refuses_nonsense() {
    let mut f = forest(4, "[[0, 0]]", "[[0, 1.8]]");
    let about: serde_json::Value = serde_json::from_str(&f.about()).unwrap();
    assert_eq!(about["universe"], "forest@0.1");
    for row in about["reads"].as_array().unwrap() {
        assert!(f.read(row["name"].as_str().unwrap()).is_some(), "{row}");
    }
    for row in about["fields"].as_array().unwrap() {
        let field = f.field(row["name"].as_str().unwrap()).unwrap();
        assert!(field.iter().all(|v| v.is_finite()), "{row}");
    }
    assert!(f.read("fire").is_none() && f.field("fire").is_none());
    let before = f.save().unwrap();
    for (name, values) in [
        ("rain", &[-1.][..]),
        ("rain", &[]),
        ("dig", &[0., 0., 0., 1.]),
        ("push", &[128., 128., f64::NAN, 0.]),
        ("fell", &[128., 128., 0., 0.]),
        ("dig", &[f64::NAN, 0., 1., 1.]),
        ("fire", &[1.]),
    ] {
        assert!(f.act(name, values).is_err());
    }
    assert!(before == f.save().unwrap());
    for (from, to) in [
        ("forest@0.1", "forest@0.2"),
        ("\"seed\"", "\"sead\""),
        ("[256, 256]", "[256, 0.5]"),
        ("[[0, 1.8]]", "[[5, 1.8]]"),
        ("0.25", "0.5"),
        ("[0.8, 2.4]", "[0.1, 2.4]"),
        ("9.81", "\"9.81\""),
    ] {
        assert!(Forest::open(&TEXT.replace(from, to)).is_err(), "{to}");
    }
}

#[cfg(feature = "instruments")]
#[test]
fn books_close_and_the_past_returns() {
    let mut f = forest(2, "[[0, 40], [900, 0]]", "[[0, 1.8]]");
    f.pass(700).unwrap();
    let past = f.save().unwrap();
    f.act("dig", &[100., 90., 8., 0.9]).unwrap();
    f.pass(12000).unwrap();
    let (last, tick) = (f.save().unwrap(), f.tick());
    // One digest per tick, and time and events of each law.
    let digests = f.books.digests.clone();
    assert_eq!(digests.len(), 12701);
    let whole: f64 = f.books.laws.iter().map(|l| l.0).sum();
    for (name, (seconds, events)) in physz_replay::forest::LAWS[..5].iter().zip(f.books.laws) {
        println!(
            "{name}: {:.0}% of {whole:.1} s, {events} events",
            100. * seconds / whole
        );
        assert!(seconds > 0.);
    }
    let moved = f.books.rain + f.books.inflow;
    // Every row had its turn since the rain ended, so all of it is booked.
    let fell = 256. * 256. * 0.04 / 3600. * 900.;
    assert!((f.books.rain - fell).abs() < 1e-6, "{}", f.books.rain);
    println!("residual {:e} m3 of {moved:.0} m3", f.residual());
    assert!(f.residual().abs() < 1e-9 * moved);
    // Forward again from the past gives the same history, acts included.
    let booked = f.books.rain + f.books.inflow + f.books.outflow;
    f.rewind(tick - 100.).unwrap();
    f.pass(100).unwrap();
    assert!(f.books.rain + f.books.inflow + f.books.outflow == booked);
    assert!(f.save().unwrap() == last && f.books.digests == digests);
    f.rewind(699.).unwrap();
    f.pass(1).unwrap();
    assert!(f.save().unwrap() == past && f.books.digests == digests[..701]);
    // Another history parts from this one at the tick after the act.
    f.act("rain", &[41.]).unwrap();
    f.pass(9).unwrap();
    let parts = f
        .books
        .digests
        .iter()
        .zip(&digests)
        .position(|(a, b)| a != b);
    assert_eq!(parts, Some(701));
    for wrong in [1e9, -5., f64::NAN] {
        assert!(f.rewind(wrong).is_err());
    }
}

/// Not a check. Prints what each law costs in the forest itself.
#[cfg(feature = "instruments")]
#[test]
#[ignore = "a measurement"]
fn what_each_law_costs() {
    for (rain, inflow) in [("[[0, 0]]", "[[0, 1.8]]"), ("[[0, 100]]", "[[0, 40]]")] {
        let mut f = forest(1, rain, inflow);
        f.pass(600).unwrap();
        let before = f.books.laws;
        f.pass(600).unwrap();
        let ms = |i: usize| (f.books.laws[i].0 - before[i].0) / 60. * 1000.;
        for (i, name) in physz_replay::forest::LAWS[..5].iter().enumerate() {
            println!("{name} {:.2} ms of one second", ms(i));
        }
        println!(
            "together {:.1} ms, rain {rain}, inflow {inflow}",
            (0..5).map(ms).sum::<f64>()
        );
    }
}
