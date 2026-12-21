use physz_core::solar::{Coverage, Facet, Radiation, budget};

#[test]
fn interval_balance_visibility_and_coverage() {
    let request = Coverage {
        source: 1,
        revision: 2,
        latitude_deg: 0.0,
        longitude_deg: 0.0,
        start_unix_s: 100,
        end_unix_s: 110,
    };
    let mut sun = Radiation {
        coverage: request,
        toward_sun: [0.6, 0.0, 0.8],
        direct_normal_w_m2: 500.0,
        diffuse_horizontal_w_m2: 100.0,
    };
    let mut surface = Facet {
        normal: [0.0, 0.0, 1.0],
        area_m2: 2.0,
        albedo: 0.25,
        beam_visibility: 1.0,
        sky_visibility: 1.0,
        outgoing_w_m2: 50.0,
    };
    use physz_core::solar::Terrain;
    assert!(Terrain::new(2, 1.0, &[0.0]).is_none());
    assert!(Terrain::new(1, 1.0, &[f64::NAN]).is_none());
    let ridge = Terrain::new(3, 6.0, &[0.0, 4.0, 0.0]).unwrap();
    assert!(ridge.budget([3, 0], request, sun, surface).is_none());
    let shade = ridge.budget([0, 0], request, sun, surface).unwrap();
    assert_eq!(shade.direct_j, 0.0);
    assert_eq!(shade.diffuse_j, 2000.0);
    let mut shaded = surface;
    shaded.sky_visibility = ridge.sky_visibility([0, 0], surface.normal, 128).unwrap();
    let energy = ridge.budget([0, 0], request, sun, shaded).unwrap();
    assert!(energy.diffuse_j > 0.0 && energy.diffuse_j < shade.diffuse_j);
    assert_eq!(energy.incident_j, energy.diffuse_j);
    assert_eq!(
        energy.stored_delta_j,
        energy.incident_j - energy.reflected_j - energy.outgoing_j
    );
    let low = Terrain::new(3, 6.0, &[0.0, 3.99, 0.0]).unwrap();
    let flat = budget(request, sun, surface).unwrap();
    assert_eq!(low.budget([0, 0], request, sun, surface).unwrap(), flat);
    assert_eq!(ridge.budget([2, 0], request, sun, surface).unwrap(), flat);
    let mut rotated = sun;
    for (cell, dir) in [
        ([2, 0], [-0.6, 0.0, 0.8]),
        ([0, 0], [0.0, 0.6, 0.8]),
        ([0, 2], [0.0, -0.6, 0.8]),
    ] {
        rotated.toward_sun = dir;
        let grid = Terrain::new(if dir[0] == 0.0 { 1 } else { 3 }, 6.0, &[0.0, 5.0, 0.0]).unwrap();
        assert_eq!(grid.budget(cell, request, rotated, surface).unwrap(), shade);
    }
    rotated.toward_sun = [0.5, 0.5, 0.5_f64.sqrt()];
    let corners = Terrain::new(2, 1.0, &[0.0, 10.0, 10.0, 0.0]).unwrap();
    assert!(
        corners
            .budget([0, 0], request, rotated, surface)
            .unwrap()
            .direct_j
            > 0.0
    );
    let diagonal = Terrain::new(2, 1.0, &[0.0, 0.0, 0.0, 10.0]).unwrap();
    assert_eq!(
        diagonal.budget([0, 0], request, rotated, surface).unwrap(),
        shade
    );
    assert_eq!(flat.direct_j, 8000.0);
    assert_eq!(flat.diffuse_j, 2000.0);
    assert_eq!(flat.incident_j, 10000.0);
    assert_eq!(flat.reflected_j, 2500.0);
    assert_eq!(flat.outgoing_j, 1000.0);
    assert_eq!(flat.stored_delta_j, 6500.0);
    surface.beam_visibility = 0.0;
    assert_eq!(budget(request, sun, surface).unwrap().stored_delta_j, 500.0);
    surface.beam_visibility = 1.0;
    surface.normal = [-1.0, 0.0, 0.0];
    let back = budget(request, sun, surface).unwrap();
    assert_eq!(back.direct_j, 0.0);
    assert_eq!(back.diffuse_j, 1000.0);
    sun.toward_sun = [-0.6, 0.0, -0.8];
    sun.diffuse_horizontal_w_m2 = 0.0;
    assert_eq!(
        budget(request, sun, surface).unwrap().stored_delta_j,
        -1000.0
    );
    let mut missing = request;
    missing.end_unix_s += 1;
    assert!(budget(missing, sun, surface).is_none());
    missing = request;
    missing.longitude_deg += 1.0;
    assert!(budget(missing, sun, surface).is_none());
    sun.direct_normal_w_m2 = f64::NAN;
    assert!(budget(request, sun, surface).is_none());
}

