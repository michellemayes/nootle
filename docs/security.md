# Cryptography

Where Nootle uses cryptography, and how each use holds up against a future quantum computer. Shor's algorithm breaks today's public-key crypto (RSA, elliptic curves); Grover's only halves the strength of symmetric ciphers and hashes, so 256-bit keys stay safe.

| Where | What | Quantum-safe |
| --- | --- | --- |
| Mac app HTTPS (LLM providers, nootle.ai, sync, updates, crash reports, MCP) | rustls on aws-lc-rs, hybrid X25519MLKEM768 key exchange first, X25519 fallback (`src-tauri/src/http.rs`) | Yes, where the server supports it |
| Share links and the AI connector's share list | AES-256-GCM, key generated on the Mac and kept in the link's `#fragment` or the connector key | Yes |
| nootle.ai sign-in links, sessions, device tokens, OAuth codes and tokens | AES-256-GCM sealed tokens, keys from HKDF-SHA-256 (`site/lib/seal.ts`) | Yes |
| Share and connector edit tokens | 256-bit random, stored as SHA-256 | Yes |
| OAuth PKCE | S256 | Yes |
| Polar webhooks | HMAC-SHA-256 (Standard Webhooks) | Yes |
| nootle.ai HTTPS | Vercel's edge, which negotiates X25519MLKEM768 | Yes (Vercel) |
| nootle.ai outbound HTTPS | Node 24 (pinned in `site/package.json`) bundles OpenSSL 3.5, which offers X25519MLKEM768 by default | Yes |
| App update signatures | Tauri updater's minisign (Ed25519) | No: Tauri supports only minisign |
| macOS code signing and notarization | Apple Developer ID | No: set by Apple |
| Integration sign-in (Notion, Linear, Confluence) and Polar checkout | Their OAuth servers and tokens; Nootle's side of the connection uses the app's post-quantum TLS | Set by each provider |

Nootle has no passwords: nootle.ai signs people in with emailed links.

Keep new code on these paths: build HTTP clients with `reqwest`, which uses the post-quantum provider the app installs at start-up, and seal server tokens with `sealer` in `site/lib/seal.ts`. CI fails if `native-tls` (macOS Secure Transport, no TLS 1.3) or `ring` (no ML-KEM) come back into the app's dependencies.
