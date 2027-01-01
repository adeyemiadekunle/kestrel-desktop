//! Tells the app which Kestrel it is built on, as `KESTREL_VERSION`.

fn main() {
    let lock = concat!(env!("CARGO_MANIFEST_DIR"), "/../Cargo.lock");
    println!("cargo:rerun-if-changed={lock}");
    let lock = std::fs::read_to_string(lock).expect("the app has a Cargo.lock");
    let mut lines = lock
        .lines()
        .skip_while(|line| *line != "name = \"kestrel-code\"");
    let version = lines.nth(1).and_then(|line| line.split('"').nth(1));
    let version = version.expect("kestrel-code is in Cargo.lock");
    println!("cargo:rustc-env=KESTREL_VERSION={version}");
}
