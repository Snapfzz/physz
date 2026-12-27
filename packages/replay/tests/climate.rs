//! UNI-1 to UNI-4 and UNI-6 for forest@0.2: sun, air and what they do to the ground.
use physz_replay::forest::Forest;

const TEXT: &str = include_str!("../universes/forest-0.2.json");

fn forest(cell: u32, air: u32, change: &[(&str, &str)]) -> Forest {
    let mut text = TEXT
        .replace("[256, 256]", &format!("[{0}, {0}]", 256 / cell))
        .replace("\"cellM\": 1", &format!("\"cellM\": {cell}"))
        .replace("\"airCellM\": 8", &format!("\"airCellM\": {air}"));
    // Its morning belongs to its own cells and hour.
    if let Some(from) = text.find(",\n\t\t\"morning\"") {
        let to = from + text[from..].find("\"\n").unwrap() + 1;
        text.replace_range(from..to, "");
    }
    for (from, to) in change {
        assert!(text.contains(from), "{from}");
        text = text.replace(from, to);
    }
    Forest::open(&text).unwrap()
}
/// Mean of a part of the lowest air over some columns: C, humidity, g/m³ of mist.
fn low(f: &Forest, w: usize, at: impl Fn(usize) -> bool) -> [f64; 3] {
    let air = f.field("air").unwrap();
    let mut sum = [0.; 3];
    let mut n = 0.;
    for (_, row) in air
        .chunks_exact(6)
        .take(w * w)
        .enumerate()
        .filter(|(i, _)| at(*i))
    {
        (0..3).for_each(|k| sum[k] += f64::from(row[3 + k]));
        n += 1.;
    }
    sum.map(|s| s / n)
}

/// The sky of the description.
fn day() -> &'static str {
    let from = TEXT.find("\"sky\": [").unwrap();
    let long = TEXT[from..].find("],\n\t\t\"riverC").unwrap();
    &TEXT[from..from + long + 1]
}
/// The same kind of sky from four in the afternoon on, a day and a night.
fn evening(cloud: &str, wind: &str, damp: f64) -> String {
    let row = |hour: u32, c: f64, share: f64| {
        format!(
            "[{}, {c}, {:.2}, {wind}, {wind}, {cloud}]",
            hour * 3600,
            share + damp
        )
    };
    let rows = [
        row(0, 14., 0.5),
        row(4, 11., 0.65),
        row(12, 9., 0.7),
        row(16, 10., 0.65),
        row(22, 15., 0.5),
        row(26, 14., 0.5),
    ];
    format!("\"sky\": [{}]", rows.join(", "))
}
/// Cut every tree within `reach` of a place.
#[cfg(feature = "instruments")]
fn clear(f: &mut Forest, x: f64, z: f64, reach: f64) {
    for t in f.field("trees").unwrap().chunks_exact(10) {
        let (a, b) = (f64::from(t[0]), f64::from(t[2]));
        if t[9] > 0. && (a - x).hypot(b - z) < reach {
            f.act("fell", &[a, b, 1., 0.]).unwrap();
        }
    }
}

/// Writes the morning of forest-0.2.json: a clear, calm night over the same forest.
#[test]
#[ignore = "a tool that takes minutes"]
fn makes_the_morning() {
    let sky = evening("0", "1", 0.235);
    let start = ("\"startHour\": 7.5", "\"startHour\": 16");
    let mut f = forest(4, 8, &[start, (day(), sky.as_str())]);
    f.pass(155 * 3600).unwrap();
    let mut text = TEXT.to_string();
    if let Some(from) = text.find(",\n\t\t\"morning\"") {
        let to = from + text[from..].find("\"\n").unwrap() + 1;
        text.replace_range(from..to, "");
    }
    let end = text.rfind("\n\t}").unwrap();
    text.insert_str(
        end,
        &format!(",\n\t\t\"morning\": \"{}\"", f.morning().unwrap()),
    );
    std::fs::write("universes/forest-0.2.json", text).unwrap();
}

fn hash(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3)
    })
}

