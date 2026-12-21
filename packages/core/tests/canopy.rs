use physz_core::canopy::{water, wind};
use physz_core::ledger::{Inventory, Ledger, Record, Representation};
use physz_core::region::{Provider, Region};

#[test]
fn rainfall_closes_across_wet_dry_and_saturated_intervals() {
    let mut stored = 0;
    for (rain, demand, expected) in [(100, 0, 50), (200, 10, 90), (100, 0, 100), (0, 150, 0)] {
        let w = water(stored, 100, rain, 500000, demand).unwrap();
        assert_eq!(w.retained, expected);
        assert_eq!(
            stored + rain,
            w.throughfall + w.drainage + w.evaporation + w.retained
        );
        assert_eq!(w.intercepted, rain / 2);
        stored = w.retained;
    }
    assert_eq!(water(0, 0, 500, 0, 10).unwrap().throughfall, 500);
    assert_eq!(water(100, 100, 500, 1000000, 0).unwrap().drainage, 500);
    assert_eq!(
        water(i64::MAX, i64::MAX, i64::MAX, 1000000, 0)
            .unwrap()
            .drainage,
        i64::MAX
    );
    assert!(water(101, 100, 0, 0, 0).is_none());
    assert!(water(0, 0, -1, 0, 0).is_none());
}

#[test]
fn air_and_fixed_support_share_one_impulse() {
    for (speed, area, expected) in [
        (0, 1., 0),
        (2, 0., 0),
        (2, 1., 1000000),
        (-2, 1., -1000000),
        (2, 3., 1500000),
    ] {
        let mut cell = Record {
            owner: 1,
            revision: 1,
            kind: Representation::Cell,
            count: 1,
            resolution_um: 1000,
            inventory: Inventory::from([1000000, 0, speed * 1000000, 0, 0]),
            uncertainty: Inventory::default(),
        };
        let air = cell;
        cell.inventory.momentum = [0; 3];
        let ledger = Ledger::new(Inventory::default(), &[(1, air), (2, cell)]).unwrap();
        let link = Provider {
            id: 1,
            revision: 1,
            from: 1,
            to: 2,
            period: 1,
            stability_limit: 1,
        };
        let mut region = Region::new(1.try_into().unwrap(), 1, ledger, &[link], 1).unwrap();
        let window = region.plan().unwrap()[0];
        assert!(wind(&region, window, 1., f64::NAN).is_none());
        if speed == 2 && area == 1.0 {
            use physz_core::canopy::moving_wind;
            let response = |rows: &[f64]| {
                moving_wind(&region, window, 1., area, rows)
                    .unwrap()
                    .amount
                    .momentum[0]
            };
            assert_eq!(response(&[1., 2., 0.]), 0);
            assert_eq!(response(&[1., -1., 0., 3., 3., 0.]), 0);
            assert_eq!(response(&[1., 4., 0.]), -1000000);
            assert_eq!(response(&[1., -2., 0.]), 2666667);
            assert!(moving_wind(&region, window, 1., area, &[0., 0., 0.]).is_none());
        }
        let impulse = wind(&region, window, 1., area).unwrap();
        region.commit(&[impulse]).unwrap();
        assert_eq!(
            region.ledger().read(2).unwrap().inventory.momentum,
            [expected, 0, 0]
        );
        assert_eq!(
            region.ledger().read(1).unwrap().inventory.momentum,
            [speed * 1000000 - expected, 0, 0]
        );
        assert!(wind(&region, window, 1., area).is_none());
    }
}

#[test]
fn stand_shares_preserve_signed_totals_and_identity() {
    use physz_core::canopy::refine;
    let fixture: Vec<i64> = include_str!("../../../benchmarks/fixtures/canopy-shares-v1.txt")
        .split_whitespace()
        .map(|word| word.parse().unwrap())
        .collect();
    let (trees, rest) = fixture.split_at(9);
    let (totals, expected) = rest.split_at(4);
    let shares = refine(trees, totals).unwrap();
    assert_eq!(shares, expected);
    let rows = shares.as_chunks::<5>().0;
    assert_eq!(rows[0], [7, 50, 0, 0, 0]);
    assert_eq!(rows[1][0], 9);
    assert_eq!(rows[2][0], 12);
    for (i, total) in totals.iter().enumerate() {
        assert_eq!(rows.iter().map(|row| row[i + 1]).sum::<i64>(), *total);
    }
    for bad in [
        &[7, 1, 1, 7, 1, 1][..],
        &[1, 0, 0],
        &[1, 1],
        &[1, 1, i64::MAX, 2, 1, 1],
    ] {
        assert!(refine(bad, totals).is_none());
    }
}

