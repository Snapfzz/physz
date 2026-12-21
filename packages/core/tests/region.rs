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
        let bytes = multi.checkpoint();
        restart = region(4).restore(boundary * 4, &bytes).unwrap();
        assert_eq!(restart.checkpoint(), bytes);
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

#[test]
fn checkpoint_rejects_malformed_or_incompatible_state() {
    let mut source = region(4);
    source.commit(&transfers(&source)).unwrap();
    let bytes = source.checkpoint();
    let template = region(4);
    assert!(template.restore(3, &bytes).is_err());
    assert!(template.restore(8, &bytes).is_err());
    assert!(region(1).restore(4, &bytes).is_err());
    for n in 0..bytes.len() {
        assert!(template.restore(4, &bytes[..n]).is_err());
        let mut damaged = bytes.clone();
        damaged[n] ^= 1;
        assert!(template.restore(4, &damaged).is_err());
    }
    let mut extended = bytes.clone();
    extended.push(0);
    assert!(template.restore(4, &extended).is_err());
    assert_eq!(template.ledger().tick(), 0);
    assert_eq!(source.checkpoint(), bytes);
}

use std::collections::BTreeMap;

fn save(world: &Region, rates: &BTreeMap<u64, i64>) -> Vec<u8> {
    world
        .checkpoint_with(|p, _| Some(rates.get(&p.id)?.to_le_bytes().to_vec()))
        .unwrap()
}

fn resume(bytes: &[u8]) -> Result<(Region, BTreeMap<u64, i64>), RegionError> {
    region(4).restore_with(600, bytes, |_, _, data| {
        let rate = i64::from_le_bytes(data.try_into().ok()?);
        (1..=7).contains(&rate).then_some(rate)
    })
}

fn advance(world: &mut Region, rates: &mut BTreeMap<u64, i64>) {
    for _ in 0..150 {
        let mut batch = transfers(world);
        for sample in &mut batch {
            let rate = rates.get_mut(&sample.window.provider.id).unwrap();
            sample.amount = Inventory::from([*rate, 0, 0, 0, 0]);
            *rate = *rate % 7 + 1;
        }
        world.commit(&batch).unwrap();
    }
}

#[test]
fn solver_bundle_rejects_invalid_state() {
    let mut world = region(4);
    let mut rates = BTreeMap::from([(1, 1), (2, 3)]);
    advance(&mut world, &mut rates);
    let bytes = save(&world, &rates);
    assert_eq!(resume(&bytes).unwrap().1, rates);
    for end in 0..bytes.len() {
        assert!(resume(&bytes[..end]).is_err());
    }
    for offset in [0, 8, 16, 24, 32, 40, 48] {
        let mut bad = bytes.clone();
        bad[offset..offset + 8].fill(255);
        assert!(resume(&bad).is_err());
    }
    assert!(world.checkpoint_with(|_, _| None).is_err());
}

