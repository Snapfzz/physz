//! Wood in forest@0.3: what lies still, what a flood takes along, and what a hand moves.
use physz_replay::forest::Forest;

fn open() -> Forest {
    Forest::open(include_str!("../universes/forest-0.3.json")).unwrap()
}
fn wood(f: &Forest) -> Vec<[f32; 8]> {
    f.field("wood").unwrap().as_chunks::<8>().0.to_vec()
}
fn far(a: &[f32], b: &[f32]) -> f32 {
    ((a[0] - b[0]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

#[test]
fn lies_still_until_someone_pushes_it_and_then_moves_that_way() {
    let mut f = open();
    let start = wood(&f);
    assert_eq!(start.len(), 460);
    f.pass(100).unwrap();
    assert!(wood(&f) == start && f.read("woodMoving") == Some(0.));
    // A branch of a few kilograms, shoved across its axis.
    let k = start
        .iter()
        .position(|w| w[6] < 1.5 && w[7] > 0.05)
        .unwrap();
    let w = start[k];
    let (x, z) = (f64::from(w[0]), f64::from(w[2]));
    let (a, b) = (f64::from(-w[5]), f64::from(w[3]));
    f.act("push", &[x, z, 20. * a, 20. * b]).unwrap();
    f.pass(3).unwrap();
    let went = wood(&f)[k];
    let along = f64::from(went[0] - w[0]) * a + f64::from(went[2] - w[2]) * b;
    assert!(along > 0.2, "{along}");
    f.pass(200).unwrap();
    assert_eq!(f.read("woodMoving"), Some(0.));
    assert!(f.act("push", &[-9., -9., 1., 0.]).is_err());
}

#[test]
fn a_flood_takes_logs_and_a_fallen_tree_along_and_a_save_brings_them_back() {
    let mut f = open();
    let start = wood(&f);
    // Trees that fall across the river, from its banks.
    let flow = f.field("flow").unwrap();
    let wet = |x: f32, z: f32| x < 256. && flow[4 * (z as usize * 256 + x as usize)] > 0.2;
    let trees = f.field("trees").unwrap();
    let cut: Vec<usize> = (trees.chunks_exact(10).enumerate())
        .filter(|(_, t)| t[3] > 15. && (3..12).filter(|&d| wet(t[0] + d as f32, t[2])).count() > 3)
        .map(|(k, _)| k)
        .take(8)
        .collect();
    assert_eq!(cut.len(), 8);
    for &k in &cut {
        let at = [10 * k, 10 * k + 2].map(|i| f64::from(trees[i]));
        f.act("fell", &[at[0], at[1], 1., 0.]).unwrap();
    }
    f.pass(150).unwrap();
    let down = f.field("trees").unwrap();
    for &k in &cut {
        let t = &down[10 * k..10 * k + 10];
        assert!(t[9] == 0. && t[5] > 0.8, "tree {k} hangs at {}", t[5]);
        // It lies where it fell, about its own foot.
        assert!(far(t, &trees[10 * k..]) < 3., "tree {k}");
    }
    let early = f.save().unwrap();
    f.act("inflow", &[40.]).unwrap();
    f.pass(1200).unwrap();
    let after = wood(&f);
    let gone = (after.iter().zip(&start)).filter(|(a, b)| far(&a[..], &b[..]) > 1.);
    assert!(gone.count() >= 10);
    let now = f.field("trees").unwrap();
    let went = (cut.iter())
        .map(|k| far(&now[10 * k..], &down[10 * k..]))
        .fold(0., f32::max);
    assert!(went > 1., "no tree drifts: {went}");
    // Another forest takes the state on, and this one goes back to where trees stood.
    let mut g = open();
    let late = f.save().unwrap();
    g.load(&late).unwrap();
    f.pass(20).unwrap();
    g.pass(20).unwrap();
    assert!(f.save().unwrap() == g.save().unwrap());
    f.load(&early).unwrap();
    assert!(f.save().unwrap() == early && f.field("trees").unwrap() == down);
    let mut bad = late.clone();
    let last = bad.len() - 8;
    bad[last..].copy_from_slice(&2.5_f64.to_le_bytes());
    assert!(g.load(&bad).is_err());
    assert!(g.load(&late[..late.len() - 8]).is_err());
}

#[test]
fn a_crown_in_the_river_slows_the_water_backs_it_up_and_sends_it_round() {
    for inflow in [1.8, 12.] {
        let mut same = open();
        same.act("inflow", &[inflow]).unwrap();
        same.pass(900).unwrap();
        let mut f = open();
        f.load(&same.save().unwrap()).unwrap();
        // This one stands 12 m from the middle, so its limbs reach the water and its stem does not.
        f.act("fell", &[116.862434, 99.70029, 1., 0.]).unwrap();
        same.pass(400).unwrap();
        f.pass(400).unwrap();
        let [was, now] = [("flow", &same), ("flow", &f)].map(|(name, of)| of.field(name).unwrap());
        let deep = |x: usize, z: usize| was[4 * (z * 256 + x)];
        let speed = |f: &[f32], x: usize, z: usize| {
            let i = 4 * (z * 256 + x);
            f[i + 1].hypot(f[i + 2])
        };
        // Its limbs begin 11 m from the foot.
        let wet = |z: usize| (117..140).filter(move |&x| deep(x, z) > 0.1);
        let mean = |f: &[f32], from: usize, to: usize| {
            let of = wet(100).filter(|x| (from..to).contains(x));
            let (sum, n) = of.fold((0., 0.), |(s, n), x| (s + speed(f, x, 100), n + 1.));
            sum / n
        };
        let slows = mean(&now, 129, 140) / mean(&was, 129, 140);
        let round = mean(&now, 117, 128) / mean(&was, 117, 128);
        let (rise, n) = wet(97).fold((0., 0.), |(s, n), x| {
            (s + now[4 * (97 * 256 + x)] - deep(x, 97), n + 1.)
        });
        let rise = rise / n;
        println!(
            "{inflow} m3/s: in the crown {slows:.2}, beside it {round:.2} of the speed, {:.1} cm higher upstream, {} moving",
            100. * rise,
            f.read("woodMoving").unwrap()
        );
        assert!((0.4..0.95).contains(&slows) && round > slows + 0.05);
        assert!((0.002..0.4).contains(&rise));
        #[cfg(feature = "instruments")]
        assert!(f.residual().abs() < 1e-6, "{} m³", f.residual());
    }
}
