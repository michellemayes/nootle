//! The Claude Messages API call that Anthropic and Bedrock both speak.

use super::types::ChatMessage;

/// Room for the reply on top of the thinking current Claude models always do.
const MAX_TOKENS: u32 = 16_000;

/// Sends `messages` to `model` with `request` (a POST to the provider's
/// Messages endpoint, already authorized) and returns the reply's text.
/// Errors carry the provider's own message, named `provider`.
pub async fn complete(
    request: reqwest::RequestBuilder,
    provider: &str,
    model: &str,
    messages: Vec<ChatMessage>,
) -> anyhow::Result<String> {
    let (system, turns): (Vec<_>, Vec<_>) = messages.into_iter().partition(|m| m.role == "system");
    let turns: Vec<serde_json::Value> = turns
        .into_iter()
        .map(|m| serde_json::json!({"role": m.role, "content": m.content}))
        .collect();
    let mut body = serde_json::json!({
        "model": model,
        "max_tokens": MAX_TOKENS,
        "messages": turns,
    });
    if let Some(sys) = system.into_iter().next() {
        body["system"] = serde_json::Value::String(sys.content);
    }

    let resp = request.json(&body).send().await?;
    let status = resp.status();
    let body: serde_json::Value = resp.json().await?;
    if !status.is_success() {
        let error_msg = body["error"]["message"]
            .as_str()
            .or_else(|| body["message"].as_str())
            .unwrap_or("Unknown API error");
        anyhow::bail!("{provider} API error ({status}): {error_msg}");
    }
    Ok(reply_text(&body))
}

/// The reply's text. Current Claude models put thinking blocks before it.
fn reply_text(body: &serde_json::Value) -> String {
    body["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|block| block["type"] == "text")
        .filter_map(|block| block["text"].as_str())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reply_text_skips_thinking_blocks() {
        let body = serde_json::json!({"content": [
            {"type": "thinking", "thinking": ""},
            {"type": "text", "text": "Hello"},
        ]});
        assert_eq!(reply_text(&body), "Hello");
    }

    #[test]
    fn reply_text_without_content_is_empty() {
        assert_eq!(reply_text(&serde_json::json!({})), "");
    }
}
