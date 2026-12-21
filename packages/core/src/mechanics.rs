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

/// Undirected gameplay constraints. Link IDs are stable insertion indices.
#[derive(Default)]
pub struct Supports {
    links: Vec<Link>,
    incident: std::collections::HashMap<u32, Vec<usize>>,
}

struct Link {
    ends: [u32; 2],
    threshold_ns: f64,
    broken: bool,
}

#[derive(Debug, PartialEq)]
pub enum LinkError {
    SameEndpoint,
    InvalidThreshold,
    UnknownLink,
    InvalidImpulse,
}

#[derive(Debug, PartialEq)]
pub struct LinkBroken {
    pub id: usize,
    pub ends: [u32; 2],
}

impl Supports {
    pub fn connect(&mut self, a: u32, b: u32, threshold_ns: f64) -> Result<usize, LinkError> {
        if a == b {
            return Err(LinkError::SameEndpoint);
        }
        if !threshold_ns.is_finite() || threshold_ns <= 0.0 {
            return Err(LinkError::InvalidThreshold);
        }
        let id = self.links.len();
        self.links.push(Link {
            ends: [a, b],
            threshold_ns,
            broken: false,
        });
        for endpoint in [a, b] {
            self.incident.entry(endpoint).or_default().push(id);
        }
        Ok(id)
    }

    /// Compare one impulse, without accumulating subthreshold hits.
    pub fn apply_impulse(
        &mut self,
        id: usize,
        impulse_ns: Vector,
    ) -> Result<Option<LinkBroken>, LinkError> {
        let link = self.links.get_mut(id).ok_or(LinkError::UnknownLink)?;
        let [x, y, z] = impulse_ns;
        if !impulse_ns.iter().all(|v| v.is_finite()) {
            return Err(LinkError::InvalidImpulse);
        }
        if link.broken || x.hypot(y).hypot(z) < link.threshold_ns {
            return Ok(None);
        }
        link.broken = true;
        Ok(Some(LinkBroken {
            id,
            ends: link.ends,
        }))
    }

    pub fn supported(&self, body: u32, anchors: &[u32]) -> bool {
        if anchors.is_empty() {
            return false;
        }
        let anchors: std::collections::HashSet<_> = anchors.iter().copied().collect();
        let mut seen = std::collections::HashSet::from([body]);
        let mut pending = vec![body];
        while let Some(node) = pending.pop() {
            if anchors.contains(&node) {
                return true;
            }
            if let Some(ids) = self.incident.get(&node) {
                for &id in ids {
                    let link = &self.links[id];
                    if !link.broken {
                        for next in link.ends {
                            if seen.insert(next) {
                                pending.push(next)
                            }
                        }
                    }
                }
            }
        }
        false
    }
}
