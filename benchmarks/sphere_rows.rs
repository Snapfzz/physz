use physz_core::spatial::SphereState;
use std::io::{self, Read, Write};

pub fn write_row(w: &mut impl Write, b: SphereState) -> io::Result<()> {
    for v in b
        .sphere
        .into_iter()
        .chain([b.mass_kg])
        .chain(b.velocity_mps)
    {
        w.write_all(&v.to_le_bytes())?;
    }
    Ok(())
}
pub fn read_row(r: &mut impl Read) -> io::Result<SphereState> {
    let mut values = [0.; 8];
    for v in &mut values {
        let mut bytes = [0; 8];
        r.read_exact(&mut bytes)?;
        *v = f64::from_le_bytes(bytes);
    }
    let [x, y, z, r, m, vx, vy, vz] = values;
    Ok(SphereState {
        sphere: [x, y, z, r],
        mass_kg: m,
        velocity_mps: [vx, vy, vz],
    })
}
