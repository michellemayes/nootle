use super::types::{ChatMessage, LlmProvider, ModelInfo};

pub struct OpenRouterProvider {
    api_key: String,
    client: reqwest::Client,
}

impl OpenRouterProvider {
    pub fn new(api_key: String) -> Self {
        use std::time::Duration;
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(120))
            .build()
            .expect("Failed to build HTTP client");
        Self { api_key, client }
    }
}

#[async_trait::async_trait]
impl LlmProvider for OpenRouterProvider {
    fn provider_name(&self) -> &str {
        "openrouter"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        vec![
            ModelInfo {
                id: "anthropic/claude-sonnet-5.5".into(),
                name: "Claude Sonnet 5.5".into(),
                provider: "openrouter".into(),
            },
            ModelInfo {
                id: "anthropic/claude-opus-5.5".into(),
                name: "Claude Opus 5.5".into(),
                provider: "openrouter".into(),
            },
            ModelInfo {
                id: "openai/gpt-6.2-sol".into(),
                name: "GPT-6.2 Sol".into(),
                provider: "openrouter".into(),
            },
            ModelInfo {
                id: "google/gemini-4-neon".into(),
                name: "Gemini 4 Neon".into(),
                provider: "openrouter".into(),
            },
            ModelInfo {
                id: "qwen/qwen3.8-flash".into(),
                name: "Qwen 3.8 Flash".into(),
                provider: "openrouter".into(),
            },
            ModelInfo {
                id: "meta-llama/llama-3.3-70b-instruct".into(),
                name: "Llama 3.3 70B".into(),
                provider: "openrouter".into(),
            },
        ]
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let request = self
            .client
            .post("https://openrouter.ai/api/v1/chat/completions")
            .bearer_auth(&self.api_key)
            .header("HTTP-Referer", "https://nootle.app")
            .header("X-Title", "Nootle");
        super::openai_compat::complete(request, "OpenRouter", model, messages).await
    }
}
