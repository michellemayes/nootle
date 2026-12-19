//! Runs a local AI CLI (`claude`, `codex`) on one prompt.

use std::process::{Output, Stdio};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

const CHAT_TIMEOUT: Duration = Duration::from_secs(300);

/// Feeds `prompt` to `command` on stdin and waits for it to finish.
///
/// The prompt holds a transcript: stdin keeps it out of the process list and
/// clear of the argument size limit. It is written while the output is read,
/// both under the timeout, since a long transcript fills the pipe and a CLI
/// that stops reading would otherwise leave the write waiting forever. The
/// CLI runs in the temp directory so it picks up no project instructions, and
/// is killed if the caller stops waiting (a timeout, or Stop in the app).
pub async fn run(mut command: Command, prompt: String, name: &str) -> anyhow::Result<Output> {
    command
        .current_dir(std::env::temp_dir())
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| anyhow::anyhow!("Failed to start the {name} CLI: {e}"))?;

    let mut stdin = child.stdin.take().expect("stdin is piped");
    let write = async move {
        stdin.write_all(prompt.as_bytes()).await?;
        stdin.shutdown().await
    };
    let (written, output) = tokio::time::timeout(CHAT_TIMEOUT, async {
        tokio::join!(write, child.wait_with_output())
    })
    .await
    .map_err(|_| anyhow::anyhow!("{name} CLI timed out after {CHAT_TIMEOUT:?}"))?;
    let output = output?;
    if output.status.success() {
        written?;
    }
    Ok(output)
}
