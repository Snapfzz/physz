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
//!
//! [`plunge`] is the same surface under a falling stone. [`patter`] is the same
//! drop on wet ground.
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
        Self::supplied(supply, gravity, tension)
    }
    fn supplied(supply: f64, gravity: f64, tension: f64) -> Self {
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

/// Elevations while the cavity opens along `path`.
fn opened_row(path: &[[f64; 2]], time: f64, radii: &[f64]) -> Vec<f64> {
    let at = path.partition_point(|p| p[1] <= time).max(1);
    let [[r0, t0], [r1, t1]] = [path[at - 1], path[at]];
    let open = r0 + (r1 - r0) * (time - t0) / (t1 - t0);
    radii.iter().map(|&r| profile(open, r)).collect()
}

/// The widest cavity left to linear gravity-capillary waves with damping.
struct Waves {
    /// Wavenumber, amplitude, angular frequency and decay rate.
    modes: Vec<[f64; 4]>,
    radii: Vec<f64>,
    kernels: Vec<f64>,
}

impl Waves {
    /// `blur` removes detail that only the sharp rim of the shape holds. No wave
    /// may travel farther than `longest`. The depth may be infinite.
    fn new(
        widest: f64,
        blur: f64,
        longest: f64,
        gravity: f64,
        depth: f64,
        extent: f64,
        columns: usize,
    ) -> Self {
        let spacing = PI / longest;
        let count = (4. / blur / spacing).ceil() as usize;
        let fine = widest / 60.;
        let shape: Vec<[f64; 2]> = (0..600)
            .map(|i| (f64::from(i) + 0.5) * fine)
            .map(|r| [r, profile(widest, r) * r * fine])
            .collect();
        // The kernel is read from a table. Linear interpolation errs below 2e-5.
        let reach = (count as f64 + 1.) * spacing * (600. * fine).max(extent);
        let table: Vec<f64> = (0..=(reach * 100.) as usize + 2)
            .map(|i| bessel(i as f64 / 100.))
            .collect();
        let kernel = |x: f64| {
            let i = (x * 100.) as usize;
            table[i] + (table[i + 1] - table[i]) * (x * 100. - i as f64)
        };
        let modes: Vec<[f64; 4]> = (0..count)
            .map(|i| {
                let k = (i as f64 + 0.5) * spacing;
                let sum: f64 = shape.iter().map(|[r, v]| v * kernel(k * r)).sum();
                let kept = (-(k * blur / 2.).powi(2)).exp();
                let pull = gravity * k + TENSION / DENSITY * k.powi(3);
                let decay = 2. * VISCOSITY * k * k;
                let omega = (pull * (k * depth).tanh()).sqrt();
                [k, sum * kept * k * spacing, omega, decay]
            })
            .collect();
        let radii: Vec<f64> = (0..columns)
            .map(|j| extent * j as f64 / (columns - 1) as f64)
            .collect();
        let kernels = radii
            .iter()
            .flat_map(|r| modes.iter().map(move |w| w[0] * r))
            .map(kernel)
            .collect();
        Self {
            modes,
            radii,
            kernels,
        }
    }
    /// Mode heights at a time after the widest moment.
    fn now(&self, after: f64) -> Vec<f64> {
        let modes = self.modes.iter();
        modes
            .map(|[_, a, omega, decay]| a * (omega * after).cos() * (-decay * after).exp())
            .collect()
    }
    fn row(&self, after: f64) -> Vec<f64> {
        let state = self.now(after);
        self.kernels
            .chunks_exact(self.modes.len())
            .map(|row| row.iter().zip(&state).map(|(a, b)| a * b).sum())
            .collect()
    }
    /// Highest centre and its time after the widest moment, within `duration`.
    fn rebound(&self, duration: f64) -> [f64; 2] {
        let mut peak = [0., 0.];
        for i in 0..=1000 {
            let after = duration * f64::from(i) / 1000.;
            let height: f64 = self.now(after).iter().sum();
            if height > peak[0] {
                peak = [height, after];
            }
        }
        peak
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

    let waves = Waves::new(
        widest,
        radius,
        extent + duration,
        gravity,
        f64::INFINITY,
        extent,
        columns,
    );
    let peak = waves.rebound(duration);
    let froude = speed * speed / (gravity * radius);
    let weber = DENSITY * speed * speed * radius / TENSION;
    let mut out = Vec::with_capacity(HEADER + rows * (columns + 2));
    out.extend([speed, froude, weber, widest, opened]);
    out.extend([peak[0], opened + peak[1], outward, upward]);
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
        out.extend(if time < opened {
            opened_row(&path, time, &waves.radii)
        } else {
            waves.row(time - opened)
        });
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// One raindrop on a thin film: rain on wet ground, stone or wood. Input: drop
/// diameter (mm, 1 to 3), film depth (m, up to one diameter), gravity (m/s²), wind
/// along x and z (m/s), duration (s, up to 2), time count (2 to 256).
///
/// Header: fall speed (m/s), sideways drift along x and z per metre of fall, the
/// splash number We Oh^-0.4 and the number above which the drop breaks up after
/// Cossali et al. (1997). Then per time: radius of the ring in the film (m), and
/// distance and height (m) of the beads its rim throws. Beads below the threshold
/// or back on the ground have height -1.
///
/// The ring is the front between film and drop water, moving at half the speed of
/// the water behind it while the drop's kinetic energy is kept, the picture of
/// Yarin and Weiss (1995) without losses. Beads leave as in [`splash`], a declared
/// closure.
pub fn patter(input: &[f64]) -> Option<Vec<f64>> {
    let &[millimetres, film, gravity, x, z, duration, count] = input else {
        return None;
    };
    let rows = (count.fract() == 0. && (2.0..=256.).contains(&count)).then_some(count as usize)?;
    let speed = still_rain(&[millimetres, DENSITY, 0.])?[0];
    let diameter = millimetres * 1e-3;
    if input.iter().any(|v| !v.is_finite())
        || !(film > 0. && film <= diameter)
        || gravity <= 0.
        || !(duration > 0. && duration <= 2.)
    {
        return None;
    }
    let weber = DENSITY * speed * speed * diameter / TENSION;
    let ohnesorge = VISCOSITY * DENSITY / (DENSITY * TENSION * diameter).sqrt();
    let number = weber * ohnesorge.powf(-0.4);
    let least = 2100. + 5880. * (film / diameter).powf(1.44);
    let cavity = Cavity::new(diameter / 2., speed, gravity, TENSION / DENSITY);
    let outward = cavity.opening_speed(diameter);
    let upward = outward * 2. / 3.;
    let spread = speed * (diameter.powi(3) / (6. * film)).sqrt();
    let mut out = vec![speed, x / speed, z / speed, number, least];
    for i in 0..rows {
        let t = duration * i as f64 / (rows - 1) as f64;
        let height = upward * t - gravity * t * t / 2.;
        out.push((spread * t).sqrt());
        out.push(diameter + outward * t);
        out.push(if number > least && height >= 0. {
            height
        } else {
            -1.
        });
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Height (m) that the fastest drops of water reach that breaks at `speed` (m/s), and
/// their time in the air (s). No drop gets more energy per mass than the water had.
///
/// The surface holds while that energy cannot lift a lump of its own size against
/// weight and tension, g L + s / (rho L), for any size L. The least of it, at the
/// capillary length, is 2 sqrt(s g / rho), so water slower than 0.33 m/s stays whole.
/// Drag and the number of drops are left out.
pub fn leap(speed: f64, gravity: f64) -> [f64; 2] {
    let twice = speed * speed;
    if twice > 4. * (TENSION * gravity / DENSITY).sqrt() {
        [twice / (2. * gravity), 2. * speed / gravity]
    } else {
        [0.; 2]
    }
}
#[test]
fn water_breaks_only_when_it_is_fast() {
    assert_eq!(leap(0., 9.81), [0.; 2]);
    assert_eq!(leap(0.32, 9.81), [0.; 2]);
    // The least speed over all sizes of lump, found by trying them.
    let need = |mm: f64| 9.81 * mm / 1e3 + TENSION / (DENSITY * mm / 1e3);
    let least = (1..200).map(|k| need(k as f64 / 10.)).fold(9., f64::min);
    assert!(leap((2. * least).sqrt() * 1.001, 9.81)[0] > 0.);
    assert!(leap((2. * least).sqrt() * 0.999, 9.81)[0] == 0.);
    // Water that fell 0.8 m comes back up to 0.8 m at most.
    let [high, air] = leap((2. * 9.81 * 0.8_f64).sqrt(), 9.81);
    assert!((high - 0.8).abs() < 1e-12 && (air - 0.8077).abs() < 1e-3);
}

#[test]
fn rain_splashes_on_wet_ground() {
    let row = [2., 3e-4, 9.81, 0.65, -1.3, 0.3, 101.];
    let out = patter(&row).unwrap();
    assert!((out[0] - 6.49).abs() < 0.13);
    // Wind carries the drop as far sideways as its speed is a share of the fall.
    assert!((out[1] * out[0] - 0.65).abs() < 1e-12 && (out[2] * out[0] + 1.3).abs() < 1e-12);
    assert!(out[3] > 5. * out[4]);
    let rows = out[5..].as_chunks::<3>().0;
    // The water behind the ring holds the energy of the drop at every radius.
    let (d, h) = (2e-3_f64, 3e-4);
    for i in [10, 50, 90] {
        let front = (rows[i + 1][0] - rows[i - 1][0]) / 0.006;
        let film = PI * rows[i][0].powi(2) * h * (2. * front).powi(2);
        let drop = PI * d.powi(3) / 6. * out[0].powi(2);
        assert!((film / drop - 1.).abs() < 0.01, "{i}");
    }
    assert!(rows[1][2] > 0. && rows[100][2] == -1.);
    // A fine drop on a film as deep as itself merges with it and throws nothing.
    let calm = patter(&[1., 1e-3, 9.81, 0., 0., 0.2, 3.]).unwrap();
    assert!(calm[3] < calm[4] && calm[7] == -1.);
    for (at, bad) in [(0, 0.5), (1, 0.), (1, 0.003), (2, 0.), (5, 3.), (6, 1.)] {
        let mut row = row;
        row[at] = bad;
        assert!(patter(&row).is_none(), "{at} {bad}");
    }
}

const FULL: f64 = 0.5;
/// Aristoff et al. (2010) section III: mean added mass and drag of a sphere
/// that trails an open cavity, and the square of the cavity cone's slope.
const TRAILING: [f64; 2] = [0.25, 0.07];
const CONE: f64 = 0.14;
/// Newtonian drag of a wetted sphere, as in Billa et al. (2025).
const WETTED: f64 = 0.5;

/// Time, height of the centre above the still surface, upward speed.
type Sink = [f64; 3];

struct Entry {
    path: Vec<Sink>,
    touched: f64,
    speed: f64,
    pinch: [f64; 2],
    landed: f64,
    /// Work on the water while the stone was above the pinch, J.
    supply: f64,
}

/// Free fall, entry with a trailing cavity after equations 2 and 12 to 14 of
/// Aristoff et al., then a wetted stone until it lies on the bed.
fn sink(r: f64, density: f64, fall: f64, depth: f64, g: f64, duration: f64) -> Entry {
    let volume = 4. / 3. * PI * r.powi(3);
    let mass = density * volume;
    let touched = (2. * fall / g).sqrt();
    let speed = g * touched;
    let step = (r / g).sqrt() / 400.;
    let floor = r - depth;
    // Upward force of the water, N, at height y and upward speed v.
    let force = |open: bool, y: f64, v: f64| {
        let sunk = (r - y).clamp(0., 2. * r);
        let (lift, area, drag) = if open {
            let z = (-y).max(0.);
            let wet = sunk.min(r);
            (
                PI * wet * wet * (r - wet / 3.) + PI * r * r * z,
                PI * (r * r - y.max(0.).powi(2)).max(0.),
                TRAILING[1],
            )
        } else {
            (PI * sunk * sunk * (r - sunk / 3.), PI * r * r, WETTED)
        };
        DENSITY * (g * lift - 0.5 * drag * area * v * v.abs())
    };
    let mut path = vec![[0., r + fall, 0.]];
    let falling = (touched / step).ceil() as usize;
    for i in 1..=falling {
        let t = touched * i as f64 / falling as f64;
        path.push([t, r + fall - g * t * t / 2., -g * t]);
    }
    let (mut t, mut y, mut v) = (touched, r, -speed);
    let mut open = true;
    let mut pinch = [f64::INFINITY, 0.];
    let mut work = vec![[0., 0.]];
    let mut landed = -1.;
    while t < duration || open {
        let coefficient = if open { TRAILING[0] } else { FULL };
        let inertia = mass + coefficient * DENSITY * volume;
        let push = |y: f64, v: f64| (force(open, y, v) - mass * g) / inertia;
        let mid = v + 0.5 * step * push(y, v);
        let next = y + step * mid;
        v += step * push(y + 0.5 * step * v, mid);
        if open {
            let [_, done] = work[work.len() - 1];
            work.push([-next, done + force(true, y, mid) * (y - next)]);
        }
        y = next;
        t += step;
        if landed < 0. && y <= floor {
            landed = t;
        }
        if landed >= 0. {
            (y, v) = (floor, 0.);
        }
        if open {
            // A section opened at depth z now closes after this long.
            let z = -y;
            if z > 0. && landed < 0. {
                let out = CONE.sqrt() * -v;
                let shut = t + r * (out + (out * out + g * z).sqrt()) / (g * z);
                if shut < pinch[0] {
                    pinch = [shut, z];
                }
            }
            open = t < pinch[0];
        }
        path.push([t, y, v]);
        // A light stone stops without a pinch only outside the accepted range.
        if t > duration + 100. * touched {
            break;
        }
    }
    let supply = work
        .iter()
        .take_while(|w| w[0] <= pinch[1])
        .last()
        .map_or(0., |w| w[1]);
    Entry {
        path,
        touched,
        speed,
        pinch,
        landed,
        supply,
    }
}

const PLUNGE: usize = 13;

/// One stone released above calm water at 20 C, treated as a sphere.
///
/// Radius (m, 0.01 to 0.5), density (kg/m³, 1200 to 9000), clearance under
/// the stone (m), water depth (m), gravity (m/s²), duration from release (s, up
/// to 20), extent (m, up to 50), then time and radius counts (2 to 1024 and 2
/// to 256).
///
/// Header: contact speed (m/s) and time (s), Froude number from the radius,
/// pinch depth (m) and time (s), time on the bed (s, -1 if not reached), energy
/// left to the surface (J), widest surface cavity (m) and its time (s), highest
/// rebound (m) and its time (s), spray launch speed outward and upward (m/s).
/// Then one row per time from release: height of the stone's centre above the
/// still surface (m), its upward speed (m/s), spray distance and height (m, -1
/// before launch), then elevation (m) at radii from 0 to the extent.
///
/// The surface receives the work done on the water above the pinch. The rest
/// stays with the trapped air. That share, the hemisphere, the swell and the
/// spray launch at 1.25 stone radii are declared closures. Air drag, the stone's
/// spin, shoaling and the shore are left out. Returns `None` when the cavity
/// would reach the bed.
pub fn plunge(input: &[f64]) -> Option<Vec<f64>> {
    let &[
        radius,
        density,
        fall,
        depth,
        gravity,
        duration,
        extent,
        rows,
        columns,
    ] = input
    else {
        return None;
    };
    let count =
        |n: f64, most: f64| (n.fract() == 0. && (2.0..=most).contains(&n)).then_some(n as usize);
    let (rows, columns) = (count(rows, 1024.)?, count(columns, 256.)?);
    let within = [
        (radius, 0.01, 0.5),
        (density, 1200., 9000.),
        (fall, radius, 100.),
        (depth, 2. * radius, 1e4),
        (gravity, 1., 30.),
        (duration, 0.01, 20.),
        (extent, radius, 50.),
    ];
    if !within.iter().all(|(v, a, b)| (a..=b).contains(&v)) {
        return None;
    }
    let entry = sink(radius, density, fall, depth, gravity, duration);
    let cavity = Cavity::supplied(entry.supply / (PI * DENSITY), gravity, TENSION / DENSITY);
    let path = cavity.opening();
    let [widest, opened] = *path.last()?;
    let launch = 1.25 * radius;
    if !opened.is_finite() || widest <= launch || widest >= depth {
        return None;
    }
    let outward = cavity.opening_speed(launch);
    let upward = outward * 2. / 3.;
    let left = path.iter().find(|p| p[0] >= launch)?[1];
    let longest = extent + duration * (gravity * depth).sqrt();
    let waves = Waves::new(
        widest,
        widest / 5.,
        longest,
        gravity,
        depth,
        extent,
        columns,
    );
    let peak = waves.rebound(duration);
    let start = entry.touched;
    let mut out = Vec::with_capacity(PLUNGE + rows * (columns + 4));
    out.extend([entry.speed, start, entry.speed.powi(2) / (gravity * radius)]);
    out.extend([entry.pinch[1], entry.pinch[0], entry.landed, entry.supply]);
    out.extend([widest, start + opened, peak[0], start + opened + peak[1]]);
    out.extend([outward, upward]);
    for i in 0..rows {
        let time = duration * i as f64 / (rows - 1) as f64;
        let at = entry.path.partition_point(|p| p[0] <= time);
        let (a, b) = (entry.path[at - 1], entry.path[at.min(entry.path.len() - 1)]);
        let share = if b[0] > a[0] {
            (time - a[0]) / (b[0] - a[0])
        } else {
            0.
        };
        out.extend([1, 2].map(|k| a[k] + share * (b[k] - a[k])));
        let since = time - start;
        let flight = since - left;
        out.extend(if flight < 0. {
            [0., -1.]
        } else {
            [
                launch + outward * flight,
                upward * flight - gravity * flight * flight / 2.,
            ]
        });
        out.extend(if since <= 0. {
            vec![0.; columns]
        } else if since < opened {
            opened_row(&path, since, &waves.radii)
        } else {
            waves.row(since - opened)
        });
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Aristoff et al. (2010), figures 3 and 4: 12.7 mm spheres at 2.17 m/s. The
/// depths 60 ms after the centre crosses are read from the plot by eye.
#[test]
fn measured_sphere_entry() {
    let (r, g) = (0.0127, 9.81);
    let fall = 2.17_f64.powi(2) / 2. / g;
    // The first sphere is lighter than `plunge` accepts. The model leaves out
    // the slam of first contact, so it sinks 18% too deep. Recorded, not tuned.
    for (ratio, measured, limit) in [(1.14, 0.084, 0.2), (2.30, 0.108, 0.12), (7.86, 0.142, 0.12)] {
        let entry = sink(r, ratio * DENSITY, fall, 2., g, 0.4);
        assert!((entry.speed - 2.17).abs() < 1e-9);
        let crossed = entry.path.iter().find(|p| p[1] <= 0.).unwrap()[0];
        let later = entry.path.iter().find(|p| p[0] >= crossed + 0.06).unwrap();
        println!(
            "density ratio {ratio}: {:.4} m, seen {measured} m, pinch {:.4} s at {:.4} m",
            -later[1],
            entry.pinch[0] - crossed,
            entry.pinch[1]
        );
        assert!((-later[1] / measured - 1.).abs() < limit, "{ratio}");
        // Billa et al. (2025), equation 16: pinch-off 4/3 sqrt(D/g) after entry.
        let expected = 4. / 3. * (2. * r / g).sqrt();
        assert!(((entry.pinch[0] - crossed) / expected - 1.).abs() < 0.2);
    }
}

#[test]
fn stone_in_a_lake() {
    let input = [0.12, 2650., 2.4, 1.2, 9.81, 9., 7., 541., 141.];
    let out = plunge(&input).unwrap();
    let (header, rows) = out.split_at(PLUNGE);
    println!("{header:?}");
    let row = |i: usize| &rows[145 * i..145 * (i + 1)];
    // Released at rest, in contact at the free-fall time, still on the bed.
    assert_eq!(row(0)[..2], [2.52, 0.]);
    assert!((header[0] - (2. * 9.81 * 2.4_f64).sqrt()).abs() < 1e-12);
    assert!((row(540)[0] - (0.12 - 1.2)).abs() < 1e-12);
    assert_eq!(row(540)[1], 0.);
    assert!(header[5] > header[1] && header[5] < 2.);
    // The surface never holds more than the stone gave up.
    let mass = 2650. * 4. / 3. * PI * 0.12_f64.powi(3);
    assert!(header[6] < mass * 9.81 * (2.4 + 1.2));
    let potential = PI * DENSITY * 9.81 * header[7].powi(4) / 4.;
    assert!((potential / header[6] - 1.).abs() < 0.01);
    // Flat before contact, rings afterwards, and only moved water.
    let contact = (header[1] * 60.) as usize;
    assert!(row(contact)[4..].iter().all(|z| *z == 0.));
    let hole = 2. / 3. * PI * header[7].powi(3);
    for i in [contact + 3, contact + 30, contact + 60] {
        let ring = |(j, z): (usize, &f64)| 2. * PI * z * 0.05 * j as f64 * 0.05;
        let volume: f64 = row(i)[4..].iter().enumerate().map(ring).sum();
        assert!(volume.abs() < 0.15 * hole, "{i} {}", volume / hole);
    }
    let far = |i: usize| row(i)[4 + 40..].iter().fold(0_f64, |a, z| a.max(z.abs()));
    assert!(far(contact + 20) < 0.002 && far(contact + 120) > 0.005);
    // Halving the sampling keeps the rows both share.
    let mut coarse = input;
    coarse[7] = 271.;
    let half = plunge(&coarse).unwrap();
    assert_eq!(half[PLUNGE + 145..PLUNGE + 290], *row(2));
    for (i, bad) in [0.6, 1100., 0., 0.2, 0., 21., 60., 1., 2.5]
        .into_iter()
        .enumerate()
    {
        let mut row = input;
        row[i] = bad;
        assert!(plunge(&row).is_none(), "{i}");
    }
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
