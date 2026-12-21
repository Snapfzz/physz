use physz_core::ledger::{Inventory, Ledger, Record, Representation};
use physz_core::region::{Exchange, Provider, Region, RegionError};

fn storage(mass: i64) -> Ledger {
    let cell = Record {
        owner: 1,
        revision: 1,
        kind: Representation::Cell,
        count: 1,
        resolution_um: 1000,
        inventory: Inventory::from([mass, 0, 0, 0, 0]),
        uncertainty: Inventory::default(),
    };
    Ledger::new(Inventory::default(), &[(1, cell), (2, cell), (3, cell)]).unwrap()
}

fn link(id: u64, period: u32) -> Provider {
    Provider {
        id,
        revision: 1,
        from: id,
        to: id + 1,
        period,
        stability_limit: 4,
    }
}

fn region(slow: u32) -> Region {
    Region::new(
        120.try_into().unwrap(),
        4,
        storage(100000),
        &[link(2, slow), link(1, 1)],
        8,
    )
    .unwrap()
}

fn transfers(world: &Region) -> Vec<Exchange> {
    world
        .plan()
        .unwrap()
        .into_iter()
        .map(|window| {
            let dt = (window.end - window.start) as i64;
            let rate = window.provider.id as i64;
            Exchange {
                window,
                amount: Inventory::from([rate * dt, 2 * dt, -dt, 3 * dt, 0]),
                converged: true,
            }
        })
        .collect()
}

#[test]
fn fine_grid_matches_subcycling_and_checkpoint_restart() {
    let mut fine = region(1);
    let mut multi = region(4);
    assert_eq!(multi.plan().unwrap().len(), 5);
    let mut restart = multi.clone();
    for boundary in 1..=300 {
        let expected = fine.commit(&transfers(&fine)).unwrap();
        let batch = transfers(&multi);
        assert_eq!(multi.commit(&batch).unwrap(), expected);
        assert_eq!(restart.commit(&batch).unwrap(), expected);
        assert_eq!(multi.ledger().tick(), boundary * 4);
        assert_eq!(expected.len(), 3);
        assert!(expected.iter().all(|r| r.residual == [0; 5]));
        for id in 1..=3 {
            assert_eq!(fine.ledger().read(id), multi.ledger().read(id));
            assert_eq!(restart.ledger().read(id), multi.ledger().read(id));
        }
        restart = multi.clone();
    }
    assert_eq!(
        multi.ledger().read(3).unwrap().inventory,
        Inventory::from([102400, 2400, -1200, 3600, 0])
    );
}

#[test]
fn rejected_intervals_do_not_advance_time_or_inventory() {
    let mut world = region(4);
    let batch = transfers(&world);
    let before = world.ledger().read(1);
    assert_eq!(world.commit(&batch[..4]), Err(RegionError::Interval));
    for i in 0..7 {
        let mut bad = batch.clone();
        match i {
            0 => bad[4].converged = false,
            1 => bad[4].window.provider.revision = 2,
            2 => bad[4] = bad[3],
            3 => bad[3].amount.energy = i64::MAX,
            4 => bad[0].window.hz = 60.try_into().unwrap(),
            5 => bad[0].window.provider.to = 3,
            _ => bad[0].amount.mass = 100001,
        }
        assert!(world.commit(&bad).is_err());
        assert_eq!(world.ledger().tick(), 0);
        assert_eq!(world.ledger().read(1), before);
    }
    world.commit(&batch).unwrap();
    assert_eq!(world.commit(&batch), Err(RegionError::Interval));
    assert_eq!(world.ledger().tick(), 4);
}

#[test]
fn future_inflow_cannot_cover_an_earlier_shortfall() {
    let mut late = Region::new(
        120.try_into().unwrap(),
        4,
        storage(4),
        &[link(1, 4), link(2, 1)],
        5,
    )
    .unwrap();
    assert!(matches!(
        late.commit(&transfers(&late)),
        Err(RegionError::Unresolved(_))
    ));
    let mut simultaneous = Region::new(
        120.try_into().unwrap(),
        1,
        storage(1),
        &[link(2, 1), link(1, 1)],
        2,
    )
    .unwrap();
    simultaneous.commit(&transfers(&simultaneous)).unwrap();
    assert_eq!(simultaneous.ledger().read(2).unwrap().inventory.mass, 0);
}

#[test]
fn invalid_cadences_and_duplicate_authorities_fail_at_creation() {
    for providers in [
        vec![link(1, 0)],
        vec![link(1, 3)],
        vec![link(1, 8)],
        vec![link(1, 1), link(1, 2)],
        vec![link(1, 1), link(2, 1)],
    ] {
        assert!(Region::new(120.try_into().unwrap(), 8, storage(1), &providers, 8).is_err());
    }
}
