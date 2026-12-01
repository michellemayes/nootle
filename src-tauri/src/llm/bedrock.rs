//! AWS Bedrock provider using Bedrock API keys (Bearer auth), against Claude
//! in Amazon Bedrock's Messages API at
//! `https://bedrock-mantle.{region}.api.aws/anthropic/v1/messages`.
//! No SigV4 signing needed.
//!
//! API key storage encodes the AWS region: the user supplies `<region>:<key>`
//! (e.g. `us-east-1:xxxxxxxx`) so the existing single-string api_keys table
//! works unchanged. If no region prefix is present we default to `us-east-1`.

use super::types::{ChatMessage, LlmProvider, ModelInfo};
use std::time::Duration;

pub struct BedrockProvider {
    region: String,
    api_key: String,
    client: reqwest::Client,
}

impl BedrockProvider {
    pub fn new(api_key_with_region: String) -> Self {
        let (region, api_key) = parse_region_key(&api_key_with_region);
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(300))
            .build()
            .expect("Failed to build HTTP client");
        Self {
            region,
            api_key,
            client,
        }
    }
}

fn parse_region_key(input: &str) -> (String, String) {
    if let Some((region, key)) = input.split_once(':') {
        if !region.is_empty() && !key.is_empty() {
            return (region.to_string(), key.to_string());
        }
    }
    ("us-east-1".to_string(), input.to_string())
}

#[async_trait::async_trait]
impl LlmProvider for BedrockProvider {
    fn provider_name(&self) -> &str {
        "bedrock"
    }

    fn available_models(&self) -> Vec<ModelInfo> {
        vec![
            ModelInfo {
                id: "anthropic.claude-opus-5-5".into(),
                name: "Claude Opus 5.5 (Bedrock)".into(),
                provider: "bedrock".into(),
            },
            ModelInfo {
                id: "anthropic.claude-sonnet-5-5".into(),
                name: "Claude Sonnet 5.5 (Bedrock)".into(),
                provider: "bedrock".into(),
            },
            ModelInfo {
                id: "anthropic.claude-haiku-5-5".into(),
                name: "Claude Haiku 5.5 (Bedrock)".into(),
                provider: "bedrock".into(),
            },
        ]
    }

    async fn chat(&self, messages: Vec<ChatMessage>, model: &str) -> anyhow::Result<String> {
        let url = format!(
            "https://bedrock-mantle.{}.api.aws/anthropic/v1/messages",
            self.region
        );
        let request = self
            .client
            .post(&url)
            .bearer_auth(&self.api_key)
            .header("anthropic-version", "2026-10-21");
        super::anthropic_compat::complete(request, "Bedrock", model, messages).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_region_prefixed_key() {
        let (r, k) = parse_region_key("us-west-2:abc123");
        assert_eq!(r, "us-west-2");
        assert_eq!(k, "abc123");
    }

    #[test]
    fn defaults_region_when_no_prefix() {
        let (r, k) = parse_region_key("abc123");
        assert_eq!(r, "us-east-1");
        assert_eq!(k, "abc123");
    }

    #[test]
    fn empty_region_falls_back_to_default() {
        let (r, k) = parse_region_key(":abc123");
        assert_eq!(r, "us-east-1");
        assert_eq!(k, ":abc123");
    }
}
