pub mod anthropic;
mod anthropic_compat;
pub mod bedrock;
pub mod claude_agent;
mod cli_process;
pub mod codex;
pub mod codex_cli;
pub mod custom;
pub mod google;
pub mod groq;
pub mod ollama;
pub mod openai;
mod openai_compat;
pub mod openrouter;
pub mod types;

pub use anthropic::AnthropicProvider;
pub use bedrock::BedrockProvider;
pub use claude_agent::ClaudeAgentProvider;
pub use codex::CodexProvider;
pub use codex_cli::CodexCliProvider;
pub use custom::CustomProvider;
pub use google::GoogleProvider;
pub use groq::GroqProvider;
pub use ollama::OllamaProvider;
pub use openai::OpenAiProvider;
pub use openrouter::OpenRouterProvider;
pub use types::{ChatMessage, LlmProvider, ModelInfo};

/// Providers that authenticate with an API key stored in the database.
const KEYED_PROVIDERS: [&str; 7] = [
    "openai",
    "anthropic",
    "google",
    "groq",
    "openrouter",
    "bedrock",
    "codex",
];

/// Builds the provider named `name` from its API key, or `None` if `name`
/// isn't a key-authenticated provider.
pub fn provider_for_key(name: &str, key: String) -> Option<Box<dyn LlmProvider>> {
    Some(match name {
        "openai" => Box::new(OpenAiProvider::new(key)),
        "anthropic" => Box::new(AnthropicProvider::new(key)),
        "google" => Box::new(GoogleProvider::new(key)),
        "groq" => Box::new(GroqProvider::new(key)),
        "openrouter" => Box::new(OpenRouterProvider::new(key)),
        "bedrock" => Box::new(BedrockProvider::new(key)),
        "codex" => Box::new(CodexProvider::new(key)),
        _ => return None,
    })
}

#[derive(Default)]
pub struct LlmRegistry {
    providers: Vec<Box<dyn LlmProvider>>,
}

/// Setting for local-only mode: meeting content may only go to AI that runs
/// on this Mac (Ollama), and nothing is sent to integrations.
pub const LOCAL_ONLY_SETTING: &str = "local_only";

/// Local-only mode for this process, mirrored from the setting so every
/// provider lookup can honour it without a database read.
static LOCAL_ONLY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn set_local_only(on: bool) {
    LOCAL_ONLY.store(on, std::sync::atomic::Ordering::Relaxed);
}

pub fn local_only() -> bool {
    LOCAL_ONLY.load(std::sync::atomic::Ordering::Relaxed)
}

/// Whether local-only mode is on, from the database: the source of truth
/// when the CLI, the MCP server and the app each run as their own process.
pub fn local_only_enabled(db: &crate::db::Database) -> bool {
    db.get_bool_setting(LOCAL_ONLY_SETTING, false)
}

/// Brings this process's provider filter up to date with the setting.
pub fn sync_local_only(db: &crate::db::Database) {
    set_local_only(local_only_enabled(db));
}

/// Refuses to send meeting content to an integration in local-only mode.
pub fn ensure_may_send_to_integrations(db: &crate::db::Database) -> Result<(), String> {
    ensure_may_send(db, "integrations")
}

/// Refuses to send meeting content off this Mac, to `destination`, in
/// local-only mode.
pub fn ensure_may_send(db: &crate::db::Database, destination: &str) -> Result<(), String> {
    if local_only_enabled(db) {
        return Err(format!(
            "Local-only mode is on, so meetings aren't sent to {destination}. Turn it off \
             in Settings → Privacy to do this."
        ));
    }
    Ok(())
}

/// Providers that never send meeting content off this Mac. Ollama is only
/// ever reached on localhost.
pub fn runs_locally(provider: &str) -> bool {
    provider == "ollama"
}

/// How many requests to send `provider` at once: a local model serves one at
/// a time, hosted ones take several.
pub fn concurrent_requests(provider: &str) -> usize {
    if runs_locally(provider) {
        1
    } else {
        4
    }
}

