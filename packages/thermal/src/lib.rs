//! Thermal pair evolution and control-volume entropy diagnostics.
pub mod cloth;
pub mod preset;
use physz_core::tick_seconds;
use std::num::NonZeroU32;

fn valid_pair(t: [f64; 2], c: [f64; 2], g: f64) -> bool {
    g.is_finite()
        && g >= 0.0
        && t.iter().all(|x| x.is_finite() && *x >= 0.0)
        && c.iter().all(|x| x.is_finite() && *x > 0.0)
}

/// Temperatures in K, heat capacities in J/K, conductance in W/K.
/// Returns None for invalid inputs or unrepresentable intermediates.
pub fn step_pair(t: [f64; 2], c: [f64; 2], g: f64, hz: NonZeroU32) -> Option<[f64; 2]> {
    if !valid_pair(t, c, g) {
        return None;
    }
    if g == 0.0 {
        return Some(t);
    }
    let inv = c[0].recip() + c[1].recip();
    let exponent = -g * tick_seconds(hz) * inv;
    if !exponent.is_finite() {
        return None;
    }
    let next = if exponent < -1.0 {
        // The lighter node can lose its entire temperature to cancellation.
        // Anchor on the larger capacity and retain the signed residual gap.
        let heavy = usize::from(c[1] > c[0]);
        let light = 1 - heavy;
        let gap = t[light] - t[heavy];
        let mut result = t;
        let decay = exponent.exp();
        result[heavy] += gap * (1.0 - decay) * (c[heavy].recip() / inv);
        result[light] = result[heavy] + gap * decay;
        result
    } else {
        let delta = (t[1] - t[0]) * -exponent.exp_m1();
        [
            t[0] + delta * (c[0].recip() / inv),
            t[1] - delta * (c[1].recip() / inv),
        ]
    };
    next.iter()
        .all(|x| x.is_finite() && *x >= 0.0)
        .then_some(next)
}

#[test]
fn isolated_pair() {
    let hz = NonZeroU32::new(60).unwrap();
    assert_eq!(
        step_pair([350.0, 250.0], [f64::from_bits(1), 100.0], 0.0, hz),
        Some([350.0, 250.0])
    );
    for (capacity, disconnect, expected) in [
        (100.0, false, 318.393972),
        (100.0, true, 300.0 + 50.0 * (-0.2_f64 * 119.0 / 60.0).exp()),
        (200.0, false, (850.0 + 200.0 * (-0.75_f64).exp()) / 3.0),
    ] {
        let mut t = [350.0, 250.0];
        for tick in 1..=300 {
            let g = if disconnect && tick >= 120 { 0.0 } else { 10.0 };
            t = step_pair(t, [100.0, capacity], g, hz).unwrap();
            assert!(t[0] >= t[1]);
            assert!((100.0 * (t[0] - 350.0) + capacity * (t[1] - 250.0)).abs() < 1e-6);
        }
        assert!((t[0] - expected).abs() < 0.01);
    }
    assert!(step_pair([350.0, 250.0], [0.0, 1.0], 1.0, hz).is_none());
    assert!(step_pair([350.0, 250.0], [1.0; 2], f64::NAN, hz).is_none());
}

/// Well-mixed liquid at one atmosphere. Dry states retain their last reading.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Water {
    pub kg: f64,
    pub celsius: f64,
}

impl Water {
    const LOSS_W_PER_K: f64 = 5.0;

    fn balance(self, watts: f64, air_c: f64) -> f64 {
        watts - Self::LOSS_W_PER_K * (self.celsius - air_c)
    }

    /// Instantaneous net heating in watts. Dry samples have no water balance.
    pub fn net_watts(self, watts: f64, air_c: f64) -> Option<f64> {
        self.advance(watts, air_c, 0.)?;
        (self.kg > 0.).then(|| self.balance(watts, air_c))
    }

    pub fn advance(self, watts: f64, air_c: f64, seconds: f64) -> Option<Self> {
        self.integrate(watts, air_c, seconds, false)
    }

