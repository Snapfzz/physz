//! Time-averaged gas above an open fire and above a steaming spout. Measured
//! centreline laws, not a flow solver. Sources, checks and limits are in
//! RESEARCH.md under "Fire and steam plumes" and "Rain on the fire".
const G: f64 = 9.80665;
/// Buoyancy constant V / √(2 g z ΔT/T₀), McCaffrey (1979), table 1.
const BUOYANCY: f64 = 0.9;
/// Air: J/(kg K), J/(kg K), Pa. Steam: J/(kg K).
const CP: f64 = 1005.;
const GAS: f64 = 287.05;
const PRESSURE: f64 = 101_325.;
const CP_STEAM: f64 = 1860.;
/// Vapour to air molar mass, and heat of condensation near 22 °C (J/kg).
const MOLAR: f64 = 0.622;
const LATENT: f64 = 2.45e6;
/// The velocity profile is 1.2 times as wide as the temperature profile. This is
/// the area integral of their product over π b².
const PROFILE: f64 = 1.44 / 2.44;

const fn kelvin(c: f64) -> f64 {
    c + 273.15
}

fn density(k: f64) -> f64 {
    PRESSURE / (GAS * k)
}

/// Upward speed (m/s) and time since release (s) at a height above a fire of
/// `kw` kilowatts: continuous flame, intermittent flame, then plume.
pub(crate) fn column(kw: f64, z: f64) -> (f64, f64) {
    let (low, tip) = tips(kw);
    let (middle, upper) = (1.9 * kw.powf(0.2), 1.1 * kw.cbrt());
    let start = 2. * z.min(low).sqrt() / 6.8;
    let flicker = (z.min(tip) - low).max(0.) / middle;
    if z <= low {
        (6.8 * z.sqrt(), start)
    } else if z <= tip {
        (middle, start + flicker)
    } else {
        let rest = 0.75 * (z.powf(4. / 3.) - tip.powf(4. / 3.)) / upper;
        (upper / z.cbrt(), start + flicker + rest)
    }
}

/// Top of the continuous flame and of the visible flame (m).
pub(crate) fn tips(kw: f64) -> (f64, f64) {
    let scale = kw.powf(0.4);
    (0.08 * scale, 0.2 * scale)
}

/// Gas on the axis at a height: speed (m/s), age (s), rise above the air (K),
/// radius where the rise falls to 1/e (m) and heat per volume (J/m³). `carried`
/// is the heat that was not radiated (W).
pub(crate) fn gas(kw: f64, carried: f64, bed: f64, air: f64, h: f64) -> [f64; 5] {
    let (speed, age) = column(kw, h);
    let ambient = kelvin(air);
    let low = tips(kw).0;
    // V²/z keeps its limit at the fuel bed.
    let pull = if h <= low {
        6.8 * 6.8
    } else {
        speed * speed / h
    };
    let rise = ambient * pull / (BUOYANCY * BUOYANCY * 2. * G);
    let heat = density(ambient + rise) * CP * rise;
    // The gas carries the heat that was not radiated. Low in the flame the
    // fuel bed is narrower than that and sets the width.
    let mut radius = (carried / (PROFILE * std::f64::consts::PI * heat * speed)).sqrt();
    if h <= low {
        radius = radius.min(bed);
    }
    [speed, age, rise, radius, heat]
}

