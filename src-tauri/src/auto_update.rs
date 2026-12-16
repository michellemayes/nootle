//! Installs new versions in the background. The app runs for days with its
//! window hidden, where the webview's timers barely fire, so the schedule
//! lives here rather than in the frontend.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

use crate::commands::DbState;

pub const SETTING_KEY: &str = "auto_install_updates";
pub const READY_EVENT: &str = "update-ready";

const FIRST_CHECK: Duration = Duration::from_secs(60);
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
const RECORDING_POLL: Duration = Duration::from_secs(30);

/// The version installed on disk and waiting for a restart.
static INSTALLED: Mutex<Option<String>> = Mutex::new(None);

fn enabled(app: &AppHandle) -> bool {
    app.state::<DbState>().get_bool_setting(SETTING_KEY, true)
}

async fn when_not_recording(app: &AppHandle) {
    while crate::remote::is_recording(app).await {
        tokio::time::sleep(RECORDING_POLL).await;
    }
}

async fn install_latest(app: &AppHandle) -> anyhow::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    if INSTALLED.lock().unwrap().as_deref() == Some(update.version.as_str()) {
        return Ok(());
    }
    when_not_recording(app).await;
    let bytes = update.download(|_, _| {}, || {}).await?;
    when_not_recording(app).await;
    let version = update.version.clone();
    tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await??;
    tracing::info!("Installed Nootle {version}; it opens on the next launch");
    *INSTALLED.lock().unwrap() = Some(version.clone());
    let _ = app.emit(READY_EVENT, version);
    Ok(())
}

pub fn start(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            if enabled(&app) {
                if let Err(err) = install_latest(&app).await {
                    tracing::warn!("Background update failed: {err}");
                }
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

/// The version installed in the background, if Nootle hasn't restarted into it yet.
#[tauri::command]
pub fn installed_update() -> Option<String> {
    INSTALLED.lock().unwrap().clone()
}
