use super::types::{ChatMessage, LlmProvider, ModelInfo};

pub struct OpenRouterProvider {
    api_key: String,
    client: reqwest::Client,
}

impl OpenRouterProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            api_key,
            client: super::types::client(120),
        }
    }
}

#[async_trait::async_trait]
impl LlmProvider for OpenRouterProvider {
    fn provider_name(&self) -> &str {
        "openrouter"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        ModelInfo::list(
            "openrouter",
            &[
                ("anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5"),
                ("anthropic/claude-opus-5.5", "Claude Opus 5.5"),
                ("openai/gpt-6.2-sol", "GPT-6.2 Sol"),
                ("google/gemini-4-neon", "Gemini 4 Neon"),
                ("qwen/qwen3.8-flash", "Qwen 3.8 Flash"),
                ("meta-llama/llama-3.3-70b-instruct", "Llama 3.3 70B"),
            ],
        )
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
