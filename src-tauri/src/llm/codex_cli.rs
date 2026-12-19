use super::types::{ChatMessage, LlmProvider, ModelInfo};
use tokio::process::Command;

const CODEX_BIN: &str = "codex";
/// Sentinel meaning "let codex pick", i.e. pass no --model flag.
const DEFAULT_MODEL: &str = "default";

pub struct CodexCliProvider;

impl CodexCliProvider {
    pub fn is_available() -> bool {
        std::process::Command::new(CODEX_BIN)
            .arg("--version")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
}

#[async_trait::async_trait]
impl LlmProvider for CodexCliProvider {
    fn provider_name(&self) -> &str {
        "codex-cli"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        ModelInfo::list(
            "codex-cli",
            &[
                // Listed first so auto-extraction picks it. ChatGPT-account Codex
                // rejects explicit model ids, so let codex use its own default.
                (DEFAULT_MODEL, "Codex default (subscription)"),
                ("gpt-6.2-sol", "GPT-6.2 Sol (API key only)"),
                ("gpt-6-luna", "GPT-6 Luna (API key only)"),
            ],
        )
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        chat_with(CODEX_BIN, messages, model).await
    }
}

/// What stands between a transcript that says "run this" and the user's Mac:
/// the read-only sandbox, whatever the user's own Codex config allows, so a
/// command the model runs can change nothing and reach no network.
const SANDBOXED: [&str; 3] = ["--sandbox", "read-only", "--skip-git-repo-check"];
/// Keeps the transcript out of Codex's saved sessions.
const EPHEMERAL: &str = "--ephemeral";

async fn chat_with(bin: &str, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
    let prompt = messages
        .iter()
        .map(|m| format!("{}: {}", m.role, m.content))
        .collect::<Vec<_>>()
        .join("\n\n");

    let run = |ephemeral: bool| {
        let mut command = Command::new(bin);
        command.arg("exec").args(SANDBOXED);
        if ephemeral {
            command.arg(EPHEMERAL);
        }
        if !model.is_empty() && model != DEFAULT_MODEL {
            command.arg("--model").arg(model);
        }
        // "-" reads the prompt from stdin.
        command.arg("-");
        super::cli_process::run(command, prompt.clone(), "codex")
    };

    let mut output = run(true).await?;
    // A Codex from before `--ephemeral` rejects the flag; the sandbox still applies without it.
    if !output.status.success() && String::from_utf8_lossy(&output.stderr).contains(EPHEMERAL) {
        output = run(false).await?;
    }

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        anyhow::bail!("codex CLI failed: {}", stderr.trim());
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn fake_codex(script: &str) -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("codex");
        std::fs::write(&bin, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = bin.to_string_lossy().into_owned();
        (dir, path)
    }

    fn ask(content: &str) -> Vec<ChatMessage> {
        vec![ChatMessage {
            role: "user".into(),
            content: content.into(),
        }]
    }

    #[tokio::test]
    async fn runs_sandboxed_with_the_prompt_on_stdin_only() {
        let (_dir, bin) = fake_codex(r#"echo "$@"; cat"#);
        let reply = chat_with(&bin, ask("the transcript"), "default")
            .await
            .unwrap();
        assert_eq!(
            reply,
            "exec --sandbox read-only --skip-git-repo-check --ephemeral -\nuser: the transcript"
        );
    }

    #[tokio::test]
    async fn an_older_codex_without_ephemeral_still_answers_sandboxed() {
        let (_dir, bin) = fake_codex(
            r#"case "$*" in *--ephemeral*) echo "error: unexpected argument '--ephemeral' found" >&2; exit 2;; esac
cat >/dev/null; echo "$@""#,
        );
        let reply = chat_with(&bin, ask("hi"), "gpt-6-luna").await.unwrap();
        assert_eq!(
            reply,
            "exec --sandbox read-only --skip-git-repo-check --model gpt-6-luna -"
        );
    }
}
