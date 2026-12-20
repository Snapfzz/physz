use physz_thermal::preset::{Body, ErrorKind::*, Link, PresetError, ThermalPreset};

const A: Body = Body {
    id: "a",
    temperature_k: 0.0,
    heat_capacity_j_per_k: 1.0,
};
const B: Body = Body { id: "b", ..A };
const AB: Link = Link {
    id: "ab",
    from: "a",
    to: "b",
    conductance_w_per_k: 0.0,
};

fn preset() -> ThermalPreset<'static> {
    ThermalPreset {
        schema_version: 1,
        hz: 60,
        up_axis: "Y",
        bodies: &[A, B],
        links: &[AB],
    }
}

#[test]
fn accepts_disconnected_pair_on_either_axis() {
    for up_axis in ["Y", "Z"] {
        let p = ThermalPreset {
            up_axis,
            ..preset()
        };
        let hz = p.validate().unwrap();
        assert_eq!(hz.get(), 60);
        assert_eq!(
            physz_thermal::step_pair([0.0, 1.0], [1.0; 2], 0.0, hz),
            Some([0.0, 1.0])
        );
    }
}

#[test]
fn rejects_invalid_fields() {
    let check = |p: ThermalPreset<'_>, kind, path: &str| {
        assert_eq!(
            p.validate(),
            Err(PresetError {
                kind,
                path: path.into()
            })
        );
    };
    check(
        ThermalPreset {
            schema_version: 2,
            ..preset()
        },
        UnsupportedVersion,
        "schemaVersion",
    );
    check(ThermalPreset { hz: 0, ..preset() }, InvalidValue, "hz");
    check(
        ThermalPreset {
            up_axis: "X",
            ..preset()
        },
        InvalidValue,
        "upAxis",
    );
    for (b, field) in [
        (Body { id: " ", ..B }, "id"),
        (
            Body {
                temperature_k: f64::NAN,
                ..B
            },
            "temperatureK",
        ),
        (
            Body {
                heat_capacity_j_per_k: 0.0,
                ..B
            },
            "heatCapacityJPerK",
        ),
    ] {
        check(
            ThermalPreset {
                bodies: &[A, b],
                ..preset()
            },
            InvalidValue,
            &format!("bodies[1].{field}"),
        );
    }
    for (link, kind, path) in [
        (
            Link {
                conductance_w_per_k: -1.0,
                ..AB
            },
            InvalidValue,
            "links[0].conductanceWPerK",
        ),
        (Link { id: "a", ..AB }, DuplicateId, "links[0].id"),
        (Link { to: "c", ..AB }, UnknownBody, "links[0].to"),
        (Link { to: "a", ..AB }, SharedEndpoint, "links[0].to"),
        (
            Link {
                conductance_w_per_k: f64::INFINITY,
                ..AB
            },
            InvalidValue,
            "links[0].conductanceWPerK",
        ),
    ] {
        check(
            ThermalPreset {
                links: &[link],
                ..preset()
            },
            kind,
            path,
        );
    }
    check(
        ThermalPreset {
            links: &[AB, AB],
            ..preset()
        },
        DuplicateId,
        "links[1].id",
    );
    check(
        ThermalPreset {
            links: &[AB, Link { id: "ba", ..AB }],
            ..preset()
        },
        SharedEndpoint,
        "links[1].from",
    );
}
