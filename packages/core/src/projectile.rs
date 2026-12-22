//! A uniform sphere launched in a vertical plane above a horizontal surface.
//! Clearance is measured from the bottom of the sphere. Positive spin rolls forward.
use crate::tick_seconds;
use std::num::NonZeroU32;

#[derive(Clone, Copy)]
pub struct Surface {
    pub gravity: f64,
    pub restitution: f64,
    pub friction: f64,
    pub rolling: f64,
}
pub struct Projectile {
    surface: Surface,
    radius: f64,
    dt: f64,
    pub x: f64,
    pub clearance: f64,
    pub vx: f64,
    pub vy: f64,
    pub spin: f64,
    pub rotation: f64,
    pub first_contact: Option<f64>,
    pub impacts: u32,
    pub reference_range: f64,
    pub speed: f64,
}

fn positive(value: f64) -> bool {
    value.is_finite() && value > 0.
}

fn valid_contact(restitution: f64, friction: f64, rolling: f64) -> bool {
    (0.0..1.).contains(&restitution) && positive(friction) && positive(rolling)
}

pub fn valid_sand(restitution: f64, friction: f64, rolling: f64, stopping: f64) -> bool {
    valid_contact(restitution, friction, rolling) && positive(stopping)
}

/// Unit launch direction from an elevation angle, 0 to 90 degrees.
pub fn aim(degrees: f64) -> Option<[f64; 2]> {
    let angle = degrees * std::f64::consts::PI / 180.;
    (0.0..=90.)
        .contains(&degrees)
        .then(|| [angle.cos(), angle.sin()])
}

impl Projectile {
    pub fn launch(
        hz: NonZeroU32,
        surface: Surface,
        mass: f64,
        radius: f64,
        height: f64,
        direction: [f64; 2],
        impulse: f64,
    ) -> Option<Self> {
        if ![surface.gravity, mass, radius, height, impulse]
            .into_iter()
            .all(positive)
            || !valid_contact(surface.restitution, surface.friction, surface.rolling)
            || !direction.iter().all(|v| (0.0..=1.).contains(v))
            || (direction[0] * direction[0] + direction[1] * direction[1] - 1.).abs() > 1e-10
        {
            return None;
        }
        let speed = impulse / mass;
        let (vy, vx) = (speed * direction[1], speed * direction[0]);
        let reference_range =
            vx * (vy + (vy * vy + 2. * surface.gravity * height).sqrt()) / surface.gravity;
        if !reference_range.is_finite() || !(speed / radius).is_finite() {
            return None;
        }
        Some(Self {
            surface,
            radius,
            dt: tick_seconds(hz),
            x: 0.,
            clearance: height,
            vx,
            vy,
            spin: 0.,
            rotation: 0.,
            first_contact: None,
            impacts: 0,
            reference_range,
            speed,
        })
    }
    /// Illustrative shot-put profile, evaluated from the launch state only.
    pub fn sand_depth(&self, stopping: f64) -> Option<f64> {
        if !positive(stopping) || self.first_contact.is_some() {
            return None;
        }
        let speed2 = self.vy * self.vy + 2. * self.surface.gravity * self.clearance;
        Some((speed2 / (2. * stopping)).min(0.049))
    }

    pub fn sand_offset(&self, depth: f64, x: f64, z: f64) -> Option<f64> {
        if !(0.0..=0.049).contains(&depth) || !x.is_finite() || !z.is_finite() {
            return None;
        }
        let Some(first) = self.first_contact else {
            return Some(0.);
        };
        let q = ((x - first).powi(2) + z * z) / 0.018;
        if !q.is_finite() {
            return Some(0.);
        }
        Some(depth * (0.16 * q - 1.) * (-0.65 * q).exp())
    }

    /// Sphere center above the undisturbed plane, resting in its own imprint.
    pub fn center(&self, depth: f64) -> Option<f64> {
        Some(self.clearance + self.radius + self.sand_offset(depth, self.x, 0.)?)
    }

    pub fn resting(&self) -> bool {
        self.clearance == 0. && self.vy == 0. && self.vx == 0. && self.spin == 0.
    }
    fn ground(&mut self, mut dt: f64) {
        // I = 2 m r² / 5. Sliding friction removes slip at 7/2 times the linear deceleration.
        let slip = self.vx - self.spin * self.radius;
        let a = self.surface.gravity * self.surface.friction;
        let until_roll = slip.abs() / (3.5 * a);
        let t = until_roll.min(dt);
        let dv = -slip.signum() * a * t;
        self.x += (self.vx + dv * 0.5) * t;
        self.rotation += (self.spin - 1.25 * dv / self.radius) * t;
        self.vx += dv;
        self.spin -= 2.5 * dv / self.radius;
        if dt < until_roll {
            return;
        }
        dt -= t;
        let brake = self.surface.rolling * self.surface.gravity;
        let stop = self.vx.abs() / brake;
        let t = dt.min(stop);
        let dx = (self.vx - 0.5 * self.vx.signum() * brake * t) * t;
        self.x += dx;
        self.rotation += dx / self.radius;
        self.vx = if dt >= stop {
            0.
        } else {
            self.vx - self.vx.signum() * brake * t
        };
        self.spin = self.vx / self.radius;
    }
    pub fn step(&mut self) {
        let g = self.surface.gravity;
        let mut left = self.dt;
        while left > 0. && !self.resting() {
            if self.clearance == 0. && self.vy == 0. {
                self.ground(left);
                break;
            }
            // Solve the crossing inside this tick, then consume its remaining time.
            let down = (self.vy * self.vy + 2. * g * self.clearance).sqrt();
            let hit = if self.vy < 0. {
                2. * self.clearance / (down - self.vy)
            } else {
                (self.vy + down) / g
            };
            let t = left.min(hit);
            self.x += self.vx * t;
            self.rotation += self.spin * t;
            if hit > left {
                self.clearance = (self.clearance + (self.vy - 0.5 * g * t) * t).max(0.);
                self.vy -= g * t;
                break;
            }
            self.clearance = 0.;
            self.first_contact.get_or_insert(self.x);
            self.impacts += 1;
            let rebound = down * self.surface.restitution;
            // Below a tick of flight the normal contact becomes sustained.
            self.vy = if 2. * rebound <= g * self.dt {
                0.
            } else {
                rebound
            };
            let max_dv = self.surface.friction * (down + self.vy);
            let dv = (-(self.vx - self.spin * self.radius) / 3.5).clamp(-max_dv, max_dv);
            self.vx += dv;
            self.spin -= 2.5 * dv / self.radius;
            left -= t;
        }
    }
}
