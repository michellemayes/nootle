use super::types::{ChatMessage, LlmProvider, ModelInfo};

pub struct GroqProvider {
    api_key: String,
    client: reqwest::Client,
}

impl GroqProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            api_key,
            client: super::types::client(120),
        }
    }
}

#[async_trait::async_trait]
impl LlmProvider for GroqProvider {
    fn provider_name(&self) -> &str {
        "groq"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        ModelInfo::list(
            "groq",
            &[
                ("openai/gpt-oss-120b", "GPT-OSS 120B"),
                ("openai/gpt-oss-20b", "GPT-OSS 20B"),
                ("llama-3.3-70b-versatile", "Llama 3.3 70B"),
                ("llama-3.1-8b-instant", "Llama 3.1 8B"),
            ],
        )
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let request = self
            .client
            .post("https://api.groq.com/openai/v1/chat/completions")
            .bearer_auth(&self.api_key);
        super::openai_compat::complete(request, "Groq", model, messages).await
    }
}