/// The script that WASM and C run too. See benchmarks/forest.ts.
#[test]
fn same_bits_in_every_build() {
    let mut f = Forest::open(TEXT).unwrap();
    f.pass(200).unwrap();
    f.act("wind", &[3., -2.]).unwrap();
    f.act("rain", &[60.]).unwrap();
    f.pass(200).unwrap();
    let expected = include_str!("../../../benchmarks/fixtures/forest-v0.2.txt").trim();
    assert_eq!(format!("{:016x}", hash(&f.save().unwrap())), expected);
}

#[test]
fn continues_from_a_save() {
    let mut a = forest(4, 16, &[]);
    a.act("wind", &[2., 1.]).unwrap();
    a.pass(777).unwrap();
    let state = a.save().unwrap();
    let mut b = forest(4, 16, &[]);
    b.load(&state).unwrap();
    a.pass(1000).unwrap();
    b.pass(1000).unwrap();
    assert!(a.save().unwrap() == b.save().unwrap());
    let end = state.len();
    let mut bad = state.clone();
    bad[end - 8..].copy_from_slice(&1e9_f64.to_le_bytes());
    for wrong in [&bad[..], &state[..end - 8]] {
        assert!(b.load(wrong).is_err());
    }
}

#[test]
fn says_what_it_is_and_refuses_nonsense() {
    let mut f = Forest::open(TEXT).unwrap();
    let about: serde_json::Value = serde_json::from_str(&f.about()).unwrap();
    assert_eq!(about["universe"], "forest@0.2");
    for row in about["reads"].as_array().unwrap() {
        assert!(f.read(row["name"].as_str().unwrap()).is_some(), "{row}");
    }
    for row in about["fields"].as_array().unwrap() {
        let field = f.field(row["name"].as_str().unwrap()).unwrap();
        assert!(field.iter().all(|v| v.is_finite()), "{row}");
    }
    // It opens on a morning with mist.
    assert!(f.read("mist").unwrap() > 100.);
    for wind in [&[13., 0.][..], &[1.], &[f64::NAN, 0.]] {
        assert!(f.act("wind", wind).is_err());
    }
    for (from, to) in [
        ("forest@0.2", "forest@0.1"),
        ("\"latitudeDeg\": 47", "\"latitudeDeg\": 97"),
        ("\"airCellM\": 8", "\"airCellM\": 7"),
        ("\"airTopM\": 128", "\"airTopM\": 100"),
        ("[1800, 10, 0.885", "[0, 10, 0.885"),
        ("[1800, 10, 0.885", "[1800, 10, 1.9"),
        ("\"stomataMps\"", "\"stomata\""),
        ("\"morning\": \"", "\"morning\": \"AAAA"),
        ("\"morning\": \"", "\"morning\": \"?"),
    ] {
        assert!(TEXT.contains(from), "{from}");
        assert!(Forest::open(&TEXT.replacen(from, to, 1)).is_err(), "{to}");
    }
}

/// Water and warmth, with rain, wind, a dug hole and trees that lose their hold.
#[cfg(feature = "instruments")]
#[test]
fn books_close_and_the_past_returns() {
    let mut f = forest(4, 16, &[("\"startHour\": 7.5", "\"startHour\": 10")]);
    f.pass(6000).unwrap();
    f.act("rain", &[30.]).unwrap();
    f.act("wind", &[4., 3.]).unwrap();
    f.pass(3000).unwrap();
    f.act("rain", &[0.]).unwrap();
    clear(&mut f, 100., 100., 25.);
    f.pass(9333).unwrap();
    let [lost, came] = f.warmth().unwrap();
    let moved = f.books.rain + f.books.inflow;
    println!(
        "water {:e} m3 of {moved:.0}, warmth {lost:e} J of {came:e}",
        f.residual()
    );
    assert!(f.residual().abs() < 1e-9 * moved);
    assert!(lost.abs() < 1e-9 * came.abs());
    let (last, tick) = (f.save().unwrap(), f.tick());
    f.rewind(tick - 100.).unwrap();
    f.pass(100).unwrap();
    assert!(f.save().unwrap() == last);
    let [lost, again] = f.warmth().unwrap();
    assert!(lost.abs() < 1e-9 * again.abs() && (again - came).abs() < 1e-9 * came.abs());
}

