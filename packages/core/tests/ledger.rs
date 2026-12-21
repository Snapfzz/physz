use physz_core::ledger::{Change, Fault, Inventory, Ledger, Record, Representation::*};

fn water() -> Record {
    Record {
        owner: 1,
        revision: 7,
        kind: Droplet,
        count: 1_000_000,
        resolution_um: 1000,
        inventory: Inventory {
            mass: 500_000,
            energy: 10,
            momentum: [1, -2, 3],
        },
        uncertainty: Inventory::default(),
    }
}

fn conversion(parcel: u64) -> Change {
    Change {
        parcel,
        from_owner: 1,
        next: Record {
            owner: 2,
            revision: 8,
            kind: Cell,
            count: 64,
            resolution_um: 20000,
            inventory: Inventory {
                mass: 499_998,
                energy: 17,
                momentum: [-1, 2, 3],
            },
            ..water()
        },
        flux: Inventory {
            mass: -2,
            energy: 7,
            momentum: [-2, 4, 0],
        },
    }
}

#[test]
fn transfer_once_with_signed_flux_and_replay() {
    let run = || {
        let mut book = Ledger::new(Inventory::default(), &[(1, water()), (2, water())]).unwrap();
        assert_eq!(book.counts()[&Droplet], 2_000_000);
        let changes = [conversion(2)];
        let receipts = book.commit(0, 10, &changes).unwrap();
        assert_eq!(receipts[0].previous, water());
        assert_eq!(receipts[0].residual, [0; 5]);
        assert_eq!(book.counts()[&Droplet], 1_000_000);
        assert_eq!(book.counts()[&Cell], 64);
        assert_eq!(book.commit(0, 10, &changes), Err(Fault::Interval));
        assert_eq!(book.commit(10, 11, &changes), Err(Fault::WrongOwner(2)));
        receipts
    };
    assert_eq!(run(), run());
}

#[test]
fn late_failure_never_publishes_partial_conversions() {
    let mut book = Ledger::new(Inventory::default(), &[(1, water()), (2, water())]).unwrap();
    let a = conversion(1);
    assert_eq!(book.commit(0, 1, &[a, a]), Err(Fault::Duplicate(1)));
    assert_eq!(
        book.commit(0, 1, &[a, conversion(3)]),
        Err(Fault::Missing(3))
    );
    for i in 0..6 {
        let mut bad = conversion(2);
        match i {
            0 => bad.flux.mass = i64::MIN,
            1 => bad.next.inventory.energy = i64::MAX,
            2..=4 => bad.next.inventory.momentum[i - 2] += 1,
            _ => bad.next.uncertainty.mass = 1,
        }
        assert_eq!(book.commit(0, 1, &[a, bad]), Err(Fault::Budget(2)));
        assert_eq!(book.tick(), 0);
        assert_eq!(book.read(1), Some(water()));
        assert_eq!(book.read(2), Some(water()));
    }
}

#[test]
fn distinct_counts_and_budget_boundary() {
    let mut initial = Vec::new();
    for (id, kind) in [Body, Droplet, Particle, MeshElement, Cell]
        .into_iter()
        .enumerate()
    {
        initial.push((id as u64 + 1, Record { kind, ..water() }));
    }
    let budget = Inventory {
        mass: 1,
        ..Inventory::default()
    };
    let mut book = Ledger::new(budget, &initial).unwrap();
    assert_eq!(book.counts().len(), 5);
    let mut change = conversion(2);
    change.next.inventory.mass += 1;
    assert_eq!(book.commit(0, 1, &[change]).unwrap()[0].residual[0], 1);
    assert_eq!(book.counts()[&Cell], 1_000_064);
    assert!(!book.counts().contains_key(&Droplet));
}

#[test]
fn packed_counts_v1() {
    let mut lines = include_str!("../../../benchmarks/fixtures/ledger-counts-v1.txt").lines();
    let input: Vec<i64> = lines
        .next()
        .unwrap()
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let expected: Vec<u64> = lines
        .next()
        .unwrap()
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let mut ledger = physz_core::ledger::PackedLedger::new(&input).unwrap();
    assert_eq!(ledger.counts().as_slice(), expected);
    let mut edits = vec![0, 1];
    for id in [3, 4] {
        let mut record = ledger.read(id).unwrap();
        record[3] = 4;
        record[4] = 10;
        edits.extend([id, 1]);
        edits.extend(&record[1..]);
        edits.extend([0; 5]);
    }
    edits[25] = 2;
    assert!(ledger.commit(&edits).is_none());
    assert_eq!(ledger.counts().as_slice(), expected);
    edits[25] = 1;
    ledger.commit(&edits).unwrap();
    assert_eq!(ledger.counts(), [1, 0, 1000000, 0, 5, 0, 12, 0, 84, 0]);
}

