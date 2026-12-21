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