#[test]
fn checkpoint_resumes_in_fresh_process() {
    use std::{env, fs, process::Command};
    const CHILD: &str = "PHYSZ_TEST_REGION_RESTORE_DIR";
    if let Some(dir) = env::var_os(CHILD) {
        let path = std::path::PathBuf::from(dir);
        let bytes = fs::read(path.join("before")).unwrap();
        let (mut resumed, mut rates) = resume(&bytes).unwrap();
        advance(&mut resumed, &mut rates);
        fs::File::create_new(path.join("after"))
            .and_then(|mut file| std::io::Write::write_all(&mut file, &save(&resumed, &rates)))
            .unwrap();
        return;
    }
    let dir = env::temp_dir().join(format!("physz-region-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let mut uninterrupted = region(4);
    let mut rates = BTreeMap::from([(1, 1), (2, 3)]);
    advance(&mut uninterrupted, &mut rates);
    fs::write(dir.join("before"), save(&uninterrupted, &rates)).unwrap();
    let status = Command::new(env::current_exe().unwrap())
        .args(["--exact", "checkpoint_resumes_in_fresh_process"])
        .env(CHILD, &dir)
        .status()
        .unwrap();
    advance(&mut uninterrupted, &mut rates);
    let actual = fs::read(dir.join("after"));
    fs::remove_dir_all(dir).unwrap();
    assert!(status.success());
    assert_eq!(actual.unwrap(), save(&uninterrupted, &rates));
}

#[test]
fn worker_handoff_preserves_every_boundary() {
    use physz_core::region::{ResidentRegion, Window};
    use std::sync::mpsc::sync_channel;

    fn compute(window: Window, rate: &i64) -> Option<(Inventory, i64)> {
        let dt = (window.end - window.start) as i64;
        Some((
            Inventory::from([rate * dt, dt, -dt, 2 * dt, 0]),
            rate % 7 + 1,
        ))
    }
    fn decode(_: Provider, _: u64, bytes: &[u8]) -> Option<i64> {
        let rate = i64::from_le_bytes(bytes.try_into().ok()?);
        (1..=7).contains(&rate).then_some(rate)
    }
    let initial = BTreeMap::from([(1, 1_i64), (2, 3)]);
    assert!(ResidentRegion::new(region(4), BTreeMap::<u64, i64>::new()).is_err());
    let mut source = ResidentRegion::new(region(4), initial.clone()).unwrap();
    let mut reference = region(4);
    let mut rates = initial;
    let mut expected = Vec::new();
    for _ in 0..24 {
        let mut batch = transfers(&reference);
        for sample in &mut batch {
            let rate = rates.get_mut(&sample.window.provider.id).unwrap();
            (sample.amount, *rate) = compute(sample.window, rate).unwrap();
        }
        let receipts = reference.commit(&batch).unwrap();
        expected.push((receipts, save(&reference, &rates)));
    }
    for (i, (receipts, bytes)) in expected.iter().take(8).enumerate() {
        assert_eq!(&source.advance(4 * i as u64, compute).unwrap(), receipts);
        assert_eq!(&save(source.region(), source.states()), bytes);
    }
    let (_, source) = source.park(|_, _, _| None).err().unwrap();
    assert_eq!(save(source.region(), source.states()), expected[7].1);
    let bundle = source
        .park(|_, _, rate| Some(rate.to_le_bytes().to_vec()))
        .unwrap_or_else(|_| panic!("encode"));
    let (closed, unreachable) = sync_channel(0);
    drop(unreachable);
    let bundle = closed.send(bundle).unwrap_err().0;
    let (sender, receiver) = sync_channel(0);
    let worker = std::thread::spawn(move || {
        let bundle: physz_core::region::RegionTransfer = receiver.recv().unwrap();
        let (error, bundle) = bundle.resume(&region(4), 36, decode).err().unwrap();
        assert_eq!(error, RegionError::Interval);
        let mut changed = link(2, 4);
        changed.revision += 1;
        let incompatible = Region::new(
            120.try_into().unwrap(),
            4,
            storage(100000),
            &[link(1, 1), changed],
            8,
        )
        .unwrap();
        let (error, bundle) = bundle
            .resume::<i64>(&incompatible, 32, |_, _, _| panic!("wrong decoder"))
            .err()
            .unwrap();
        assert_eq!(error, RegionError::Checkpoint);
        let (_, bundle) = bundle.resume(&region(1), 32, decode).err().unwrap();
        let (_, bundle) = bundle
            .resume(&region(4), 32, |p, tick, data| {
                if p.id == 2 {
                    None
                } else {
                    decode(p, tick, data)
                }
            })
            .err()
            .unwrap();
        let mut live = bundle
            .resume(&region(4), 32, decode)
            .unwrap_or_else(|_| panic!("resume"));
        assert_eq!(live.advance(28, compute), Err(RegionError::Interval));
        assert_eq!(live.advance(36, compute), Err(RegionError::Interval));
        assert!(
            live.advance(32, |w, r| {
                if w.provider.id == 2 {
                    None
                } else {
                    compute(w, r)
                }
            })
            .is_err()
        );
        assert!(
            live.advance(32, |w, r| {
                let (mut amount, state) = compute(w, r)?;
                if w.provider.id == 2 {
                    amount.mass = i64::MAX;
                }
                Some((amount, state))
            })
            .is_err()
        );
        assert_eq!(save(live.region(), live.states()), expected[7].1);
        for (i, (receipts, bytes)) in expected.iter().enumerate().skip(8) {
            assert_eq!(&live.advance(4 * i as u64, compute).unwrap(), receipts);
            assert_eq!(&save(live.region(), live.states()), bytes);
        }
    });
    sender.send(bundle).unwrap();
    worker.join().unwrap();
}
