use super::types::{ChatMessage, LlmProvider, ModelInfo};

pub struct OpenAiProvider {
    api_key: String,
    client: reqwest::Client,
}

impl OpenAiProvider {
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
impl LlmProvider for OpenAiProvider {
    fn provider_name(&self) -> &str {
        "openai"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        vec![
            ModelInfo {
                id: "gpt-6.2-sol".into(),
                name: "GPT-6.2 Sol".into(),
                provider: "openai".into(),
            },
            ModelInfo {
                id: "gpt-6.2-astra".into(),
                name: "GPT-6.2 Astra".into(),
                provider: "openai".into(),
            },
            ModelInfo {
                id: "gpt-6.1-terra".into(),
                name: "GPT-6.1 Terra".into(),
                provider: "openai".into(),
            },
            ModelInfo {
                id: "gpt-6-luna".into(),
                name: "GPT-6 Luna".into(),
                provider: "openai".into(),
            },
        ]
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let request = self
            .client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(&self.api_key);
        super::openai_compat::complete(request, "OpenAI", model, messages).await
    }
}