/// A day over trees and over a clearing of 40 m, after the limits of RESEARCH.md. AIR sets
/// the cells of the air.
#[cfg(feature = "instruments")]
#[test]
#[ignore = "takes minutes; run it when the climate changes"]
fn a_day_under_trees_and_in_a_clearing() {
    let air: u32 = std::env::var("AIR").map_or(16, |a| a.parse().unwrap());
    let w = 256 / air as usize;
    let (x, z) = (40., 128.);
    let here = |i: usize| {
        let at = |k: usize| (k as f64 + 0.5) * f64::from(air);
        (at(i % w) - x).hypot(at(i / w) - z) < 14.
    };
    let run = |cut: bool| {
        let mut f = forest(8, air, &[]);
        if cut {
            clear(&mut f, x, z, 20.);
        }
        let mut was = [0.; 4];
        let mut rows = Vec::new();
        for _ in 0..23 {
            // Means over the hour, as eddies come and go.
            let mut here_now = [0.; 3];
            for _ in 0..12 {
                f.pass(3000).unwrap();
                let now = low(&f, w, here);
                (0..3).for_each(|k| here_now[k] += now[k] / 12.);
            }
            let kept = f.kept().unwrap();
            let share = (kept[0] - was[0]) / (kept[1] - was[1]);
            let mist = low(&f, w, |_| true)[2];
            rows.push((f.read("hour").unwrap(), here_now, share, mist));
            was = kept;
        }
        (rows, [was[2], was[3]].map(|m3| m3 / 65.536))
    };
    let ((under, [floor, all]), (open, _)) = std::thread::scope(|s| {
        let cut = s.spawn(|| run(true));
        (run(false), cut.join().unwrap())
    });
    let mut most = [f64::MIN, f64::MIN];
    for ((hour, a, share, mist), (_, b, ..)) in under.iter().zip(&open) {
        println!(
            "{hour:4.1} h: trees {:.2} C {:.0}%, clearing {:.2} C {:.0}%, floor keeps {:.0}%, mist {mist:.3} g/m3",
            a[0],
            a[1] * 100.,
            b[0],
            b[1] * 100.,
            share * 100.
        );
        if (11. ..16.).contains(hour) {
            most[0] = most[0].max(b[0] - a[0]);
        }
        if *hour < 4.6 {
            most[1] = most[1].max(a[0] - b[0]);
        }
    }
    println!(
        "clearing warmer by {:.2} C by day, colder by {:.2} C before dawn, floor gives {floor:.2} mm, {all:.2} mm leave",
        most[0], most[1]
    );
}

/// Mist comes from water that left the ground, the leaves and the river.
#[test]
#[ignore = "takes minutes; run it when the climate changes"]
fn no_mist_without_water_from_the_forest() {
    let air: u32 = std::env::var("AIR").map_or(16, |a| a.parse().unwrap());
    let sky = evening("0", "1", 0.235);
    let night = |sealed: bool| {
        let mut change = vec![
            ("\"startHour\": 7.5", "\"startHour\": 16"),
            (day(), sky.as_str()),
        ];
        if sealed {
            change.extend([
                ("\"litterSPerM\": 400", "\"litterSPerM\": 100000"),
                ("\"stomataMps\": 0.004", "\"stomataMps\": 0"),
                ("[[0, 1.8]]", "[[0, 0]]"),
            ]);
        }
        let mut f = forest(8, air, &change);
        let mut most = 0_f64;
        for _ in 0..13 {
            f.pass(36000).unwrap();
            most = most.max(low(&f, 256 / air as usize, |_| true)[2]);
        }
        most
    };
    let [free, sealed] = std::thread::scope(|s| {
        [false, true]
            .map(|sealed| s.spawn(move || night(sealed)))
            .map(|t| t.join().unwrap())
    });
    println!("mist in the lowest air {free:.3} g/m3, sealed {sealed:.4} g/m3");
    assert!(free > 0.01 && sealed < 0.1 * free);
}
