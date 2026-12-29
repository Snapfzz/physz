//! What the eye needs to know about wet and hot surfaces. Closures for display.
//! No solver reads them back. Sources and limits are in RESEARCH.md under "Rain
//! on the fire".
use std::array::from_fn;

/// A film of 20 µm already hides the dry colour of what it covers (m).
const HIDES: f64 = 2e-5;
/// Film depth at which the grains of a soil are under water (m).
const DROWNS: f64 = 1e-3;

/// Rows of film depth (m), water held inside, what holds it and how much that can
/// hold per unit. Output per row: how wet the surface looks and how much of it
/// standing water covers, both 0 to 1. A soil cell passes its saturation, 1, 1.
/// A cloth passes its retained kg, dry kg and capacity in kg/kg.
pub fn gloss(input: &[f64]) -> Option<Vec<f64>> {
    let (rows, tail) = input.as_chunks::<4>();
    if rows.is_empty() || !tail.is_empty() {
        return None;
    }
    let mut out = Vec::with_capacity(2 * rows.len());
    for &[film, held, base, ratio] in rows {
        let full = base * ratio;
        if !(film >= 0. && held >= 0. && base > 0. && ratio > 0. && full.is_finite())
            || !film.is_finite()
            || !held.is_finite()
        {
            return None;
        }
        // Damp soil darkens fast at first and little near saturation.
        let inside = (held / full).min(1.).sqrt();
        out.push(inside.max((film / HIDES).min(1.)));
        out.push((film / DROWNS).min(1.).sqrt());
    }
    Some(out)
}

/// Second radiation constant (m K) and the wavelengths of the three primaries (m).
const RADIATION: f64 = 0.014_387_77;
const PRIMARIES: [f64; 3] = [610e-9, 550e-9, 465e-9];

/// Glow of soot, char or iron from Wien's law. Input: the temperature that gives
/// red the value 1, then temperatures (K, up to 3000). Output: red, green and blue
/// radiance for each.
pub fn incandescence(input: &[f64]) -> Option<Vec<f64>> {
    let (&reference, kelvins) = input.split_first()?;
    if kelvins.is_empty() || input.iter().any(|k| !(200. ..=3000.).contains(k)) {
        return None;
    }
    let one = RADIATION / (PRIMARIES[0] * reference);
    Some(
        kelvins
            .iter()
            .flat_map(|k| from_fn::<f64, 3, _>(|i| (one - RADIATION / (PRIMARIES[i] * k)).exp()))
            .collect(),
    )
}

/// How far one sees through rain. Input: rain (mm/h), then distances (m). Output:
/// extinction (1/m), then per distance the share of the view that is lost.
/// Carbonneau's power law for optical links, 1.076 R^0.67 dB/km.
pub fn haze(input: &[f64]) -> Option<Vec<f64>> {
    let (&rain, distances) = input.split_first()?;
    if input.iter().any(|v| !v.is_finite() || *v < 0.) {
        return None;
    }
    let extinction = 1.076e-3 * rain.powf(0.67) * std::f64::consts::LN_10 / 10.;
    let out: Vec<_> = std::iter::once(extinction)
        .chain(distances.iter().map(|d| -(-extinction * d).exp_m1()))
        .collect();
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Extinction of the clear day in the photographs that the scenes stand in, 1/m.
const CLEAR_DAY: f64 = 0.0013;
/// Rain under which the cloud deck is closed, mm/h.
const CLOSES: f64 = 2.;
/// Daylight under rain. Input: rain (mm/h) and the distance of the far hills (m).
/// Output: extinction (1/m), share of the hills that is lost to rain, how closed the
/// cloud deck is, then against a clear day the light of the sun and that of the
/// photographed sky, the light of the deck and how far a camera opens up. The last
/// four are by eye.
pub fn daylight(input: &[f64]) -> Option<Vec<f64>> {
    let &[rain, _] = input else {
        return None;
    };
    let seen = haze(input)?;
    let (rains, veil) = (seen[0], seen[1]);
    let deck = (rain / CLOSES).min(1.).max(veil);
    Some(vec![
        CLEAR_DAY + rains,
        veil,
        deck,
        1. - deck,
        1. - 0.5 * deck - 0.22 * veil,
        1.5 * deck,
        1. + 0.6 * deck,
    ])
}

#[test]
fn rain_closes_the_sky() {
    assert_eq!(
        daylight(&[0., 600.]).unwrap(),
        [CLEAR_DAY, 0., 0., 1., 1., 0., 1.]
    );
    let wet = daylight(&[30., 600.]).unwrap();
    assert!(wet[2] == 1. && wet[3] == 0. && wet[0] > CLEAR_DAY);
    assert!(daylight(&[1.]).is_none() && daylight(&[-1., 600.]).is_none());
}

#[test]
fn rain_hides_the_distance() {
    let out = haze(&[25., 0., 1000.]).unwrap();
    // 9.3 dB per kilometre at 25 mm/h.
    assert!((-10. * (1. - out[2]).log10() - 9.299).abs() < 0.001);
    assert_eq!(out[1], 0.);
    assert_eq!(haze(&[0., 500.]).unwrap(), [0., 0.]);
    assert!(haze(&[]).is_none() && haze(&[-1.]).is_none());
}

#[test]
fn wet_surfaces() {
    let out = gloss(&[
        0., 0., 1., 1., 0., 0.25, 1., 1., 2e-5, 0.1, 1., 1., 1., 0., 1., 1., 0., 0.05, 0.1, 0.5,
    ])
    .unwrap();
    assert_eq!(out[..4], [0., 0., 0.5, 0.]);
    assert!(out[4] == 1. && (out[5] - 0.02_f64.sqrt()).abs() < 1e-15);
    // Deep water covers everything. A cloth at capacity is wet and has no pool.
    assert_eq!(out[6..], [1., 1., 1., 0.]);
    for bad in [
        &[0., 0., 1.][..],
        &[],
        &[-1., 0., 1., 1.],
        &[0., 0., 0., 1.],
    ] {
        assert!(gloss(bad).is_none());
    }
}

#[test]
fn glow_of_hot_soot() {
    let out = incandescence(&[1500., 1500., 1200., 1900.]).unwrap();
    assert!((out[0] - 1.).abs() < 1e-12);
    let rows = out.as_chunks::<3>().0;
    // Redder when cooler, and red falls about fifty times from 1500 to 1200 K.
    assert!(rows[1][1] / rows[1][0] < rows[0][1] / rows[0][0]);
    assert!((rows[0][0] / rows[1][0] - 50.95).abs() < 0.1);
    // Wien stays within 1% of Planck at these wavelengths and temperatures.
    for (k, row) in [1500., 1200., 1900.].iter().zip(rows) {
        let planck = |l: f64| 1. / (RADIATION / (l * k)).exp_m1();
        let ratio = planck(550e-9) / planck(610e-9);
        assert!((row[1] / row[0] / ratio - 1.).abs() < 0.01);
    }
    assert!(incandescence(&[1500.]).is_none() && incandescence(&[1500., -1.]).is_none());
}
