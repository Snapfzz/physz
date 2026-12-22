//! Periodic linear gravity-capillary modes on freshwater at constant depth.
use std::f64::consts::TAU;

fn restoring(k: f64) -> f64 {
    9.81 * k + 0.072 * k * k * k / 1000.
}

/// Header: dt (s), depth (m), wind along x (m/s), relaxation time (s),
/// tile side (m), sample count per axis (0 for state only).
/// Modes: signed cycles x,z, prescribed gain (s), phase (rad), amplitude (m).
/// Return updated modes then row-major [elevation, slope x, slope z] at (0,0) onward.
pub fn waves(input: &[f64]) -> Option<Vec<f64>> {
    let (&[dt, depth, wind, tau, span, n], modes) = input.split_first_chunk::<6>()?;
    advance([dt, depth, wind, 0., tau, span, n], modes)
}

/// As [`waves`], with wind along x and along z (m/s) after the depth.
pub fn wind_waves(input: &[f64]) -> Option<Vec<f64>> {
    let (&header, modes) = input.split_first_chunk::<7>()?;
    advance(header, modes)
}

fn advance(header: [f64; 7], modes: &[f64]) -> Option<Vec<f64>> {
    let [dt, depth, wx, wz, tau, span, n] = header;
    if modes.is_empty()
        || !modes.len().is_multiple_of(5)
        || modes.len() > 320
        || !header.iter().chain(modes).all(|v| v.is_finite())
        || dt < 0.
        || depth <= 0.
        || tau <= 0.
        || span <= 0.
        || n.fract() != 0.
        || !(0.0..=256.).contains(&n)
    {
        return None;
    }
    let size = n as usize;
    let mut out = modes.to_vec();
    out.resize(modes.len() + 3 * size * size, 0.);
    let (next, grid) = out.split_at_mut(modes.len());
    for m in next.as_chunks_mut::<5>().0 {
        let [x, z, gain, phase, amp] = *m;
        if x.fract() != 0.
            || z.fract() != 0.
            || x == 0. && z == 0.
            || gain < 0.
            || amp < 0.
            || size > 0 && x.abs().max(z.abs()) * 2. >= n
        {
            return None;
        }
        let kx = TAU * x / span;
        let kz = TAU * z / span;
        let k = kx.hypot(kz);
        let omega = (restoring(k) * (k * depth).tanh()).sqrt();
        // shortcut: prescribed directional response, replace after freshwater fetch calibration.
        let target = gain * ((wx * kx + wz * kz) / k).max(0.);
        m[3] = (phase - omega * dt).rem_euclid(TAU);
        m[4] = amp + (target - amp) * (-(-dt / tau).exp_m1());
        if size == 0 || m[4] == 0. {
            continue;
        }
        let (ds, dc) = (TAU * x / n).sin_cos();
        for (j, row) in grid.chunks_exact_mut(size * 3).enumerate() {
            let (mut s, mut c) = (m[3] + TAU * z * j as f64 / n).sin_cos();
            for p in row.as_chunks_mut::<3>().0 {
                p[0] += m[4] * c;
                p[1] -= m[4] * kx * s;
                p[2] -= m[4] * kz * s;
                (s, c) = (s * dc + c * ds, c * dc - s * ds);
            }
        }
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Seed, pair count (1 to 32) and heading x and z of any length. Still modes for
/// [`wind_waves`] on a 6 m tile, spread around the heading, in pairs that travel
/// opposite ways. Gains are a prescribed ripple response, not a wind forecast.
/// More than 30 pairs can need over 128 samples per axis.
pub fn breeze(input: &[f64]) -> Option<Vec<f64>> {
    let &[seed, pairs, hx, hz] = input else {
        return None;
    };
    let reach = hx.hypot(hz);
    if [seed, pairs].iter().any(|v| v.fract() != 0.)
        || !(0.0..=f64::from(u32::MAX)).contains(&seed)
        || !(1.0..=32.).contains(&pairs)
        || !reach.is_normal()
    {
        return None;
    }
    let (hx, hz) = (hx / reach, hz / reach);
    let mut seed = seed as u32;
    let mut sample = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        f64::from(seed) / 4294967296.
    };
    let mut modes = Vec::with_capacity(10 * pairs as usize);
    for i in 0..pairs as u32 {
        let along = 3. + (f64::from(i) * 1.55 + sample()).floor();
        let across = ((sample() - 0.5) * along * 1.6 + 0.5).floor();
        let gain = 0.015 / (along * (1. + (along * along) / 140.).sqrt());
        for along in [along, -along] {
            // Whole cycles keep the tile periodic.
            let x = (along * hx - across * hz).round();
            let z = (along * hz + across * hx).round();
            modes.extend([x, z, gain, sample() * TAU, 0.]);
        }
    }
    Some(modes)
}

#[test]
fn dispersion() {
    let mut a = [0., 0.15, 0., 1., 1., 4., 1., 0., 0., 0., 0.];
    assert!(waves(&a).unwrap()[5..].iter().all(|&v| v == 0.));
    a[10] = 0.01;
    let k = TAU;
    let period = TAU / ((9.81 + 0.000072 * k * k) * k * (0.15 * k).tanh()).sqrt();
    a[0] = period / 100.;
    let mut crossings = 0;
    for _ in 0..1000 {
        let b = waves(&a).unwrap();
        if b[3] > a[9] {
            crossings += 1;
        }
        a[9..].copy_from_slice(&b[3..5]);
    }
    assert_eq!(crossings, 10);
    assert!((a[10] - 0.01 * (-10. * period).exp()).abs() < 1e-14);
    for d in [-1., 1.] {
        a[2] = d;
        a[6] = d;
        a[8] = 0.01;
        a[10] = 0.;
        let b = waves(&a).unwrap();
        assert!(b[4] > 0.);
        a[2] = -d;
        assert_eq!(waves(&a).unwrap()[4], 0.);
    }
}

#[test]
fn sample_grid() {
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/waves-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let out = waves(&v[..11]).unwrap();
    for (a, b) in out[5..11].iter().zip(&v[11..]) {
        assert!((a - b).abs() < 1e-12);
    }
    assert!(waves(&v[..10]).is_none());
}

/// Pressure-only, weakly viscous deep-water limit of Perrard et al. (3.20–22).
/// Header: step (s), kinematic viscosity (m²/s). For each real Fourier
/// coefficient: k (rad/m), imposed pressure (Pa), elevation (m), velocity
/// (m/s). Returns pairs of elevation and velocity. No mean-volume mode.
pub fn pressure(input: &[f64]) -> Option<Vec<f64>> {
    let (&[dt, nu], data) = input.split_first_chunk::<2>()?;
    let (modes, tail) = data.as_chunks::<4>();
    if dt < 0.
        || nu < 0.
        || modes.is_empty()
        || !tail.is_empty()
        || !input.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let mut out = Vec::with_capacity(2 * modes.len());
    for &[k, p, h, v] in modes {
        let w2 = restoring(k);
        let decay = 2. * nu * k * k;
        if k <= 0. || w2 <= decay * decay {
            return None;
        }
        let frequency = (w2 - decay * decay).sqrt();
        let angle = frequency * dt;
        let attenuation = (-decay * dt).exp();
        let sinc = if angle == 0. {
            dt
        } else {
            angle.sin() / frequency
        };
        // Exact constant-pressure step. Avoid subtracting nearly equal heights
        // when a short pressure pulse starts on a flat surface.
        let acceleration = -k * p / 1000. - w2 * h;
        let offset = -(-decay * dt).exp_m1()
            + attenuation * (2. * (angle * 0.5).sin().powi(2) - decay * sinc);
        let next = h + acceleration / w2 * offset + attenuation * v * sinc;
        let speed = attenuation * (v * angle.cos() + (acceleration - decay * v) * sinc);
        if !next.is_finite() || !speed.is_finite() {
            return None;
        }
        out.extend([next, speed]);
    }
    Some(out)
}

/// Pressure step with per-mode mean energy over a full wavelength (J/m²).
/// The signed remainder includes numerical error as well as physical loss.
pub fn pressure_budget(input: &[f64]) -> Option<Vec<f64>> {
    let next = pressure(input)?;
    let mut out = Vec::with_capacity(next.len() * 3);
    for (mode, state) in input[2..]
        .as_chunks::<4>()
        .0
        .iter()
        .zip(next.as_chunks::<2>().0)
    {
        let [k, p, h, v] = *mode;
        let energy = |z: f64, u: f64| 250. / k * (u * u + restoring(k) * z * z);
        let initial = energy(h, v);
        let final_energy = energy(state[0], state[1]);
        let work = -0.5 * p * (state[0] - h);
        let remainder = work - (final_energy - initial);
        out.extend([state[0], state[1], initial, final_energy, work, remainder]);
    }
    out.iter().all(|x| x.is_finite()).then_some(out)
}

/// dt, viscosity, then [kx, kz, sd Pa, a, b, cosine h/v, sine h/v].
/// Opposite wavevectors share one real basis. The uniform mean has no mode.
pub fn spectral_pressure(input: &[f64]) -> Option<Vec<f64>> {
    let (header, data) = input.split_first_chunk::<2>()?;
    let (bands, tail) = data.as_chunks::<9>();
    if !tail.is_empty() || !input.iter().all(|v| v.is_finite()) {
        return None;
    }
    let mut rows = header.to_vec();
    let mut seen = std::collections::BTreeSet::new();
    for &[x, z, sd, a, b, h, v, s, u] in bands {
        let sign = if x < 0. || (x == 0. && z < 0.) {
            -1.
        } else {
            1.
        };
        let key = [x, z].map(|q| if q == 0. { 0 } else { (sign * q).to_bits() });
        if sd < 0. || !seen.insert(key) {
            return None;
        }
        let k = x.hypot(z);
        rows.extend([k, sd * a, h, v, k, sd * b, s, u]);
    }
    pressure_budget(&rows)
}

/// Width, length (m), prior fractional µJ, then spectral_pressure input
/// with signed integer harmonics instead of rad/m. Append signed whole µJ
/// into the water and the next fractional carry to the per-mode budgets.
pub fn periodic_pressure(input: &[f64]) -> Option<Vec<f64>> {
    let (&[width, length, carry], data) = input.split_first_chunk::<3>()?;
    let area = width * length;
    if width <= 0. || length <= 0. || !area.is_normal() || carry.abs() > 0.5 {
        return None;
    }
    let mut modes = data.to_vec();
    for band in modes.get_mut(2..)?.as_chunks_mut::<9>().0 {
        for (index, extent) in band[..2].iter_mut().zip([width, length]) {
            if index.fract() != 0. || index.abs() > i32::MAX as f64 {
                return None;
            }
            *index = TAU * *index / extent;
        }
    }
    let mut result = spectral_pressure(&modes)?;
    let work: f64 = result.as_chunks::<6>().0.iter().map(|row| row[4]).sum();
    let amount = (work * area * 1e6) + carry;
    if !amount.is_finite() || amount.abs() >= (1_u64 << 52) as f64 {
        return None;
    }
    let whole = amount.round_ties_even();
    result.extend([whole, amount - whole]);
    Some(result)
}

#[test]
fn periodic_work() {
    let mut input = [
        TAU, TAU, 0.25, 0.01, 1e-6, 3., 4., 2., 0.5, -1., 0., 0., 0., 0.,
    ];
    let out = periodic_pressure(&input).unwrap();
    assert_eq!(out.len(), 14);
    assert!(out[12] > 0. && out[13].abs() <= 0.5);
    let expected = (out[6] - 0.5 * out[0]) * TAU * TAU * 1e6 + 0.25;
    assert!((out[12] + out[13] - expected).abs() < 1e-10);
    for (i, bad) in [(0, 0.), (2, 0.51), (5, 1.5), (6, f64::NAN)] {
        let old = input[i];
        input[i] = bad;
        assert!(periodic_pressure(&input).is_none());
        input[i] = old;
    }
}

#[test]
fn spectral_pressure_control() {
    let mut rows = vec![0.01, 1e-6, 3., 4., 2., 0.5, -1., 0., 0., 0., 0.];
    assert_eq!(
        spectral_pressure(&rows).unwrap(),
        pressure_budget(&[0.01, 1e-6, 5., 1., 0., 0., 5., -2., 0., 0.]).unwrap()
    );
    rows.extend([-3., -4., 1., 0., 0., 0., 0., 0., 0.]);
    assert!(spectral_pressure(&rows).is_none());
}

#[test]
fn pressure_control() {
    assert!(pressure_budget(&[0., 0., 1., 0., 1e160, 0.]).is_none());
    assert!(pressure_budget(&[]).is_none());
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/pressure-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let out = pressure(&v[..10]).unwrap();
    for (a, b) in out.iter().zip(&v[10..]) {
        assert!((a - b).abs() < 1e-13);
    }
    assert!(pressure(&v[..9]).is_none());
    assert!(pressure(&[1., 0., 0., 1., 0., 0.]).is_none());
    let mut state = [0.001, 1e-6, 370., 1., 0., 0.];
    for _ in 0..100 {
        let step = pressure(&state).unwrap();
        state[4..].copy_from_slice(&step);
    }
    let exact = pressure(&[0.1, 1e-6, 370., 1., 0., 0.]).unwrap();
    for (a, b) in state[4..].iter().zip(exact) {
        assert!((a - b).abs() < 1e-13);
    }
}

/// Axisymmetric response to a Gaussian pressure impulse in deep water.
/// [age s, viscosity m²/s, impulse N s, width σ m, radius step m, count,
/// spectral step rad/m, bands, angular samples]. Returns [height m, radial
/// slope] pairs from r=0. Input impulse is prescribed, not drop momentum.
/// No k=0 coefficient: the caller accounts for precipitation separately.
pub fn ripple(input: &[f64]) -> Option<Vec<f64>> {
    let &[age, nu, impulse, width, dr, count, dk, bands, angles] = input else {
        return None;
    };
    if !input.iter().all(|v| v.is_finite())
        || nu < 0.
        || impulse < 0.
        || width <= 0.
        || dr <= 0.
        || dk <= 0.
        || [count, bands, angles]
            .iter()
            .any(|v| v.fract() != 0. || *v < 1. || *v > 4096.)
        || count * bands * angles > 32_000_000.
        || dk * bands * dr >= TAU / 2.
        || angles * 4. <= dk * bands * dr * (count - 1.)
    {
        return None;
    }
    let mut out = vec![0.; 2 * count as usize];
    if age <= 0. || impulse == 0. {
        return Some(out);
    }
    let mut data = vec![age, nu];
    // Inverse radial Fourier transform. Integrate k with midpoint weights.
    for i in 0..bands as usize {
        let k = (i as f64 + 0.5) * dk;
        let velocity = -impulse * k * k * dk / (TAU * 1000.) * (-0.5 * (width * k).powi(2)).exp();
        data.extend([k, 0., 0., velocity]);
    }
    let solution = pressure(&data)?;
    for (i, state) in solution.as_chunks::<2>().0.iter().enumerate() {
        let k = (i as f64 + 0.5) * dk;
        let h = state[0] / angles;
        // J0 and its derivative by symmetric angular quadrature.
        for j in 0..angles as usize {
            let q = k * ((j as f64 + 0.5) * TAU / (4. * angles)).cos();
            let (ds, dc) = (dr * q).sin_cos();
            let (mut s, mut c) = (0., 1.);
            for p in out.as_chunks_mut::<2>().0 {
                p[0] += h * c;
                p[1] -= h * q * s;
                (s, c) = (s * dc + c * ds, c * dc - s * ds);
            }
        }
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[test]
fn ripple_control() {
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/ripple-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let result = ripple(&v[..9]).unwrap();
    assert_eq!(result.len(), 4);
    for (a, b) in result.iter().zip(&v[9..]) {
        assert!((a - b).abs() < 1e-13);
    }
    let mut input = v[..9].to_vec();
    for age in [-1., 0.] {
        input[0] = age;
        assert_eq!(ripple(&input).unwrap(), [0.; 4]);
    }
    input[4] = 2.;
    assert!(ripple(&input).is_none());
}

#[test]
fn pressure_work_balance() {
    // Spatial means over a full cosine wavelength include a factor of 1/2.
    let k = 100.;
    let p = 1.;
    let dt = 0.0001;
    for nu in [0., 1e-6] {
        let mut input = [dt, nu, k, p, 0., 0.];
        let mut loss = 0.;
        for _ in 0..1000 {
            let next = pressure(&input).unwrap();
            loss += 1000. * nu * k * dt * (input[5] * input[5] + next[1] * next[1]);
            input[4..].copy_from_slice(&next);
        }
        let [_, _, _, _, h, v] = input;
        let stored = 1000. / (4. * k) * (v * v + restoring(k) * h * h);
        let work = -p * h / 2.;
        assert!((work - stored - loss).abs() < 1e-12);
        assert_eq!(loss > 0., nu > 0.);
    }
}
