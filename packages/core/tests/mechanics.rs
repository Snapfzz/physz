use physz_core::mechanics::{Gravity, LoadError, Loads, SolverBody, Vector};

const G: Vector = [0., -9.81, 0.];
const DRY: Loads = Loads {
    gravity: Gravity::Framework(G),
    density_kg_m3: 1000.,
    displaced_m3: 0.,
    impulse_ns: [0.; 3],
};

struct Body {
    mass: f64,
    submissions: Vec<(Vector, Vector)>,
}

impl SolverBody for Body {
    fn mass_kg(&self) -> f64 {
        self.mass
    }
    fn apply(&mut self, force: Vector, impulse: Vector) {
        self.submissions.push((force, impulse));
    }
}

#[test]
fn displaced_mass_and_authority_determine_load() {
    let wet = Loads {
        displaced_m3: 0.002,
        ..DRY
    };
    assert_eq!(wet.force_n(2.), Ok([0.; 3]));
    assert_eq!(DRY.force_n(2.), Ok([0., -19.62, 0.]));
    let host = Loads {
        gravity: Gravity::Solver(G),
        ..wet
    };
    assert_eq!(host.force_n(2.), Ok([0., 19.62, 0.]));
    assert_eq!(
        Loads {
            displaced_m3: 0.,
            ..host
        }
        .force_n(2.),
        Ok([0.; 3])
    );
    let tilted = Loads {
        gravity: Gravity::Framework([2., 0., -3.]),
        ..wet
    };
    assert_eq!(tilted.force_n(1.), Ok([-2., 0., 3.]));
}

#[test]
fn invalid_loads_never_reach_the_solver() {
    let mut body = Body {
        mass: 2.,
        submissions: vec![],
    };
    for mass in [0., -1., f64::INFINITY, f64::NAN] {
        assert_eq!(DRY.force_n(mass), Err(LoadError::InvalidMass));
    }
    for bad in [
        Loads {
            density_kg_m3: -1.,
            ..DRY
        },
        Loads {
            displaced_m3: f64::NAN,
            ..DRY
        },
        Loads {
            impulse_ns: [f64::INFINITY; 3],
            ..DRY
        },
        Loads {
            gravity: Gravity::Solver([f64::NAN; 3]),
            ..DRY
        },
        Loads {
            displaced_m3: f64::MAX,
            ..DRY
        },
    ] {
        assert!(bad.submit(&mut body).is_err());
    }
    assert!(body.submissions.is_empty());
    Loads {
        impulse_ns: [4., 0., 0.],
        ..DRY
    }
    .submit(&mut body)
    .unwrap();
    assert_eq!(body.submissions, vec![([0., -19.62, 0.], [4., 0., 0.])]);
}