#[test]
fn binding_v1() {
    let rows: Vec<Vec<i64>> = include_str!("../../../benchmarks/fixtures/ledger-v1.txt")
        .lines()
        .map(|s| s.split_whitespace().map(|v| v.parse().unwrap()).collect())
        .collect();
    let mut ledger = physz_core::ledger::PackedLedger::new(&rows[0]).unwrap();
    let id = rows[0][5];
    let before = ledger.read(id);
    let mut bad = rows[1].clone();
    bad[23] = i64::MIN;
    assert!(ledger.commit(&bad).is_none());
    assert_eq!(ledger.read(id), before);
    assert_eq!(ledger.commit(&rows[1]).unwrap(), rows[2]);
    assert!(ledger.commit(&rows[1]).is_none());
    assert_eq!(ledger.read(id).unwrap().as_slice(), rows[3]);
}

#[test]
fn static_basin_checks_inventory_before_proposing_overflow() {
    use physz_core::ledger::PackedLedger;
    let mut initial = [
        0,
        0,
        0,
        0,
        0,
        9,
        7,
        1,
        4,
        1,
        1000,
        48000000000,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
    ];
    let input = [4., 4., 3., 1000., 9.81, 1., 1., 2., 0.5, 3., 1., 2., 0.5];
    let strict = PackedLedger::new(&initial).unwrap();
    assert!(strict.basin(9, 7, &input).is_none());
    let tiny = [4., 4., 3. - 1e-11, 1000., 9.81];
    assert!(strict.basin(9, 7, &tiny).is_none());
    initial[0] = 1;
    let ledger = PackedLedger::new(&initial).unwrap();
    let unresolved = ledger.basin(9, 7, &tiny).unwrap();
    assert_eq!(unresolved[17], 0);
    assert_eq!(unresolved[12], 1);
    assert_eq!(ledger.basin(9, 7, &input).unwrap()[17], -1047197551);
    assert_eq!(ledger.read(9).unwrap()[6], 48000000000);
    for i in 12..16 {
        initial[i] = 1;
        assert!(
            PackedLedger::new(&initial)
                .unwrap()
                .basin(9, 7, &input)
                .is_none()
        );
        initial[i] = 0;
    }
}

#[test]
fn paired_route_conserves_mass_and_rejects_invalid_receivers() {
    use physz_core::ledger::PackedLedger;
    let mut initial = [
        1,
        0,
        0,
        0,
        0,
        9,
        7,
        1,
        4,
        1,
        1000,
        48000000000,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        10,
        8,
        1,
        4,
        1,
        1000,
        100000000,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
    ];
    let mut book = PackedLedger::new(&initial).unwrap();
    let mut geometry = [
        2., 1., 1., 4., 4., 3., 1000., 9.81, 1., 1., 2., 0.5, 3., 1., 2., 0.5,
    ];
    let ids = [9, 7, 10, 8];
    assert!(book.route(&[9, 7, 9, 7], &geometry).is_none());
    assert!(book.route(&[9, 7, 10, 7], &geometry).is_none());
    geometry[0] = 1.;
    assert!(book.route(&ids, &geometry).is_none());
    geometry[0] = 2.;
    let rows = book.route(&ids, &geometry).unwrap();
    assert_eq!(rows[17], -1047197551);
    assert_eq!(rows[39], -rows[17]);
    assert_eq!(rows[34], 1);
    let mut words = vec![0, 1];
    words.extend(rows);
    book.commit(&words).unwrap();
    assert_eq!(
        book.read(9).unwrap()[6] + book.read(10).unwrap()[6],
        48100000000
    );
    assert_eq!(book.route(&ids, &geometry).unwrap()[39], 0);
    initial[32] = 1;
    assert!(
        PackedLedger::new(&initial)
            .unwrap()
            .route(&ids, &geometry)
            .is_none()
    );
}