    /// Midpoint liquid heat capacities at 1 bar (NIST WebBook, 5..95 °C).
    const CP: [f64; 10] = [
        4205.043, 4188.465, 4181.319, 4179.262, 4180.145, 4182.959, 4187.325, 4193.206, 4200.747,
        4210.174,
    ];

    pub fn advance_v2(self, watts: f64, air_c: f64, seconds: f64) -> Option<Self> {
        self.integrate(watts, air_c, seconds, true)
    }

    fn integrate(
        mut self,
        watts: f64,
        air_c: f64,
        mut seconds: f64,
        variable: bool,
    ) -> Option<Self> {
        if !(0.0..=3.0).contains(&self.kg)
            || !(0.0..=100.0).contains(&self.celsius)
            || !(0.0..=5000.0).contains(&watts)
            || !(0.0..=40.0).contains(&air_c)
            || !(0.0..=86400.0).contains(&seconds)
        {
            return None;
        }
        if self.kg == 0.0 || seconds == 0.0 {
            return Some(self);
        }
        const CAPACITY_J_PER_KG_K: f64 = 4184.0;
        const LATENT_J_PER_KG: f64 = 2256000.0;
        let equilibrium = air_c + watts / Self::LOSS_W_PER_K;
        loop {
            if equilibrium > 100. && self.celsius == 100. {
                let surplus = self.balance(watts, air_c);
                self.kg = (self.kg - surplus * seconds / LATENT_J_PER_KG).max(0.);
                return Some(self);
            }
            let heating = equilibrium > self.celsius;
            let (capacity, boundary) = if variable {
                // At a boundary select the band in the direction of travel.
                let index = if heating {
                    (self.celsius / 10.).floor() as usize
                } else {
                    ((self.celsius / 10.).ceil() as usize).saturating_sub(1)
                }
                .min(9);
                (Self::CP[index], 10. * (index + usize::from(heating)) as f64)
            } else {
                (CAPACITY_J_PER_KG_K, 100.)
            };
            let tau = self.kg * capacity / Self::LOSS_W_PER_K;
            if (heating && equilibrium > boundary)
                || (!heating && variable && equilibrium < boundary)
            {
                let crossing = tau * ((boundary - self.celsius) / (equilibrium - boundary)).ln_1p();
                if seconds >= crossing {
                    self.celsius = boundary;
                    seconds -= crossing;
                    if seconds == 0. {
                        return Some(self);
                    }
                    continue;
                }
            }
            let rise = (equilibrium - self.celsius) * -(-seconds / tau).exp_m1();
            self.celsius = (self.celsius + rise).clamp(0., 100.);
            return Some(self);
        }
    }
}

#[test]
fn phase_boundary_and_invalid_input() {
    let water = Water {
        kg: 1.0,
        celsius: 100.0,
    };
    let after = water.advance(800.0, 20.0, 564.0).unwrap();
    assert!((after.kg - 0.9).abs() < 1e-12);
    assert!(after.advance(0.0, 20.0, 1.0).unwrap().celsius < 100.0);
    assert!(water.advance(f64::NAN, 20.0, 1.0).is_none());
    assert!(water.advance(100.0, 20.0, -1.0).is_none());
}

/// Returns kelvin and J/K. Supply zero mass for an explicit total capacity.
pub fn properties(
    unit: u32,
    temperature: f64,
    source: u32,
    value: f64,
    mass: f64,
) -> Result<[f64; 2], &'static str> {
    let kelvin = match unit {
        0 => temperature,
        1 => temperature + 273.15,
        _ => return Err("temperatureK"),
    };
    if !kelvin.is_finite() || kelvin < 0.0 {
        return Err("temperatureK");
    }
    let capacity = match source {
        0 if mass == 0.0 => value,
        1 if mass > 0.0 && value > 0.0 => mass * value,
        _ => return Err("heatCapacityJPerK"),
    };
    if !capacity.is_finite() || capacity <= 0.0 {
        return Err("heatCapacityJPerK");
    }
    Ok([kelvin, capacity])
}