#[test]
fn projected_sky_matches_square_opening_and_directional_wall() {
    use physz_core::solar::Terrain;
    use std::f64::consts::{FRAC_1_SQRT_2, PI};
    let up = [0.0, 0.0, 1.0];
    let well = Terrain::new(3, 2.0, &[1., 1., 1., 1., 0., 1., 1., 1., 1.]).unwrap();
    let exact = 4.0 / PI * FRAC_1_SQRT_2 * FRAC_1_SQRT_2.atan();
    let error = |n| (well.sky_visibility([1, 1], up, n).unwrap() - exact).abs();
    assert!(error(512) < error(64));
    assert!(error(512) < 0.00001);
    assert!(well.sky_visibility([1, 1], up, 0).is_none());
    assert!(well.sky_visibility([3, 1], up, 64).is_none());
    let wall = Terrain::new(2, 2.0, &[0., 10.]).unwrap();
    assert_eq!(wall.sky_visibility([0, 0], [-1., 0., 0.], 128), Some(1.0));
    assert!(wall.sky_visibility([0, 0], [1., 0., 0.], 128).unwrap() < 0.4);
    assert_eq!(wall.sky_visibility([1, 0], up, 64), Some(1.0));
}

#[test]
fn geometric_sun_matches_spa_example_and_local_day() {
    let mut site = Coverage {
        source: 1,
        revision: 1,
        latitude_deg: 39.742476,
        longitude_deg: -105.1786,
        start_unix_s: 1066419029,
        end_unix_s: 1066419031,
    };
    let [e, n, u] = site.sun_enu().unwrap();
    assert!((e.atan2(n).to_degrees().rem_euclid(360.0) - 194.34024).abs() < 0.03);
    // SPA reports apparent zenith including atmospheric refraction.
    assert!((u.acos().to_degrees() - 50.11162).abs() < 0.05);
    site.latitude_deg = 0.0;
    site.longitude_deg = 0.0;
    site.start_unix_s = 946727999;
    site.end_unix_s = 946728001;
    assert!(site.sun_enu().unwrap()[2] > 0.9);
    site.longitude_deg = 180.0;
    assert!(site.sun_enu().unwrap()[2] < -0.9);
    site.end_unix_s += 59;
    assert!(site.sun_enu().is_none());
}

#[test]
fn packed_tick_controls() {
    let cases = include_str!("../../../benchmarks/fixtures/solar-tick-v1.txt");
    assert_eq!(cases.lines().count(), 7);
    for line in cases.lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let input = [
            1., 1., 0., 0., 100., 110., v[2], 0., v[3], 500., v[4], 0., 0., 1., 2., 0.25, 50., 2.,
            1., 0., 0., 64.,
        ];
        let energy = physz_core::solar::tick(&input, &[0., v[5]], v[0] as u32, v[1] == 1.);
        if v.len() == 6 {
            assert!(energy.is_err());
        } else {
            assert_eq!(v.len(), 12);
            for (actual, expected) in energy.unwrap().iter().zip(&v[6..]) {
                assert!((actual - expected).abs() <= 1e-9);
            }
        }
    }
}
