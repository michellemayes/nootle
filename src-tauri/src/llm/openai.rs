use super::types::{ChatMessage, LlmProvider, ModelInfo};

pub struct OpenAiProvider {
    api_key: String,
    client: reqwest::Client,
}

impl OpenAiProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            api_key,
            client: super::types::client(120),
        }
    }
}

#[async_trait::async_trait]
impl LlmProvider for OpenAiProvider {
    fn provider_name(&self) -> &str {
        "openai"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        ModelInfo::list(
            "openai",
            &[
                ("gpt-6.2-sol", "GPT-6.2 Sol"),
                ("gpt-6.2-astra", "GPT-6.2 Astra"),
                ("gpt-6.1-terra", "GPT-6.1 Terra"),
                ("gpt-6-luna", "GPT-6 Luna"),
            ],
        )
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let request = self
            .client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(&self.api_key);
        super::openai_compat::complete(request, "OpenAI", model, messages).await
    }
}