#[test]
fn thermal_entity_v1() {
    for row in include_str!("../../../benchmarks/fixtures/thermal-entity-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|s| s.parse().unwrap()).collect();
        assert_eq!(v.len(), 9);
        let result = properties(v[0] as u32, v[1], v[2] as u32, v[3], v[4]);
        if v[6] == 0.0 {
            assert!(result.is_err());
            continue;
        }
        let [t, c] = result.unwrap();
        assert!((t - v[5]).abs() < 1e-12 && (c - v[6]).abs() < 1e-12);
        let [a, b] = step_pair([t, 250.0], [c, 100.0], 10.0, NonZeroU32::new(1).unwrap()).unwrap();
        let mut state = WorldState::default();
        state.stage(None, 1).unwrap();
        assert_eq!(
            &state.stage_pairs(Some(&[t, 250., c, 100., 10.])).unwrap()[..2],
            &[a, b]
        );
        assert!(state.commit());
        assert!((a - v[7]).abs() < 1e-10 && (b - v[8]).abs() < 1e-10);
    }
}

/// Motion and isolated pair rows share one publication boundary.
/// A failed pair stage also invalidates the pending motion step.
#[derive(Default)]
pub struct WorldState {
    tick: u64,
    motion: physz_core::flight::Motion,
    pairs: Vec<f64>,
    staged: Vec<f64>,
    hz: Option<NonZeroU32>,
    ready: bool,
}

impl WorldState {
    /// Portable f64 words: version, exact tick, flight count, thermal count, rows.
    pub fn checkpoint(&self, expected: u64) -> Option<Vec<f64>> {
        if !self.at_boundary(expected) || expected > (1 << 53) - 1 {
            return None;
        }
        let mut data = Vec::with_capacity(4 + self.len_words() + self.pair_words());
        data.extend([
            1.,
            expected as f64,
            (self.len_words() / 14) as f64,
            (self.pair_words() / 5) as f64,
        ]);
        data.extend_from_slice(self.motion.committed_rows());
        data.extend_from_slice(&self.pairs);
        Some(data)
    }

    pub fn restore(expected: u64, data: &[f64]) -> Option<Self> {
        let (&[version, tick, bodies, pairs], rows) = data.split_first_chunk::<4>()?;
        if version != 1.
            || expected > (1 << 53) - 1
            || tick != expected as f64
            || bodies != f64::from(bodies as u32)
            || pairs != f64::from(pairs as u32)
        {
            return None;
        }
        let (flight, thermal) = rows.split_at_checked((bodies as usize).checked_mul(14)?)?;
        if thermal.len() != (pairs as usize).checked_mul(5)? {
            return None;
        }
        for &[a, b, ca, cb, g] in thermal.as_chunks::<5>().0 {
            if !valid_pair([a, b], [ca, cb], g) {
                return None;
            }
        }
        Some(Self {
            motion: physz_core::flight::Motion::restore(flight)?,
            tick: expected,
            pairs: thermal.to_vec(),
            ..Self::default()
        })
    }

    /// Counts successful combined motion and thermal commits.
    pub fn tick(&self) -> u64 {
        self.tick
    }
    /// Only a committed boundary can move between native workers.
    pub fn at_boundary(&self, expected: u64) -> bool {
        self.tick == expected && !self.motion.is_staged()
    }
    /// One bit per flight row, then two flight indices per isolated pair.
    /// The host supplies the endpoint mapping in committed thermal row order.
    pub fn split(&mut self, tick: u64, words: &[u32]) -> Option<Self> {
        if !self.at_boundary(tick) {
            return None;
        }
        let (mask, links) = words.split_at_checked(self.len_words() / 14)?;
        let (edges, tail) = links.as_chunks::<2>();
        if !tail.is_empty() || edges.len() != self.pair_words() / 5 {
            return None;
        }
        let mut used = vec![false; mask.len()];
        let mut parts = [Vec::new(), Vec::new()];
        for (&[a, b], row) in edges.iter().zip(self.pairs.as_chunks::<5>().0) {
            let side = *mask.get(a as usize)?;
            if a == b || side != *mask.get(b as usize)? || used[a as usize] || used[b as usize] {
                return None;
            }
            used[a as usize] = true;
            used[b as usize] = true;
            parts.get_mut(side as usize)?.extend_from_slice(row);
        }
        let motion = self.motion.split(mask)?;
        let [retained, pairs] = parts;
        self.pairs = retained;
        self.staged = Vec::new();
        Some(Self {
            tick,
            motion,
            pairs,
            ..Self::default()
        })
    }