/// Header: heat delivered to the pot (W), the fraction of released heat that
/// reaches it, radiated fraction of the release, fuel bed radius (m), air (°C),
/// wind along x and z (m/s), smoke per delivered heat (kg/J) and its extinction
/// (m²/kg). Then heights above the fuel bed (m).
/// Output: released heat (W), radiated heat (W), top of the continuous flame and
/// of the visible flame (m), puffs per second. Then per height: time since release
/// (s), drift along x and z (m), speed (m/s), gas (°C), radius where the
/// temperature rise falls to 1/e (m), smoke extinction on the axis (1/m).
/// Without heat every value is zero and the gas is air.
pub fn flame(input: &[f64]) -> Option<Vec<f64>> {
    let (&[delivered, share, radiant, bed, air, x, z, smoke, extinction], heights) =
        input.split_first_chunk::<9>()?;
    if input.iter().any(|v| !v.is_finite())
        || delivered < 0.
        || !(share > 0. && share <= 1.)
        || !(0. ..1.).contains(&radiant)
        || bed <= 0.
        || kelvin(air) <= 0.
        || smoke < 0.
        || extinction < 0.
        || heights.iter().any(|&h| h < 0.)
    {
        return None;
    }
    let release = delivered / share;
    let kw = release / 1000.;
    let (low, tip) = tips(kw);
    let mut out = vec![release, release * radiant, low, tip, 0.];
    if delivered == 0. {
        out.extend(heights.iter().flat_map(|_| [0., 0., 0., 0., air, 0., 0.]));
        return Some(out);
    }
    // Cetegen and Ahmed (1993), for the bed diameter in metres.
    out[4] = 1.5 / (2. * bed).sqrt();
    let carried = release * (1. - radiant);
    for &h in heights {
        let [speed, age, rise, radius, heat] = gas(kw, carried, bed, air, h);
        let dose = smoke * delivered * heat / carried * extinction;
        out.extend([age, x * age, z * age, speed, air + rise, radius, dose]);
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Heat release lost per kilogram of water a wood fire receives (J/kg), Noaki et
/// al. (2018).
pub(crate) const QUENCH: f64 = 12e6;
/// Rasbash (1986): 6 g/m² s put a wood crib out in a minute, and 2.5 g/m² s is the
/// least that ever would. A first-order approach to the wet state then takes this
/// many seconds: 60 / ln(6 / 3.5).
pub(crate) const SOAK: f64 = 111.;
/// Glowing charcoal needs about 10 g/m² s against 2.5 for flames, same review.
const CHARCOAL: f64 = 4.;
/// Latent heat of water at 20 °C, J/kg. Sensible over latent heat at which gas
/// mixing into saturated air at 20 °C just follows the saturation curve:
/// psychrometric constant 66.7 Pa/K over its slope 144.7 Pa/K.
pub(crate) const BOIL: f64 = 2.45e6;
const CLOUD: f64 = 0.46;

/// Rain on a wood fire. Input: heat the dry fire puts into a pot (W), the share of
/// its release that this is, radius of the fire bed (m), rain in this step (kg/m²),
/// wetness and glow from the last step (0 to 1), seconds. Output: heat released (W),
/// heat into the pot (W), heat into the pot that the embers alone still stand for
/// (W), wetness, glow, water boiled off (kg) and the part of it that
/// condenses into view (kg).
///
/// Steam mixed with enough hot gas never reaches its dew point and stays clear.
/// In saturated air at 20 °C cloud forms once the heat carried by the gas falls
/// under 0.46 of the latent heat of the steam. The output takes a linear share
/// below that. Radiation and the heat of embers without flames are not counted.
///
/// Wetness 1 means the flames are out. They stay out until the host lights the
/// fire again with wetness 0 and glow 1. Without heat the state is kept.
pub fn hearth(input: &[f64]) -> Option<[f64; 7]> {
    let &[pot, share, bed, rain, wetness, glow, dt] = input else {
        return None;
    };
    if input.iter().any(|v| !v.is_finite() || *v < 0.)
        || !(share > 0. && share <= 1.)
        || wetness > 1.
        || glow > 1.
        || bed == 0.
        || dt == 0.
    {
        return None;
    }
    if pot == 0. {
        return Some([0., 0., 0., wetness, glow, 0., 0.]);
    }
    let dry = pot / share;
    // The flow that would put the flames out after a long time.
    let least = dry / QUENCH;
    let caught = rain * std::f64::consts::PI * bed * bed;
    let load = caught / dt / least;
    let left = (-dt / SOAK).exp();
    let hot = (1. - load / CHARCOAL).max(0.);
    let ember = hot + (glow - hot) * left;
    let next = (load + (wetness - load) * left).min(1.);
    let out = if wetness == 1. || next == 1. {
        // Embers without flames only cool. Their share of the water still boils.
        let ember = ember.min(glow);
        let steam = caught * ember;
        [0., 0., pot * ember, 1., ember, steam, steam]
    } else {
        // Water that the wood does not keep has left as steam.
        let steam = (caught - least * SOAK * (next - wetness)).max(0.);
        let burns = 1. - next;
        let latent = steam / dt * BOIL;
        let cloud = if latent > 0. {
            (1. - dry * burns * (1. - share) / latent / CLOUD).max(0.)
        } else {
            0.
        };
        [
            dry * burns,
            pot * burns,
            pot * ember,
            next,
            ember,
            steam,
            steam * cloud,
        ]
    };
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Saturated vapour mass fraction at a temperature (°C), Alduchov and Eskridge
/// (1996), equation 21.
fn saturated(c: f64) -> f64 {
    let vapour = (610.94 * (17.625 * c / (c + 243.04)).exp()).min(PRESSURE);
    MOLAR * vapour / (PRESSURE - (1. - MOLAR) * vapour)
}

/// Header: water in the pot before and after (kg), seconds, air (°C), relative humidity (0 to 1),
/// wind along x and z (m/s), droplet radius (m). Then heights above the spout (m).
/// Output: steam (kg/s), then per height the seven values of [`flame`], where the
/// extinction comes from water that condenses as the steam mixes with the air.
/// A spout below boiling gives water vapour the same way, as a slower plume.
pub fn steam(input: &[f64]) -> Option<Vec<f64>> {
    let (&[before, after, dt, air, humidity, x, z, droplet], heights) =
        input.split_first_chunk::<8>()?;
    if input.iter().any(|v| !v.is_finite())
        || !(0. ..=before).contains(&after)
        || dt <= 0.
        || !(-40. ..60.).contains(&air)
        || !(0. ..=1.).contains(&humidity)
        || droplet <= 0.
        || heights.iter().any(|&h| h < 0.)
    {
        return None;
    }
    let rate = (before - after) / dt;
    let mut out = vec![rate];
    if rate == 0. {
        out.extend(heights.iter().flat_map(|_| [0., 0., 0., 0., air, 0., 0.]));
        return Some(out);
    }
    let ambient = kelvin(air);
    let damp = humidity * saturated(air);
    // Steam at 100 °C rises like air this much warmer than its surroundings.
    let lift = ambient * (kelvin(100.) * GAS / (MOLAR * PRESSURE) * density(ambient) - 1.);
    let kw = rate * CP * lift / 1000.;
    let upper = 1.1 * kw.cbrt();
    let fall = ambient * upper * upper / (BUOYANCY * BUOYANCY * 2. * G);
    // The plume law starts where it holds pure steam.
    let origin = (fall / lift).powf(0.6);
    for &h in heights {
        let s = h + origin;
        let speed = upper / s.cbrt();
        let age = 0.75 * (s.powf(4. / 3.) - origin.powf(4. / 3.)) / upper;
        let share = (fall * s.powf(-5. / 3.) / lift).min(1.);
        let water = share + (1. - share) * damp;
        let capacity = share * CP_STEAM + (1. - share) * CP;
        let mixed = (share * CP_STEAM * 100. + (1. - share) * CP * air) / capacity;
        // Condensation warms the mixture until the rest of the vapour saturates it.
        let warm = |liquid: f64| mixed + LATENT * liquid / capacity;
        let (mut dry, mut wet) = (0., water);
        if water <= saturated(mixed) {
            wet = 0.;
        }
        for _ in 0..52 {
            let half = 0.5 * (dry + wet);
            if water - half > saturated(warm(half)) {
                dry = half;
            } else {
                wet = half;
            }
        }
        let gas = warm(wet);
        let mass = density(kelvin(gas));
        let radius = (rate / (PROFILE * std::f64::consts::PI * mass * share * speed)).sqrt();
        // Drops much larger than a wavelength block twice their cross-section.
        let fog = 1.5 * wet * mass / (1000. * droplet);
        out.extend([age, x * age, z * age, speed, gas, radius, fog]);
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fire(watts: f64, heights: &[f64]) -> Vec<f64> {
        let mut row = vec![watts, 1., 0.2, 0.15, 20., 1.8, 2.4, 1e-9, 8700.];
        row.extend(heights);
        flame(&row).unwrap()
    }

    /// Readings that were not used to fit the three velocity laws.
    #[test]
    fn matches_measured_flames() {
        // Thomas: 252 kW over a similar burner reached 1.90 m.
        assert!((fire(252e3, &[])[3] - 1.9).abs() < 0.1);
        // McCaffrey's film of the 33 kW fire: 0.3 and 0.8 m, eight frames a cycle at 24 per second.
        let film = fire(33e3, &[]);
        assert!((film[2] - 0.3).abs() < 0.03 && (film[3] - 0.8).abs() < 0.03);
        assert!((film[4] - 3.).abs() < 0.3);
        // His tip is 320 °C above the room.
        let tip = fire(33e3, &[film[3] + 1e-9]);
        assert!((tip[9] - 20. - 320.).abs() < 10.);
    }

    /// Integrate the drawn profiles: they must carry the heat that was not radiated.
    #[test]
    fn plume_carries_its_heat() {
        for h in [0.9, 1.5, 3.] {
            let row = &fire(33e3, &[h])[5..];
            let (speed, rise, b) = (row[3], row[4] - 20., row[5]);
            let ring = b / 500.;
            let flux: f64 = (0..4000)
                .map(|i| {
                    let r = (f64::from(i) + 0.5) * ring;
                    let warm = rise * (-(r / b).powi(2)).exp();
                    let up = speed * (-(r / (1.2 * b)).powi(2)).exp();
                    density(kelvin(row[4])) * CP * warm * up * std::f64::consts::TAU * r * ring
                })
                .sum();
            assert!((flux / (0.8 * 33e3) - 1.).abs() < 1e-4, "{h} {flux}");
        }
    }

    #[test]
    fn gas_leaves_the_bed_and_drifts_with_the_wind() {
        let n = 4000;
        let heights: Vec<f64> = (0..=n).map(|i| 3. * f64::from(i) / f64::from(n)).collect();
        let out = fire(21e3, &heights);
        let rows = out[5..].as_chunks::<7>().0;
        let mut age = 0.;
        for (pair, h) in rows.windows(2).zip(heights.windows(2)) {
            if h[0] > 0. {
                age += (h[1] - h[0]) * 0.5 * (1. / pair[0][3] + 1. / pair[1][3]);
            } else {
                age = pair[1][0];
            }
            assert!(pair[1][0] > pair[0][0]);
            assert!((pair[1][1] / pair[1][0] - 1.8).abs() < 1e-12);
            assert!((pair[1][2] / pair[1][0] - 2.4).abs() < 1e-12);
        }
        assert!((age / rows[n as usize][0] - 1.).abs() < 2e-3);
        assert_eq!(rows[0][5], 0.15);
    }

    const BED: f64 = 0.24;
    const SHARE: f64 = 0.145;

    /// Seconds until the flames are out, or None within an hour.
    fn douse(pot: f64, mm_per_hour: f64, hz: f64) -> Option<f64> {
        let mut row = [pot, SHARE, BED, mm_per_hour / 3600. / hz, 0., 1., 1. / hz];
        (1..=(3600. * hz) as u32).find_map(|i| {
            let out = hearth(&row).unwrap();
            row[4..6].copy_from_slice(&out[3..5]);
            (out[3] == 1.).then_some(f64::from(i) / hz)
        })
    }

    #[test]
    fn rain_weakens_and_quenches_a_wood_fire() {
        // The campfire of the playground: 22 kW on a bed 0.24 m in radius.
        let dry = 3200. / SHARE;
        let area = std::f64::consts::PI * BED * BED;
        let limit = dry / QUENCH / area * 3600.;
        assert!((limit - 36.6).abs() < 0.1, "{limit}");
        assert_eq!(douse(3200., 0.99 * limit, 1.), None);
        // Rasbash's crib: 6 against 2.5 g/m² s takes a minute.
        let minute = douse(3200., 2.4 * limit, 60.).unwrap();
        assert!((minute - 60.).abs() < 0.5, "{minute}");
        for hz in [10., 30., 120.] {
            assert!((douse(3200., 2.4 * limit, hz).unwrap() - minute).abs() <= 1. / hz);
        }
        // Steady light rain removes 12 kJ per gram and boils off completely.
        let mut row = [3200., SHARE, BED, 10. / 3600., 0., 1., 1.];
        let (mut boiled, mut fallen) = (0., 0.);
        for _ in 0..3000 {
            let out = hearth(&row).unwrap();
            row[4..6].copy_from_slice(&out[3..5]);
            boiled += out[5];
            fallen += row[3] * area;
        }
        let out = hearth(&row).unwrap();
        assert!(((dry - out[0]) / (row[3] * area) / QUENCH - 1.).abs() < 1e-9);
        assert!((out[1] / out[0] - SHARE).abs() < 1e-12);
        assert!((out[5] / (row[3] * area) - 1.).abs() < 1e-9);
        let held = dry / QUENCH * SOAK * row[4];
        assert!((fallen - boiled - held).abs() < 1e-9);
        // The fire is far too hot for that steam to show.
        assert!(out[6] == 0. && out[5] > 0.);
        // Shortly before the flames go out it does.
        let last = hearth(&[3200., SHARE, BED, 0.025, 0.98, 0.5, 1.]).unwrap();
        assert!(last[6] > 0. && last[6] < last[5] && last[3] < 1.);
        // The wood dries once the rain stops, and the flames come back.
        row[3] = 0.;
        for _ in 0..3000 {
            let out = hearth(&row).unwrap();
            row[4..6].copy_from_slice(&out[3..5]);
        }
        assert!(row[4] < 1e-9 && row[5] > 1. - 1e-9);
    }

    #[test]
    fn a_dead_fire_stays_dead() {
        let out = hearth(&[3200., SHARE, BED, 0., 1., 0.4, 60.]).unwrap();
        assert_eq!(out, [0., 0., 1280., 1., 0.4, 0., 0.]);
        let rained = hearth(&[3200., SHARE, BED, 0.025, 1., 0.4, 1.]).unwrap();
        assert!(rained[0] == 0. && rained[4] < 0.4 && rained[5] > 0. && rained[5] < 0.0045);
        let cold = hearth(&[0., SHARE, BED, 1., 0.5, 0.7, 1.]);
        assert_eq!(cold, Some([0., 0., 0., 0.5, 0.7, 0., 0.]));
        let row = [3200., SHARE, BED, 0.01, 0., 1., 1.];
        assert!(hearth(&row).is_some() && hearth(&row[..6]).is_none());
        for (at, bad) in [
            (0, -1.),
            (1, 1.1),
            (2, 0.),
            (3, f64::NAN),
            (4, 1.1),
            (5, -0.1),
            (6, 0.),
        ] {
            let mut row = row;
            row[at] = bad;
            assert!(hearth(&row).is_none(), "{at}");
        }
    }

    #[test]
    fn no_heat_no_flame_and_no_water_no_steam() {
        assert_eq!(
            fire(0., &[1.]),
            [0., 0., 0., 0., 0., 0., 0., 0., 0., 20., 0., 0.]
        );
        let dry = steam(&[1., 1., 1., 20., 0.5, 3., 0., 5e-6, 0.3]).unwrap();
        assert_eq!(dry, [0., 0., 0., 0., 0., 20., 0., 0.]);
        assert!(flame(&[1., 0., 0.2, 0.15, 20., 0., 0., 0., 0.]).is_none());
        assert!(steam(&[1., 0., 1., 20., 1.1, 0., 0., 5e-6]).is_none());
        assert!(steam(&[1., 2., 1., 20., 0.5, 0., 0., 5e-6]).is_none());
        assert!(steam(&[1., 0., 0., 20., 0.5, 0., 0., 5e-6]).is_none());
    }

    /// Height at which the cloud has evaporated.
    fn cloud(kg: f64, air: f64, humidity: f64) -> f64 {
        let heights: Vec<f64> = (0..20_000).map(|i| f64::from(i) * 1e-3).collect();
        let mut row = vec![kg, 0., 1., air, humidity, 0., 0., 5e-6];
        row.extend(&heights);
        let out = steam(&row).unwrap();
        let rows = out[1..].as_chunks::<7>().0;
        heights[rows.iter().rposition(|r| r[6] > 0.).unwrap()]
    }

    #[test]
    fn cloud_grows_with_steam_cold_and_damp() {
        let base = cloud(1e-3, 15., 0.6);
        // Buoyant steam clouds scale with the 2/5 power of the flow.
        assert!((cloud(4e-3, 15., 0.6) / base / 4_f64.powf(0.4) - 1.).abs() < 0.01);
        assert!(cloud(1e-3, 0., 0.6) > base && cloud(1e-3, 15., 0.9) > base);
        assert!(cloud(1e-3, 30., 0.3) < base);
        println!("cloud height at 1 g/s, 15 °C, 60%: {base} m");
    }
}
