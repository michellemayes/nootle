//! Shared HTTP client for integration and provider APIs, and the TLS setup
//! every HTTPS connection in the app uses.

use std::sync::LazyLock;
use std::time::Duration;

/// Makes aws-lc-rs the process's TLS crypto, so every connection offers hybrid
/// post-quantum key exchange (X25519MLKEM768) first, with X25519 as fallback.
/// Without it, the first crate to build a client may install ring, which has
/// no ML-KEM. Call before any HTTPS client is built.
pub fn install_tls_crypto() {
    // Err means a provider is already installed: this one, from an earlier call.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
}

pub static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .build()
        .expect("Failed to build HTTP client")
});

/// Reads a response body, failing once it passes `max` bytes, so a hostile
/// or broken server can't make the app hold an endless reply in memory.
pub async fn read_capped(mut response: reqwest::Response, max: usize) -> anyhow::Result<Vec<u8>> {
    if response.content_length().is_some_and(|n| n > max as u64) {
        anyhow::bail!("the reply is larger than {} MB", max / 1_000_000);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if body.len() + chunk.len() > max {
            anyhow::bail!("the reply is larger than {} MB", max / 1_000_000);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tls_prefers_hybrid_post_quantum_key_exchange() {
        install_tls_crypto();
        let provider = rustls::crypto::CryptoProvider::get_default().expect("provider installed");
        let groups: Vec<_> = provider.kx_groups.iter().map(|g| g.name()).collect();
        assert_eq!(groups.first(), Some(&rustls::NamedGroup::X25519MLKEM768));
        assert!(
            groups.contains(&rustls::NamedGroup::X25519),
            "classical fallback kept"
        );
    }
}