    pub fn len_words(&self) -> usize {
        self.motion.len_words()
    }
    pub fn pair_words(&self) -> usize {
        self.pairs.len()
    }
    pub fn discard(&mut self) {
        self.motion.discard();
        self.hz = None;
        self.ready = false;
    }
    pub fn stage(&mut self, rows: Option<&[f64]>, hz: u32) -> Option<&[f64]> {
        self.stage_beds(rows, hz, &[])
    }
    pub fn stage_beds(&mut self, rows: Option<&[f64]>, hz: u32, beds: &[f64]) -> Option<&[f64]> {
        self.discard();
        let result = self.motion.stage_beds(rows, hz, beds)?;
        self.hz = NonZeroU32::new(hz);
        self.ready = self.pairs.is_empty();
        Some(result)
    }
    /// Rows contain K, K, J/K, J/K, W/K. None preserves the existing topology.
    pub fn stage_pairs(&mut self, rows: Option<&[f64]>) -> Option<&[f64]> {
        if self.prepare_pairs(rows).is_none() {
            self.discard();
            return None;
        }
        self.ready = true;
        Some(&self.staged)
    }
    fn prepare_pairs(&mut self, rows: Option<&[f64]>) -> Option<()> {
        let hz = self.hz.take()?;
        let source = rows.unwrap_or(&self.pairs);
        let (pairs, tail) = source.as_chunks::<5>();
        if !tail.is_empty() {
            return None;
        }
        self.staged.clear();
        self.staged.reserve(source.len());
        for &[a, b, ca, cb, g] in pairs {
            let [x, y] = step_pair([a, b], [ca, cb], g, hz)?;
            self.staged.extend([x, y, ca, cb, g]);
        }
        Some(())
    }
    pub fn commit(&mut self) -> bool {
        if self.tick == u64::MAX || !self.ready || !self.motion.commit() {
            return false;
        }
        self.tick += 1;
        if self.hz.is_none() {
            std::mem::swap(&mut self.pairs, &mut self.staged);
        }
        self.hz = None;
        self.ready = false;
        true
    }
}

#[test]
fn coupled_rollback() {
    let mut state = WorldState::default();
    let mut body = [0.; 14];
    body[3] = 1.;
    body[9] = 1.;
    state.stage(Some(&body), 1).unwrap();
    let first = state
        .stage_pairs(Some(&[350., 250., 100., 100., 10.]))
        .unwrap()[0];
    assert!(state.commit());
    assert_eq!(state.stage(None, 1).unwrap()[0], 2.);
    assert!(!state.commit());
    assert!(
        state
            .stage_pairs(Some(&[350., 250., 100., 100., 10., 1., 2., 0., 1., 10.]))
            .is_none()
    );
    assert!(!state.commit());
    assert_eq!(state.stage(None, 1).unwrap()[0], 2.);
    let expected = step_pair(
        [first, 600. - first],
        [100., 100.],
        10.,
        NonZeroU32::new(1).unwrap(),
    )
    .unwrap();
    assert!((state.stage_pairs(None).unwrap()[0] - expected[0]).abs() < 1e-12);
    assert!(state.commit());
}

/// Constant heat capacity, no phase transition.
pub fn apply_energy(k: f64, capacity: f64, joules: f64) -> Option<f64> {
    let next = k + joules / capacity;
    (k >= 0.0 && capacity.is_finite() && capacity > 0.0 && next.is_finite() && next >= 0.0)
        .then_some(next)
}

