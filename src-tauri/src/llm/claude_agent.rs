use super::types::{ChatMessage, LlmProvider, ModelInfo};
use tokio::process::Command;

/// Calls the locally installed `claude` CLI (Claude Agent SDK) so the user's
/// existing Claude subscription handles auth — no API key needed.
pub struct ClaudeAgentProvider {
    binary_path: String,
}

/// What stands between a transcript that says "run this" and the user's Mac:
/// the model gets no built-in tools and none of the user's MCP servers
/// (Nootle's own server, launched from here, could also start this again).
/// The deny list covers a CLI that predates `--tools`.
const NO_TOOLS: [&str; 5] = [
    "--tools",
    "",
    "--disallowed-tools",
    "Bash Read Write Edit Glob Grep WebFetch WebSearch Task TodoWrite NotebookEdit",
    "--strict-mcp-config",
];

impl ClaudeAgentProvider {
    pub fn detect() -> Option<Self> {
        let output = std::process::Command::new("sh")
            .arg("-c")
            .arg("command -v claude")
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let path = String::from_utf8(output.stdout).ok()?.trim().to_string();
        if path.is_empty() {
            None
        } else {
            Some(Self { binary_path: path })
        }
    }

    pub fn binary_path(&self) -> &str {
        &self.binary_path
    }
}

#[async_trait::async_trait]
impl LlmProvider for ClaudeAgentProvider {
    fn provider_name(&self) -> &str {
        "claude-agent"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        ModelInfo::list(
            "claude-agent",
            &[
                ("sonnet", "Claude Sonnet (subscription)"),
                ("opus", "Claude Opus (subscription)"),
                ("haiku", "Claude Haiku (subscription)"),
            ],
        )
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let system = messages
            .iter()
            .find(|m| m.role == "system")
            .map(|m| m.content.clone());

        let prompt = messages
            .iter()
            .filter(|m| m.role != "system")
            .map(|m| {
                let label = match m.role.as_str() {
                    "assistant" => "Assistant",
                    "user" => "User",
                    other => other,
                };
                format!("{label}: {}", m.content)
            })
            .collect::<Vec<_>>()
            .join("\n\n");

        let mut cmd = Command::new(&self.binary_path);
        cmd.arg("-p")
            .arg("--model")
            .arg(model)
            .arg("--output-format")
            .arg("text")
            .args(NO_TOOLS);

        if let Some(sys) = system {
            cmd.arg("--system-prompt").arg(sys);
        }

        let output = super::cli_process::run(cmd, prompt, "Claude").await?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            anyhow::bail!(
                "Claude CLI exited with status {}: {}",
                output.status,
                stderr.trim()
            );
        }

        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    #[tokio::test]
    async fn long_prompt_does_not_deadlock_a_cli_that_writes_before_reading() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("claude");
        // Fills the stdout pipe before reading the prompt, as a chatty CLI
        // might; writing the whole prompt first would block both sides.
        std::fs::write(
            &bin,
            "#!/bin/sh\nhead -c 200000 /dev/zero | tr '\\0' x\nwc -c\n",
        )
        .unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let provider = ClaudeAgentProvider {
            binary_path: bin.to_string_lossy().into_owned(),
        };

        let prompt = "y".repeat(500_000);
        let reply = tokio::time::timeout(
            Duration::from_secs(20),
            provider.chat(
                vec![ChatMessage {
                    role: "user".into(),
                    content: prompt,
                }],
                "sonnet",
            ),
        )
        .await
        .expect("chat deadlocked")
        .unwrap();

        assert!(reply.starts_with('x'));
        // `wc -c` saw the whole prompt: "User: " plus the 500,000 characters.
        assert!(reply.ends_with("500006"));
    }

    #[tokio::test]
    async fn the_model_gets_no_tools() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("claude");
        std::fs::write(&bin, "#!/bin/sh\ncat >/dev/null\nprintf '[%s]' \"$@\"\n").unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let provider = ClaudeAgentProvider {
            binary_path: bin.to_string_lossy().into_owned(),
        };

        let args = provider
            .chat(
                vec![ChatMessage {
                    role: "user".into(),
                    content: "the transcript".into(),
                }],
                "sonnet",
            )
            .await
            .unwrap();

        assert!(args.contains("[--tools][]"), "{args}");
        assert!(args.contains("[--strict-mcp-config]"), "{args}");
        assert!(!args.contains("the transcript"), "{args}");
    }
}