impl LlmRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers every provider usable on this machine: local ones that are
    /// reachable or installed, plus any with an API key stored in `db`.
    pub fn detect(db: &crate::db::Database) -> Self {
        let mut registry = Self::new();
        sync_local_only(db);

        if let Some(ollama) = OllamaProvider::detect() {
            registry.register(Box::new(ollama));
        }

        // Register Codex CLI (ChatGPT subscription) only if the `codex` binary is installed
        if CodexCliProvider::is_available() {
            registry.register(Box::new(CodexCliProvider));
        }

        // Auth is delegated to the user's existing Claude subscription, so no API key.
        if let Some(provider) = ClaudeAgentProvider::detect() {
            tracing::info!("Claude Agent SDK detected at {}", provider.binary_path());
            registry.register(Box::new(provider));
        }

        // Register providers with stored API keys.
        for name in KEYED_PROVIDERS {
            if let Ok(Some(key)) = db.get_api_key(name) {
                registry.register(provider_for_key(name, key).expect("keyed provider"));
            }
        }

        if let Some(endpoint) = crate::endpoints::load(db, crate::endpoints::Kind::Chat) {
            registry.register(Box::new(CustomProvider::new(endpoint)));
        }

        registry
    }

    /// A hash of the stored keys and custom endpoint that [`Self::detect`]
    /// reads, so a long-lived holder (the MCP server) can tell that a key or
    /// endpoint was changed or removed since it detected.
    pub fn config_fingerprint(db: &crate::db::Database) -> String {
        let mut parts: Vec<String> = KEYED_PROVIDERS
            .iter()
            .map(|name| db.get_api_key(name).ok().flatten().unwrap_or_default())
            .collect();
        if let Some(e) = crate::endpoints::load(db, crate::endpoints::Kind::Chat) {
            parts.push(e.base_url);
            parts.push(e.models.join(","));
            parts.push(e.api_key.unwrap_or_default());
        }
        crate::knowledge::content_hash(parts.join("\u{0}").as_bytes())
    }

    pub fn register(&mut self, provider: Box<dyn LlmProvider>) {
        self.providers.push(provider);
    }

    pub fn unregister(&mut self, name: &str) {
        self.providers.retain(|p| p.provider_name() != name);
    }

    /// Registered providers usable right now: in local-only mode, only
    /// those that run on this Mac.
    fn usable(&self) -> impl Iterator<Item = &dyn LlmProvider> {
        self.usable_when(local_only())
    }

    fn usable_when(&self, local_only: bool) -> impl Iterator<Item = &dyn LlmProvider> {
        self.providers
            .iter()
            .map(|p| p.as_ref())
            .filter(move |p| !local_only || runs_locally(p.provider_name()))
    }

    pub fn get_provider(&self, name: &str) -> Option<&dyn LlmProvider> {
        self.usable().find(|p| p.provider_name() == name)
    }

    pub fn all_models(&self) -> Vec<ModelInfo> {
        self.usable().flat_map(|p| p.available_models()).collect()
    }

    pub fn provider_names(&self) -> Vec<String> {
        self.usable()
            .map(|p| p.provider_name().to_string())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_only_keeps_just_providers_on_this_mac() {
        let mut registry = LlmRegistry::new();
        registry.register(Box::new(OllamaProvider::new()));
        registry.register(provider_for_key("openai", "sk-test".into()).unwrap());
        let names = |local_only| -> Vec<&str> {
            registry
                .usable_when(local_only)
                .map(|p| p.provider_name())
                .collect()
        };
        assert_eq!(names(false), ["ollama", "openai"]);
        assert_eq!(names(true), ["ollama"]);
    }

    #[test]
    fn integrations_are_refused_in_local_only_mode() {
        let db = crate::db::Database::new_in_memory().unwrap();
        assert!(ensure_may_send_to_integrations(&db).is_ok());
        db.set_setting(LOCAL_ONLY_SETTING, "true").unwrap();
        assert!(ensure_may_send_to_integrations(&db).is_err());
    }
}
