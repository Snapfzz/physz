//! One raindrop entering deep calm water: cavity, swell, rebound and rings.
//!
//! Opening follows the energy balance of Lherm et al. (2022), equations 3.1
//! and 3.2 in Lherm and Deguen (2023), doi:10.1017/jfm.2023.297. A hemisphere
//! takes the share Fr^-0.156 of the drop's kinetic energy, and the water around
//! it carries 0.34 of the ideal kinetic energy. Froude and Weber numbers use
//! the drop radius. Their water tanks covered Fr 100 to 1000. Raindrops reach
//! about 4000, so this extrapolates. A surface energy term is added because a
//! raindrop cavity is only a few capillary lengths wide.
//!
//! After the widest moment the surface relaxes as linear gravity-capillary
//! waves with viscous damping. Collapse is not small, so the rebound height is
//! an estimate. The swell shape and the spray launch are declared closures.
use crate::arrivals::still_rain;
use std::f64::consts::PI;

const ADDED: f64 = 0.34;
/// Pure water at 20 C: kg/m³, N/m against air, m²/s.
const DENSITY: f64 = 998.;
const TENSION: f64 = 0.0728;
const VISCOSITY: f64 = 1e-6;
const HEADER: usize = 9;

/// Bessel function of order zero. The periodic trapezoid rule converges
/// geometrically once the points outnumber the oscillations.
fn bessel(x: f64) -> f64 {
    let n = (x / 4.) as usize + 12;
    let term = |i: usize| (x * (PI / 2. * i as f64 / n as f64).sin()).cos();
    ((1..n).map(term).sum::<f64>() + 0.5 * (1. + x.cos())) / n as f64
}

struct Cavity {
    /// Impact energy over pi rho, m⁵/s².
    supply: f64,
    gravity: f64,
    /// Surface tension over density, m³/s².
    tension: f64,
    widest: f64,
}

impl Cavity {
    fn new(radius: f64, speed: f64, gravity: f64, tension: f64) -> Self {
        let froude = speed * speed / (gravity * radius);
        let supply = froude.powf(-0.156) * 2. / 3. * radius.powi(3) * speed * speed;
        // gravity R⁴ / 4 + tension R² = supply
        let root = (tension * tension + gravity * supply).sqrt();
        let widest = (2. * supply / (root + tension)).sqrt();
        Self {
            supply,
            gravity,
            tension,
            widest,
        }
    }
    fn opening_speed(&self, r: f64) -> f64 {
        let left = self.supply - self.gravity * r.powi(4) / 4. - self.tension * r * r;
        (left.max(0.) / (ADDED * r.powi(3))).sqrt()
    }
    /// Cavity radius and time while it opens. Substituting R = widest sin(a)
    /// removes the zero speed at the end.
    fn opening(&self) -> Vec<[f64; 2]> {
        let n = 400;
        let slope = |a: f64| {
            let r = self.widest * a.sin();
            let speed = self.opening_speed(r);
            if r == 0. {
                0.
            } else {
                self.widest * a.cos() / speed
            }
        };
        let step = PI / 2. / f64::from(n);
        let mut time = 0.;
        let mut path = vec![[0., 0.]];
        for i in 0..n {
            time += step * slope((f64::from(i) + 0.5) * step);
            path.push([self.widest * (f64::from(i + 1) * step).sin(), time]);
        }
        path
    }
}

/// Hemisphere below the surface. The swell outside falls with the fourth power
/// of distance and holds the displaced volume.
fn profile(cavity: f64, r: f64) -> f64 {
    if r < cavity {
        -(cavity * cavity - r * r).sqrt()
    } else if cavity == 0. {
        0.
    } else {
        2. / 3. * cavity * (cavity / r).powi(4)
    }
}

