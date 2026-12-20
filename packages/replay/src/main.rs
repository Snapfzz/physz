//! Native conformance runner. One number per line on stdin.
use std::io::{self, BufRead};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let name = std::env::args().nth(1).ok_or("missing scenario")?;
    let mut inputs = Vec::new();
    for line in io::stdin().lock().lines().take(86401) {
        inputs.push(line?.parse::<f64>()?);
    }
    let trace = physz_replay::replay(&name, &inputs).ok_or("invalid scenario or input")?;
    println!("{trace:?}");
    Ok(())
}