#[test]
fn water_v2_properties() {
    for data in [
        include_str!("../../../benchmarks/fixtures/water-1atm-v2.txt"),
        include_str!("../../../benchmarks/fixtures/water-nist5078-v1.txt"),
    ] {
        let rows: Vec<_> = data
            .lines()
            .map(|line| {
                line.split_whitespace()
                    .map(|v| v.parse::<f64>().unwrap())
                    .collect::<Vec<_>>()
            })
            .collect();
        for pair in rows.windows(2) {
            let heat: f64 = Water::CP
                .iter()
                .enumerate()
                .map(|(i, cp)| {
                    let low = i as f64 * 10.;
                    cp * ((low + 10.).min(pair[1][0]) - low.max(pair[0][0])).max(0.)
                })
                .sum();
            let error = heat / (1000. * (pair[1][1] - pair[0][1])) - 1.;
            println!("{}..{} relative error {}", pair[0][0], pair[1][0], error);
            assert!(error.abs() <= 0.005);
        }
    }
}

#[test]
fn motion_worker_boundary() {
    let mut state = WorldState::default();
    let mut row = [0.; 14];
    row[9] = 1.;
    assert!(state.at_boundary(0));
    state.stage(Some(&row), 60).unwrap();
    assert!(!state.at_boundary(0));
    state
        .stage_pairs(Some(&[350., 250., 100., 100., 10.]))
        .unwrap();
    assert!(state.commit());
    assert!(state.at_boundary(1));
    let state = std::thread::spawn(move || {
        assert!(!state.at_boundary(0));
        assert_eq!(state.stage(None, 60).unwrap(), row);
        assert!(!state.commit());
        assert!(!state.at_boundary(1));
        assert!(state.stage_pairs(None).unwrap()[0] < 350.);
        assert!(state.commit());
        state
    })
    .join()
    .unwrap();
    assert_eq!(state.tick(), 2);
    assert!(state.at_boundary(2));
}

#[test]
fn motion_split_v1() {
    let mut state = WorldState::default();
    let mut rows = [0.; 84];
    for (i, row) in rows.as_chunks_mut::<14>().0.iter_mut().enumerate() {
        row[0] = i as f64;
        row[9] = 1.;
    }
    let plan = [1, 0, 0, 0, 1, 1, 0, 4, 1, 3];
    state.stage(Some(&rows), 60).unwrap();
    assert!(state.split(0, &plan).is_none());
    state
        .stage_pairs(Some(&[
            350., 250., 100., 100., 10., 400., 200., 100., 100., 20.,
        ]))
        .unwrap();
    assert!(state.commit());
    let before = state.checkpoint(1).unwrap();
    let invalid: Vec<f64> = include_str!("../../../benchmarks/fixtures/thermal-abort-v1.txt")
        .split_whitespace()
        .map(|word| word.parse().unwrap())
        .collect();
    state.stage(None, 60).unwrap();
    assert!(state.stage_pairs(Some(&invalid)).is_none());
    assert!(!state.commit());
    assert_eq!(state.checkpoint(1).as_ref(), Some(&before));
    assert!(state.split(0, &plan).is_none());
    assert!(state.split(1, &plan[..9]).is_none());
    for line in include_str!("../../../benchmarks/fixtures/motion-split-v1.txt").lines() {
        let v: Vec<u32> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let split = state.split(1, &v[1..]);
        assert_eq!(split.is_some(), v[0] == 1);
        if let Some(mut moved) = split {
            for (part, ids) in [(&mut state, [1., 2., 3.]), (&mut moved, [0., 4., 5.])] {
                assert!(part.at_boundary(1));
                let body = part.stage(None, 60).unwrap();
                assert_eq!([body[0], body[14], body[28]], ids);
                assert_eq!(part.stage_pairs(None).unwrap().len(), 5);
                assert!(part.commit());
                assert!(part.at_boundary(2));
            }
        } else {
            assert_eq!(state.len_words(), 84);
            assert_eq!(state.pair_words(), 10);
        }
    }
}

