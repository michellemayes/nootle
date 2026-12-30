//! Shared HTTP client for integration and provider APIs, and the TLS setup
//! every HTTPS connection in the app uses.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, LazyLock};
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

/// Client for URLs that come from content, such as knowledge sources and
/// bookmark files. It connects only to public addresses: names resolve
/// through [`PublicOnly`], and redirects to a private address literal are
/// refused, so a page can't steer a request into the user's network.
pub static PUBLIC_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .no_proxy()
        .dns_resolver(Arc::new(PublicOnly))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                attempt.error("too many redirects")
            } else if let Err(e) = check_public_url(attempt.url()) {
                attempt.error(e)
            } else {
                attempt.follow()
            }
        }))
        .build()
        .expect("Failed to build HTTP client")
});

/// Refuses a URL that isn't http(s) or whose host is a non-public address
/// literal. Names are checked when they resolve.
pub fn check_public_url(url: &url::Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err("only http and https addresses can be fetched".into());
    }
    let ip = match url.host() {
        Some(url::Host::Ipv4(ip)) => IpAddr::V4(ip),
        Some(url::Host::Ipv6(ip)) => IpAddr::V6(ip),
        Some(url::Host::Domain(_)) => return Ok(()),
        None => return Err("the address has no host".into()),
    };
    if is_public(ip) {
        Ok(())
    } else {
        Err(NOT_PUBLIC.into())
    }
}

const NOT_PUBLIC: &str = "addresses on this computer or a private network can't be fetched";

struct PublicOnly;

impl reqwest::dns::Resolve for PublicOnly {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await?
                .filter(|a| is_public(a.ip()))
                .collect();
            if addrs.is_empty() {
                return Err(NOT_PUBLIC.into());
            }
            Ok(Box::new(addrs.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

/// Whether an address is on the public internet: not loopback, private,
/// link-local, shared, reserved, documentation or multicast.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_v4(ip),
        IpAddr::V6(ip) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                return is_public_v4(v4);
            }
            let seg = ip.segments();
            let embeds_v4 = seg[..6] == [0; 6] || seg[..6] == [0x64, 0xff9b, 0, 0, 0, 0];
            if embeds_v4 {
                let v4 = Ipv4Addr::from(((seg[6] as u32) << 16) | seg[7] as u32);
                return !ip.is_unspecified() && !ip.is_loopback() && is_public_v4(v4);
            }
            !(ip.is_unspecified()
                || ip.is_loopback()
                || ip.is_multicast()
                || (seg[0] & 0xfe00) == 0xfc00
                || (seg[0] & 0xffc0) == 0xfe80
                || (seg[0] & 0xffc0) == 0xfec0
                || (seg[0] == 0x2001 && seg[1] == 0x0db8)
                || ip == Ipv6Addr::new(0x64, 0xff9b, 1, 0, 0, 0, 0, 0))
        }
    }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_multicast()
        || (a == 100 && (64..128).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (18..20).contains(&b))
        || a >= 240)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses_count_as_public() {
        for private in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "255.255.255.255",
            "::1",
            "::",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:192.168.0.1",
            "::127.0.0.1",
            "64:ff9b::a00:1",
            "2001:db8::1",
        ] {
            assert!(!is_public(private.parse().unwrap()), "{private}");
        }
        for public in [
            "1.1.1.1",
            "93.184.216.34",
            "2606:4700:4700::1111",
            "::ffff:8.8.8.8",
        ] {
            assert!(is_public(public.parse().unwrap()), "{public}");
        }
    }

    #[test]
    fn content_urls_must_be_public_web_addresses() {
        let check = |u: &str| check_public_url(&url::Url::parse(u).unwrap());
        assert!(check("https://example.com/page").is_ok());
        assert!(check("http://192.168.1.1/admin").is_err());
        assert!(check("http://[::1]:8080/").is_err());
        assert!(check("http://2130706433/").is_err());
        assert!(check("file:///etc/passwd").is_err());
    }

    #[tokio::test]
    async fn names_that_resolve_to_this_computer_are_refused() {
        install_tls_crypto();
        let err = PUBLIC_CLIENT
            .get("http://localhost:9/")
            .send()
            .await
            .unwrap_err();
        assert!(format!("{err:?}").contains(NOT_PUBLIC), "{err:?}");
    }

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
