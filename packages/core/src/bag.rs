//! Illustrative suspended bag with independent swing, torsion and compression.
pub struct Bag {
    mass: f64,
    spring: f64,
    damping: f64,
    angle: f64,
    omega: f64,
    twist: f64,
    spin: f64,
    dent: f64,
    rate: f64,
    peak: f64,
    height: f64,
    offset: f64,
}

pub fn valid_padding(spring: f64, damping: f64) -> bool {
    spring > 0. && spring <= 10000. && damping > 0. && damping <= 200.
}

impl Bag {
    pub fn new(mass: f64, spring: f64, damping: f64) -> Result<Self, &'static str> {
        if !valid_padding(spring, damping) {
            return Err("Invalid compression coefficients");
        }
        if !(15.0..=100.).contains(&mass) {
            return Err("Invalid bag mass");
        }
        Ok(Self {
            mass,
            spring,
            damping,
            height: 1.2,
            angle: 0.,
            omega: 0.,
            twist: 0.,
            spin: 0.,
            dent: 0.,
            rate: 0.,
            peak: 0.,
            offset: 0.,
        })
    }

    pub fn strike(&mut self, impulse: f64, height: f64, offset: f64) -> Result<(), &'static str> {
        if !(impulse > 0.
            && impulse <= 60.
            && (0.92..=1.48).contains(&height)
            && offset.abs() <= 0.09)
        {
            return Err("Invalid strike");
        }
        self.height = height;
        self.offset = offset;
        self.peak = self.dent.max(0.);
        self.omega += impulse * height / (self.mass * 1.5681);
        self.spin += offset * impulse / (self.mass * 0.0162);
        self.rate += impulse / 10.;
        Ok(())
    }

    pub fn displacement(&self, x: f64, y: f64, z: f64) -> Option<f64> {
        if ![x, y, z].iter().all(|v| v.is_finite()) {
            return None;
        }
        if x >= 0. {
            return Some(0.);
        }
        let r2 = (y + self.height).powi(2) + (z - self.offset).powi(2);
        let dx = self.dent * (-r2 / 0.012).exp() * (-x / 0.18);
        dx.is_finite().then_some(dx)
    }

    /// 240 Hz. Returns swing, twist, dent, peak, center x/y and last strike height/offset.
    pub fn advance(&mut self, ticks: u32) -> Option<[f64; 8]> {
        if ticks > 240 {
            return None;
        }
        for _ in 0..ticks {
            self.omega -= ((9.81 * 1.2 / 1.5681) * self.angle.sin() + 0.58 * self.omega) / 240.;
            self.angle += self.omega / 240.;
            self.spin -= (12. * self.twist + 3. * self.spin) / 240.;
            self.twist += self.spin / 240.;
            self.rate -= (self.spring * self.dent + self.damping * self.rate) / 240.;
            self.dent += self.rate / 240.;
            if self.dent > 0.078 {
                self.dent = 0.078;
                self.rate = 0.;
            }
            self.peak = self.peak.max(self.dent);
        }
        Some([
            self.angle,
            self.twist,
            self.dent,
            self.peak,
            1.2 * self.angle.sin(),
            -1.2 * self.angle.cos(),
            self.height,
            self.offset,
        ])
    }
}