#[test]
fn cantilever_uses_mean_lateral_force_and_limits_elastic_travel() {
    use physz_core::canopy::stem;
    let hz = 1.try_into().unwrap();
    let wood = [2., 0.1, 1e9, 1e6];
    let [m, limit, dx, dz, over] = stem(&wood, &[3_000_000, 123, 4_000_000], hz).unwrap();
    assert_eq!((m, over), (10., 0.));
    assert!((limit - 98.17477042468104).abs() < 1e-10);
    assert!((dx - 0.001629746617261008).abs() < 1e-12);
    assert!((dz / dx - 4. / 3.).abs() < 1e-12);
    let high = stem(&wood, &[-50_000_000, 0, 0], hz).unwrap();
    assert_eq!(high[4], 1.);
    assert!(high[2] < 0.);
    assert_eq!(
        high,
        stem(&wood, &[-25_000_000, 0, 0], 2.try_into().unwrap()).unwrap()
    );
    assert!(stem(&[2., 0.1, 0., 1e6], &[0; 3], hz).is_none());
    assert!(stem(&[2., 0.1, 1e3, 1e6], &[1000000, 0, 0], hz).is_none());
}

#[test]
fn sway_matches_quarter_period_critical_decay_and_step_refinement() {
    use physz_core::canopy::sway;
    let run = |hz: u32, damping: f64| {
        let mut state = [0.0; 4];
        for _ in 0..hz / 4 {
            state = sway(
                &state,
                &[0.01, -0.02],
                2.,
                1.,
                damping,
                hz.try_into().unwrap(),
            )
            .unwrap();
        }
        state
    };
    let free = run(120, 0.);
    assert!((free[0] - 0.01).abs() < 1e-14);
    assert!((free[3] + 0.02 * std::f64::consts::TAU).abs() < 1e-14);
    let a = std::f64::consts::FRAC_PI_2;
    assert!((run(120, 1.)[0] - 0.01 * (1. - (1. + a) * (-a).exp())).abs() < 1e-14);
    for (x, y) in run(60, 0.05).into_iter().zip(run(240, 0.05)) {
        assert!((x - y).abs() < 1e-13);
    }
    let hz = 60.try_into().unwrap();
    assert!(sway(&[0.; 4], &[0.; 2], 2., 30., 0., hz).is_none());
    assert!(sway(&[0.; 4], &[0.; 2], 2., 1., 1.1, hz).is_none());
}

#[test]
fn coupled_canopy_exchange() {
    let mut words = vec![0; 5];
    for (i, mass) in [300, 0, 0, 0, 1000000, 1000].into_iter().enumerate() {
        let px = if i == 4 { 2000000 } else { 0 };
        words.extend([
            i as i64 + 1,
            7,
            1,
            4,
            1,
            1000,
            mass,
            0,
            px,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
        ]);
    }
    let mut ledger = physz_core::ledger::PackedLedger::new(&words).unwrap();
    let input = [1, 7, 2, 7, 3, 7, 4, 7, 5, 7, 6, 7, 150, 100, 600000, 10];
    let cases = include_str!("../../../benchmarks/fixtures/canopy-exchange-v1.txt");
    assert_eq!(cases.lines().count(), 2);
    for (i, line) in cases.lines().enumerate() {
        let expected: Vec<i64> = line
            .split_whitespace()
            .map(|w| w.parse().unwrap())
            .collect();
        let plan = ledger.canopy(&input, 1, 1., 1.).unwrap();
        assert_eq!(plan[..8], expected[..8]);
        let mut request = vec![i as i64, i as i64 + 1];
        request.extend_from_slice(&plan[8..]);
        ledger.commit(&request).unwrap();
        assert_eq!(
            [
                ledger.read(3).unwrap()[6],
                ledger.read(4).unwrap()[6],
                ledger.read(5).unwrap()[8]
            ],
            expected[8..]
        );
    }
    assert!(ledger.canopy(&input, 1, 1., 1.).is_none());
}

#[test]
fn stem_load_release_and_reversal() {
    use physz_core::canopy::{stem, sway};
    let cases = include_str!("../../../benchmarks/fixtures/stem-v1.txt");
    assert_eq!(cases.lines().count(), 3);
    let mut state = [0.; 4];
    let hz = 4.try_into().unwrap();
    for line in cases.lines() {
        let mut words = line.split_whitespace();
        let load: [i64; 3] = std::array::from_fn(|_| words.next().unwrap().parse().unwrap());
        let result = stem(&[2., 0.1, 1e9, 1e6], &load, hz).unwrap();
        state = sway(&state, &result[2..4], 2., 1., 0., hz).unwrap();
        for actual in result.into_iter().chain(state) {
            let expected: f64 = words.next().unwrap().parse().unwrap();
            assert!((actual - expected).abs() <= 1e-12);
        }
        assert!(words.next().is_none());
    }
}
