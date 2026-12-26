use std::env::var;

fn main() {
    println!("cargo:rerun-if-changed=windows-manifest.xml");
    let mut attributes = tauri_build::Attributes::new();
    let is_msvc = var("CARGO_CFG_TARGET_ENV").is_ok_and(|env| env == "msvc");
    if is_msvc {
        // Tauri puts this manifest into the app only. The programs of the tests link the same
        // Windows dialogs, and do not start without it.
        let windows = tauri_build::WindowsAttributes::new_without_app_manifest();
        attributes = attributes.windows_attributes(windows);
        let folder = var("CARGO_MANIFEST_DIR").expect("Cargo sets this");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{folder}\\windows-manifest.xml");
    }
    tauri_build::try_build(attributes).expect("the settings of the app are not right");
}