/// Drop diameter (mm, 1 to 3), gravity (m/s²), duration (s, up to 2), extent
/// (m, up to 0.5), then time and radius sample counts (2 to 256 each).
///
/// Header: impact speed (m/s), Froude, Weber, widest cavity radius (m), its
/// time (s), highest rebound at the centre (m), its time (s), spray launch
/// speed outward and upward (m/s). Then one row per time from 0 to the
/// duration: spray distance and height (m), then elevation (m) at radii from 0
/// to the extent. Spray leaves the rim when the cavity is twice as wide as the
/// drop, moves without air drag and has landed once its height is negative.
pub fn splash(input: &[f64]) -> Option<Vec<f64>> {
    let &[diameter, gravity, duration, extent, rows, columns] = input else {
        return None;
    };
    let count = |n: f64| (n.fract() == 0. && (2.0..=256.).contains(&n)).then_some(n as usize);
    let (rows, columns) = (count(rows)?, count(columns)?);
    let positive = [gravity, duration, extent];
    if !positive.iter().all(|v| v.is_normal() && *v > 0.) || duration > 2. || extent > 0.5 {
        return None;
    }
    let speed = still_rain(&[diameter, DENSITY, 0.])?[0];
    let radius = diameter * 0.0005;
    let cavity = Cavity::new(radius, speed, gravity, TENSION / DENSITY);
    let path = cavity.opening();
    let [widest, opened] = *path.last()?;
    let launch = 2. * radius;
    if !opened.is_finite() || widest <= launch {
        return None;
    }
    let outward = cavity.opening_speed(launch);
    let upward = outward * 2. / 3.;
    let left = path.iter().find(|p| p[0] >= launch)?[1];

    // Hankel amplitudes of the widest shape. Detail finer than the drop is
    // removed because the shape has a sharp rim.
    let longest = extent + duration;
    let spacing = PI / longest;
    let modes = (4. / radius / spacing).ceil() as usize;
    let fine = widest / 60.;
    let shape: Vec<[f64; 2]> = (0..600)
        .map(|i| (f64::from(i) + 0.5) * fine)
        .map(|r| [r, profile(widest, r) * r * fine])
        .collect();
    // The kernel is read from a table. Linear interpolation errs below 2e-5.
    let reach = (modes as f64 + 1.) * spacing * (600. * fine).max(extent);
    let table: Vec<f64> = (0..=(reach * 100.) as usize + 2)
        .map(|i| bessel(i as f64 / 100.))
        .collect();
    let kernel = |x: f64| {
        let i = (x * 100.) as usize;
        table[i] + (table[i + 1] - table[i]) * (x * 100. - i as f64)
    };
    let waves: Vec<[f64; 4]> = (0..modes)
        .map(|i| {
            let k = (i as f64 + 0.5) * spacing;
            let sum: f64 = shape.iter().map(|[r, v]| v * kernel(k * r)).sum();
            let kept = (-(k * radius / 2.).powi(2)).exp();
            let pull = gravity * k + TENSION / DENSITY * k.powi(3);
            let decay = 2. * VISCOSITY * k * k;
            [k, sum * kept * k * spacing, pull.sqrt(), decay]
        })
        .collect();
    let radii: Vec<f64> = (0..columns)
        .map(|j| extent * j as f64 / (columns - 1) as f64)
        .collect();
    let kernels: Vec<f64> = radii
        .iter()
        .flat_map(|r| waves.iter().map(move |w| w[0] * r))
        .map(kernel)
        .collect();
    let now = |after: f64| -> Vec<f64> {
        let phase = waves.iter();
        phase
            .map(|[_, a, omega, decay]| a * (omega * after).cos() * (-decay * after).exp())
            .collect()
    };
    let mut peak = [0., opened];
    for i in 0..=1000 {
        let after = duration * f64::from(i) / 1000.;
        let height: f64 = now(after).iter().sum();
        if height > peak[0] {
            peak = [height, opened + after];
        }
    }
    let froude = speed * speed / (gravity * radius);
    let weber = DENSITY * speed * speed * radius / TENSION;
    let mut out = Vec::with_capacity(HEADER + rows * (columns + 2));
    out.extend([speed, froude, weber, widest, opened]);
    out.extend([peak[0], peak[1], outward, upward]);
    for i in 0..rows {
        let time = duration * i as f64 / (rows - 1) as f64;
        let flight = time - left;
        out.extend(if flight < 0. {
            [0., -1.]
        } else {
            let rim = launch * 2. / 3.;
            [
                launch + outward * flight,
                rim + upward * flight - gravity * flight * flight / 2.,
            ]
        });
        if time < opened {
            let at = path.partition_point(|p| p[1] <= time).max(1);
            let [[r0, t0], [r1, t1]] = [path[at - 1], path[at]];
            let open = r0 + (r1 - r0) * (time - t0) / (t1 - t0);
            out.extend(radii.iter().map(|&r| profile(open, r)));
        } else {
            let state = now(time - opened);
            out.extend(kernels.chunks_exact(modes).map(|row| {
                let pairs = row.iter().zip(&state);
                pairs.map(|(a, b)| a * b).sum::<f64>()
            }));
        }
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[test]
fn bessel_values() {
    // Abramowitz and Stegun, table 9.1. The first zero is 2.404825557695773.
    for (x, want) in [
        (0., 1.),
        (1., 0.765_197_686_6),
        (5., -0.177_596_771_3),
        (10., -0.245_935_764_5),
        (2.404_825_557_695_773, 0.),
    ] {
        assert!((bessel(x) - want).abs() < 1e-9, "{x}");
    }
}

/// Without surface tension the opening must return the published closed forms
/// at the four measured cases.
#[test]
fn published_cavity_scaling() {
    // Beta(1/2, 5/8)
    let beta = 2.700_143;
    for froude in [103., 444., 706., 979_f64] {
        let (radius, gravity) = (0.0013, 9.81);
        let speed = (froude * gravity * radius).sqrt();
        let cavity = Cavity::new(radius, speed, gravity, 0.);
        let share = froude.powf(-0.156);
        let widest = (8. / 3. * share * froude).powf(0.25);
        assert!((cavity.widest / radius - widest).abs() < 1e-9);
        let time = 0.5
            * (8_f64 / 3.).powf(0.125)
            * beta
            * share.powf(0.125)
            * ADDED.sqrt()
            * froude.powf(0.625);
        let opened = cavity.opening().last().unwrap()[1] * speed / radius;
        assert!((opened / time - 1.).abs() < 1e-3, "{opened} {time}");
    }
}

#[test]
fn two_millimetre_drop() {
    let input = [2., 9.81, 0.4, 0.08, 161., 81.];
    let out = splash(&input).unwrap();
    let (header, rows) = out.split_at(HEADER);
    assert_eq!(rows.len(), 161 * 83);
    let row = |i: usize| &rows[83 * i + 2..83 * (i + 1)];
    let step = 0.4 / 160.;
    // Water is only moved. Compare each row with the water in the cavity.
    let volume = |i: usize| {
        let ring = |(j, z): (usize, &f64)| 2. * PI * z * 0.001 * j as f64 * 0.001;
        row(i).iter().enumerate().map(ring).sum::<f64>()
    };
    let hole = 2. / 3. * PI * header[3].powi(3);
    for i in 0..24 {
        assert!(volume(i).abs() < 0.12 * hole, "{i} {}", volume(i) / hole);
    }
    // The two stages meet at the widest moment.
    let last = (header[4] / step) as usize;
    let jump = |j: usize| (row(last)[j] - row(last + 1)[j]).abs();
    assert!(
        (0..81)
            .filter(|j| !(5..9).contains(j))
            .all(|j| jump(j) < 0.0016)
    );
    // Nothing moves ahead of the waves, and the pool returns to rest.
    assert!(row(2)[60].abs() < 1e-5);
    let deepest = |i: usize| row(i).iter().fold(0_f64, |a, z| a.max(z.abs()));
    assert!(deepest(160) < 0.05 * header[3], "{}", deepest(160));
    // Finer sampling only adds rows.
    let mut fine = input;
    fine[4] = 81.;
    let coarse = splash(&fine).unwrap();
    assert_eq!(coarse[HEADER..HEADER + 83], rows[..83]);
    assert_eq!(coarse[HEADER + 83..HEADER + 166], rows[166..249]);
}

#[test]
fn rejects_out_of_range() {
    let good = [2., 9.81, 0.4, 0.08, 8., 8.];
    assert!(splash(&good).is_some());
    for (i, bad) in [0.5, 0., f64::NAN, 0.6, 1., 2.5].into_iter().enumerate() {
        let mut row = good;
        row[i] = bad;
        assert!(splash(&row).is_none(), "{i}");
    }
    assert!(splash(&good[..5]).is_none());
}
