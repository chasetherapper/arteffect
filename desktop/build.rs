fn main() {
    // The viewer (a local http page, so a "remote" origin to Tauri) may call only these app
    // commands, and only through the permissions granted in capabilities/viewer.json.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "update_status",
        "update_check",
        "update_restart",
    ])))
    .expect("failed to run tauri-build");
}
