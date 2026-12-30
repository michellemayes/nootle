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
/// command the model runs can change nothing and reach no network. With
/// [`no_tool_overrides`] it can't run one at all.
const SANDBOXED: [&str; 3] = ["--sandbox", "read-only", "--skip-git-repo-check"];
/// Keeps the transcript out of Codex's saved sessions.
const EPHEMERAL: &str = "--ephemeral";
/// A summary needs no tools: no shell, which can still read every file the
/// user can, no web search, browser or computer use, and no apps, plugins or
/// MCP servers, which run outside the sandbox with the user's credentials.
/// Codex rejects an override for a feature it doesn't have, so each one is
/// turned off only when `codex features list` names it.
const TOOL_FEATURES: [&str; 17] = [
    "shell_tool",
    "unified_exec",
    "view_image",
    "multi_agent",
    "apps",
    "plugins",
    "remote_plugin",
    "browser_use",
    "browser_use_external",
    "in_app_browser",
    "computer_use",
    "image_generation",
    "hooks",
    "goals",
    "sleep_tool",
    "tool_suggest",
    "skill_mcp_dependency_install",
];

/// The `-c` overrides that take every tool away. Fails rather than run when
/// Codex can't say which tools and MCP servers it has, or when it has one
/// that can't be named in an override.
async fn no_tool_overrides(bin: &str) -> anyhow::Result<Vec<String>> {
    let features = list(bin, &["features", "list"]).await?;
    let features: Vec<&str> = features
        .lines()
        .filter_map(|l| l.split_whitespace().next())
        .collect();
    if !features.contains(&"shell_tool") {
        anyhow::bail!(
            "this Codex CLI can't turn off its shell tool; update Codex or use another provider"
        );
    }
    let mut overrides: Vec<String> = TOOL_FEATURES
        .iter()
        .filter(|f| features.contains(f))
        .map(|f| format!("features.{f}=false"))
        .collect();
    overrides.push("web_search=\"disabled\"".into());

    let servers: Vec<serde_json::Value> =
        serde_json::from_str(&list(bin, &["mcp", "list", "--json"]).await?)
            .map_err(|e| anyhow::anyhow!("codex mcp list gave unexpected output: {e}"))?;
    for server in &servers {
        let name = server
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or_default();
        if name.is_empty()
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            anyhow::bail!("codex has an MCP server named {name:?} that Nootle can't turn off; rename it or use another provider");
        }
        overrides.push(format!("mcp_servers.{name}.enabled=false"));
    }
    Ok(overrides)
}

async fn list(bin: &str, args: &[&str]) -> anyhow::Result<String> {
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(20),
        Command::new(bin)
            .args(args)
            .current_dir(std::env::temp_dir())
            .stdin(std::process::Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| anyhow::anyhow!("codex {} timed out", args.join(" ")))??;
    if !output.status.success() {
        anyhow::bail!(
            "codex {} failed, so Nootle can't turn its tools off: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

async fn chat_with(bin: &str, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
    let prompt = messages
        .iter()
        .map(|m| format!("{}: {}", m.role, m.content))
        .collect::<Vec<_>>()
        .join("\n\n");

    let overrides = no_tool_overrides(bin).await?;

    let run = |ephemeral: bool| {
        let mut command = Command::new(bin);
        command.arg("exec").args(SANDBOXED);
        for o in &overrides {
            command.arg("-c").arg(o);
        }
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

    const FEATURES: &str = r#"[ "$1" = features ] && { printf 'shell_tool  stable  true\napps  stable  true\npets  stable  true\n'; exit 0; }"#;
    const NO_SERVERS: &str = r#"[ "$1" = mcp ] && { echo '[]'; exit 0; }"#;
    const LOCKED: &str =
        "-c features.shell_tool=false -c features.apps=false -c web_search=\"disabled\"";

    fn fake_codex(script: &str) -> (tempfile::TempDir, String) {
        fake_codex_with(NO_SERVERS, script)
    }

    fn fake_codex_with(mcp: &str, script: &str) -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("codex");
        std::fs::write(&bin, format!("#!/bin/sh\n{FEATURES}\n{mcp}\n{script}\n")).unwrap();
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
            format!("exec --sandbox read-only --skip-git-repo-check {LOCKED} --ephemeral -\nuser: the transcript")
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
            format!("exec --sandbox read-only --skip-git-repo-check {LOCKED} --model gpt-6-luna -")
        );
    }

    #[tokio::test]
    async fn turns_off_each_configured_mcp_server() {
        let (_dir, bin) = fake_codex_with(
            r#"[ "$1" = mcp ] && { echo '[{"name":"github","enabled":true},{"name":"my_files"}]'; exit 0; }"#,
            r#"cat >/dev/null; echo "$@""#,
        );
        let reply = chat_with(&bin, ask("hi"), "default").await.unwrap();
        assert!(reply.ends_with(
            "-c mcp_servers.github.enabled=false -c mcp_servers.my_files.enabled=false --ephemeral -"
        ));
    }

    #[tokio::test]
    async fn refuses_to_run_with_a_server_it_cannot_turn_off() {
        for listing in [
            r#"[ "$1" = mcp ] && { echo '[{"name":"a.b"}]'; exit 0; }"#,
            r#"[ "$1" = mcp ] && { echo 'no' >&2; exit 1; }"#,
        ] {
            let (_dir, bin) = fake_codex_with(listing, r#"cat >/dev/null; echo ran"#);
            assert!(chat_with(&bin, ask("hi"), "default").await.is_err());
        }
        let (_dir, bin) = fake_codex(r#"[ "$1" = exec ] && { cat >/dev/null; echo ran; }"#);
        std::fs::write(
            &bin,
            "#!/bin/sh\n[ \"$1\" = features ] && { echo 'apps stable true'; exit 0; }\necho '[]'\n",
        )
        .unwrap();
        let err = chat_with(&bin, ask("hi"), "default").await.unwrap_err();
        assert!(err.to_string().contains("shell tool"));
    }
}
