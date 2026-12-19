# Security

## Reporting a vulnerability

Report it privately on GitHub: open the [Security tab](https://github.com/michellemayes/nootle/security) and choose "Report a vulnerability". Please don't open a public issue for something that could put people's meetings at risk.

Include what you found, how to reproduce it, and which version of Nootle you used. Fixes ship in the next release, and the app updates itself.

## What Nootle protects

Recordings, transcripts and notes stay on your Mac. Nothing leaves it unless you turn on a cloud model, connect an integration, or share a meeting.

- Share links are encrypted on your Mac with AES-256-GCM. The key is the part of the link after `#`, which browsers never send to a server, so nootle.ai stores only ciphertext. Deleting a meeting takes its links down.
- The AI connector (`nootle.ai/mcp`) is read-only and opens only the meetings you chose to share with it. The sign-in page warns before your key goes to an app Nootle doesn't recognise.
- Ask Nootle can prepare an issue, page or CRM note, but nothing is sent to another tool until you press Send.
- Local AI agents using Nootle's MCP server or CLI can read and edit meetings. They can't connect an integration or change where one sends.
- Saved API keys and connections can be sealed with a key kept in the macOS Keychain (Settings › General › Protect keys with Keychain).
- Notes and transcripts are treated as untrusted input. The app renders them through a sanitizer under a content security policy with no remote sources. When a summary runs through the Claude CLI the model gets no tools, and through the Codex CLI it runs in a read-only sandbox.

`scripts/checks/security.test.mjs` fails the build if one of these protections is removed.

## Out of scope

- Another program on your Mac that already runs as you and reads Nootle's files. Meetings are stored unencrypted in your user folder, like most Mac apps' data; FileVault protects them when the Mac is off.
- What a cloud model or connected tool does with content you send it.