#[test]
fn portable_motion_boundary() {
    let mut state = WorldState::default();
    let mut body = [0.; 14];
    body[9] = 1.;
    body[13] = -9.81;
    state.stage(Some(&body), 60).unwrap();
    assert!(state.checkpoint(0).is_none());
    state
        .stage_pairs(Some(&[350., 250., 100., 100., 10.]))
        .unwrap();
    assert!(state.commit());
    let words = state.checkpoint(1).unwrap();
    assert!(WorldState::restore(2, &words).is_none());
    for n in 0..words.len() {
        assert!(WorldState::restore(1, &words[..n]).is_none());
    }
    for (i, v) in [
        (0, 2.),
        (2, 1.25),
        (3, -1.),
        (4, f64::NAN),
        (13, 0.),
        (20, 0.),
    ] {
        let mut invalid = words.clone();
        invalid[i] = v;
        assert!(WorldState::restore(1, &invalid).is_none());
    }
    let mut restored = WorldState::restore(1, &words).unwrap();
    for tick in 1..=17 {
        assert_eq!(restored.checkpoint(tick), state.checkpoint(tick));
        for buffer in [&mut restored, &mut state] {
            buffer.stage(None, 60).unwrap();
            buffer.stage_pairs(None).unwrap();
            assert!(buffer.commit());
        }
    }
}

/// Rain arrives at panel temperature. No evaporation below boiling at one atmosphere.
pub fn cloth_moisture(input: [f64; 6]) -> Option<[f64; 6]> {
    let [ratio, dry, retained, temperature, rain, heat] = input;
    let capacity = ratio * dry;
    if !input.iter().all(|v| v.is_finite() && *v >= 0.)
        || dry == 0.
        || !capacity.is_finite()
        || retained > capacity
        || temperature > 100.
    {
        return None;
    }
    let absorbed = (capacity - retained).min(rain);
    let wet = retained + absorbed;
    let heat_capacity = 1300. * dry + 4184. * wet;
    if !heat_capacity.is_finite() {
        return None;
    }
    let sensible = heat.min((100. - temperature) * heat_capacity);
    let evaporated = wet.min((heat - sensible) / 2256000.);
    Some([
        wet - evaporated,
        absorbed,
        evaporated,
        rain - absorbed,
        (temperature + sensible / heat_capacity).min(100.),
        (heat - sensible - evaporated * 2256000.).max(0.),
    ])
}

#[test]
fn cloth_interval() {
    let row = [0.5, 1., 0.25, 20., 1., 835360.];
    assert_eq!(
        cloth_moisture(row),
        Some([0.25, 0.25, 0.25, 0.75, 100., 0.])
    );
    for i in 0..6 {
        let mut invalid = row;
        invalid[i] = f64::NAN;
        assert!(cloth_moisture(invalid).is_none());
    }
}

/// Alternating incident flux (W/m²) and duration (s). Return cumulative J/m².
pub fn cloth_exposure(input: &[f64]) -> Option<Vec<f64>> {
    if input.is_empty() || !input.len().is_multiple_of(2) {
        return None;
    }
    let mut total = 0.;
    let mut trace = Vec::with_capacity(input.len() / 2);
    for &[flux, seconds] in input.as_chunks::<2>().0 {
        total += flux * seconds;
        if flux < 0. || seconds < 0. || !total.is_finite() {
            return None;
        }
        trace.push(total);
    }
    Some(trace)
}

#[test]
fn incident_heat_trace() {
    assert_eq!(
        cloth_exposure(&[1500., 10., 0., 5., 3000., 10.]),
        Some(vec![15000., 15000., 45000.])
    );
    assert_eq!(cloth_exposure(&[f64::MAX, 1., f64::MAX, 1.]), None);
    assert_eq!(cloth_exposure(&[1., 1., -1., 0.]), None);
}

/// Entropy change (J/K) of two constant-capacity bodies. This equals
/// production only when no entropy crosses their joint boundary.
pub fn pair_entropy_change(before: [f64; 2], after: [f64; 2], capacity: [f64; 2]) -> Option<f64> {
    constant_capacity_entropy_change(&before, &after, &capacity)
}

