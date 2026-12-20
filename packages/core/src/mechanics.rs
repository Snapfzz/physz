//! Centre-of-mass loads in SI units. The solver owns integration and contacts.
pub type Vector = [f64; 3];

#[derive(Clone, Copy, Debug)]
pub enum Gravity {
    /// The solver already applies this acceleration.
    Solver(Vector),
    /// Solver gravity is disabled for this body.
    Framework(Vector),
}

#[derive(Clone, Copy, Debug)]
pub struct Loads {
    pub gravity: Gravity,
    pub density_kg_m3: f64,
    pub displaced_m3: f64,
    pub impulse_ns: Vector,
}

#[derive(Debug, PartialEq)]
pub enum LoadError {
    InvalidMass,
    InvalidFluid,
    InvalidVector,
    Overflow,
}

/// One dynamic body. Submit once before the solver step, never per render frame.
pub trait SolverBody {
    fn mass_kg(&self) -> f64;
    fn apply(&mut self, force_n: Vector, impulse_ns: Vector);
}

impl Loads {
    pub fn force_n(self, mass_kg: f64) -> Result<Vector, LoadError> {
        if !mass_kg.is_finite() || mass_kg <= 0.0 {
            return Err(LoadError::InvalidMass);
        }
        if [self.density_kg_m3, self.displaced_m3]
            .iter()
            .any(|x| !x.is_finite() || *x < 0.0)
        {
            return Err(LoadError::InvalidFluid);
        }
        let (g, weight_mass) = match self.gravity {
            Gravity::Solver(g) => (g, 0.0),
            Gravity::Framework(g) => (g, mass_kg),
        };
        if g.iter().chain(&self.impulse_ns).any(|x| !x.is_finite()) {
            return Err(LoadError::InvalidVector);
        }
        let scale = weight_mass - self.density_kg_m3 * self.displaced_m3;
        let force = g.map(|x| x * scale);
        if !force.iter().all(|x| x.is_finite()) {
            return Err(LoadError::Overflow);
        }
        Ok(force)
    }

    pub fn submit(self, body: &mut impl SolverBody) -> Result<(), LoadError> {
        let force = self.force_n(body.mass_kg())?;
        body.apply(force, self.impulse_ns);
        Ok(())
    }
}
