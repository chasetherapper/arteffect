fn main() {
    // Every app command must be listed here, or Tauri refuses it in every window. The viewer
    // (a local http page, so a "remote" origin to Tauri) gets only the update_* ones, through
    // capabilities/viewer.json; the bundled terminal page gets the term_* ones and viewer_url,
    // through capabilities/terminal.json.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "term_open",
        "term_panes",
        "term_close",
        "term_kill",
        "term_hosts",
        "term_host_connect",
        "term_host_forget",
        "term_install_answer",
        "term_host_key_answer",
        "term_host_update",
        "term_arteffect_plan",
        "term_arteffect_install",
        "term_spawn",
        "term_links",
        "term_open_link",
        "term_set_shell",
        "term_primary_set",
        "term_primary_get",
        "term_close_window",
        "viewer_url",
        "term_diagnose",
        "term_input",
        "term_input_bytes",
        "term_resize",
        "term_drop_paths",
        "term_drop_save",
        "term_send_files",
        "term_clipboard_set",
        "term_bench_config",
        "term_bench_report",
        "update_status",
        "update_check",
        "update_restart",
    ])))
    .expect("failed to run tauri-build");
}