/// Stored entropy change (J/K) of the same fixed bodies at two instants.
pub fn constant_capacity_entropy_change(
    before: &[f64],
    after: &[f64],
    capacity: &[f64],
) -> Option<f64> {
    if before.len() != after.len() || before.len() != capacity.len() {
        return None;
    }
    let mut total = 0.;
    for ((&a, &b), &c) in before.iter().zip(after).zip(capacity) {
        if ![a, b, c].iter().all(|v| v.is_finite() && *v > 0.) {
            return None;
        }
        let change = if (b - a).abs() < a / 2. {
            ((b - a) / a).ln_1p()
        } else {
            b.ln() - a.ln()
        };
        total += c * change;
    }
    total.is_finite().then_some(total)
}

#[test]
fn isolated_entropy() {
    let c = [2., 2.];
    let initial = [300., 500.];
    let end = step_pair(initial, c, 1000., NonZeroU32::MIN).unwrap();
    assert!((end[0] + end[1] - 800.).abs() < 1e-12);
    assert_eq!(constant_capacity_entropy_change(&initial, &end, &[]), None);
    let ds = pair_entropy_change(initial, end, c).unwrap();
    assert!(ds > 0. && (ds - 2. * (16_f64 / 15.).ln()).abs() < 1e-13);
    assert_eq!(pair_entropy_change(end, end, c), Some(0.));
    assert!(pair_entropy_change(end, initial, c).unwrap() < 0.);
    assert!(pair_entropy_change([0., 300.], end, c).is_none());
}

/// Entropy change (J/K) for signed transition enthalpy at phase equilibrium.
pub fn equilibrium_phase_entropy(enthalpy_j: f64, temperature_k: f64) -> Option<f64> {
    if !temperature_k.is_finite() || temperature_k <= 0. {
        return None;
    }
    let change = enthalpy_j / temperature_k;
    change.is_finite().then_some(change)
}

/// Signed production (J/K) for one control volume over one interval.
/// Supply total stored entropy change, including any phase contribution once.
/// Heat entries are (J, boundary K), mass entries (kg, J/kg/K), positive inward.
/// Use a common entropy reference. None means incomplete, Some(&[]) means closed.
pub fn entropy_production(
    change_j_per_k: Option<f64>,
    heat: Option<&[(f64, f64)]>,
    mass: Option<&[(f64, f64)]>,
) -> Option<f64> {
    let mut production = change_j_per_k?;
    for &(joules, kelvin) in heat? {
        if !kelvin.is_finite() || kelvin <= 0. {
            return None;
        }
        production -= joules / kelvin;
    }
    for &(kg, specific_entropy) in mass? {
        production -= kg * specific_entropy;
    }
    production.is_finite().then_some(production)
}

#[test]
fn control_volume_entropy() {
    let closed = Some(&[][..]);
    let melting = equilibrium_phase_entropy(600., 300.);
    assert_eq!(melting, Some(2.));
    assert_eq!(equilibrium_phase_entropy(-600., 300.), Some(-2.));
    assert_eq!(equilibrium_phase_entropy(600., 0.), None);
    let heat = [(600., 300.)];
    assert_eq!(entropy_production(melting, Some(&heat), closed), Some(0.));
    let flow = [(2., 3.), (-2., 4.)];
    assert_eq!(entropy_production(Some(0.), closed, Some(&flow)), Some(2.));
    assert_eq!(entropy_production(Some(0.), Some(&heat), closed), Some(-2.));
    assert_eq!(entropy_production(None, closed, closed), None);
    assert_eq!(entropy_production(melting, None, closed), None);
    assert_eq!(entropy_production(melting, closed, None), None);
    assert_eq!(entropy_production(melting, Some(&[(1., 0.)]), closed), None);
    assert_eq!(
        entropy_production(melting, closed, Some(&[(1., f64::NAN)])),
        None
    );
}
