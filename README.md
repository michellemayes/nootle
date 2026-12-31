<p align="center">
  <img src="docs/icon.png" width="128" height="128" alt="Nootle icon" />
</p>

<h1 align="center">Nootle</h1>

<p align="center">
  <strong>The open-source, local-first AI meeting notetaker for Mac</strong>
  <br />
  Record any call without a bot, transcribe it on your Mac, and get summaries, action items, and answers with the AI you choose. A free, MIT-licensed alternative to Granola, Otter, and Fireflies.
</p>

<p align="center">
  <code>brew tap michellemayes/nootle https://github.com/michellemayes/nootle && brew install --cask nootle</code>
</p>

<p align="center">
  <a href="https://github.com/michellemayes/nootle/releases"><img src="https://img.shields.io/github/v/release/michellemayes/nootle?style=flat-square&color=72937A" alt="Release" /></a>
  <a href="https://github.com/michellemayes/nootle/actions"><img src="https://img.shields.io/github/actions/workflow/status/michellemayes/nootle/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
  <a href="https://github.com/michellemayes/nootle/blob/main/LICENSE"><img src="https://img.shields.io/github/license/michellemayes/nootle?style=flat-square&color=D9B78B" alt="License" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%2014%2B%20(Apple%20Silicon%20M1%E2%80%93M5)-CC765B?style=flat-square" alt="macOS 14+ (Apple Silicon M1–M5)" />
</p>

---

<p align="center">
  <img src="docs/demo.gif" alt="Nootle demo: start a recording, watch the live transcript build while Live Assist answers a question from your documents, stop to get a summary, then ask across all your meetings" width="960" />
</p>

Nootle records your meetings (microphone and system audio), transcribes them on your Mac with speaker names, and lets you ask an AI about what was said. Point it at your project folders and it answers from those too, even live during a call.

**Private by default.** Recording and transcription happen on your Mac, and audio is never uploaded unless you turn on cloud transcription. Summaries and chat use the AI you pick: a local Ollama model keeps everything on-device, or bring an OpenAI, Anthropic, Google, Groq, OpenRouter or Bedrock key, any OpenAI-compatible endpoint, or your Claude or ChatGPT subscription through the Claude Code or Codex CLI. **Local-only mode** (Settings → General) allows only local models. There's no telemetry. Crash reports are off unless you turn them on (Settings → General), and never include meeting content. Nootle only goes online for things you set up, plus model downloads and update checks.

## Features

Recording, transcription, summaries, search, sharing, the CLI and the MCP server are free forever. Features marked *(Pro)* are part of Nootle Pro ($2.99 a month or $29.99 a year), which every install can try free for 14 days, no card needed.

- **No bot in the call.** Records mic and system audio from Zoom, Meet, Teams, or anything else, and can pop up when a call starts.
- **Live transcript with speakers.** Transcribed on your Mac with Parakeet, Underdog Bark 3.0 Plus (a 210 MB English model that's as accurate, better on meetings), or Cohere Transcribe 2 in 14 languages (480 MB Nano or 3.5 GB 2B). For noisy audio, you can send finished recordings to any OpenAI-compatible transcription API instead. Speakers are told apart and named after whoever the call shows talking, and you can rename one mid-meeting by clicking their name. Anyone left unnamed gets a one-click guess, from their voice, an introduction ("Hi, I'm Priya"), someone calling them by name, the call window or the calendar invite, and Nootle names the ones it's sure of on its own. It can also learn voices and recognize them in later meetings.
- **Summaries and action items.** Every meeting is summarized when it ends, with templates you choose, and one click turns it into a follow-up email, a project update, minutes, or CRM notes, each in its own tab. Decisions and action items are collected across meetings, and you can dismiss them, one at a time or a section at once, once they're handled.
- **Commitment tracker.** *(Pro)* Follows what people promised across meetings: what's still owed, what slipped, and the moment a later meeting showed it done.
- **@mention people in notes.** Type @ in a meeting's notes to link someone from People; their page lists every meeting whose notes mention them.
- **Pre-meeting brief.** *(Pro)* A few minutes before a calendar meeting: who's coming, open action items, last time's decisions, and related docs (opt-in). **Heads-up** emails everyone invited that you'll record.
- **Daily digest.** *(Pro)* Today or yesterday on one card: each meeting's decisions, the action items it produced, what's due or overdue, and a short AI recap of the day. Hide it from the card or in Settings.
- **Year in review.** Through December and into mid-January, the Meetings page offers your year in meetings: how many and how long, meetings by month, who you met with most, your top labels, the topics your meeting titles keep coming back to, how many commitments you and the people you meet kept, action items done, decisions, and your longest meeting. All of it is worked out on your Mac.
- **Menu bar mode.** Record, pause, jot a note and see what's next from the menu bar, with or without a Dock icon.
- **Live Assist.** *(Pro)* During a call, answers questions from your documents and past meetings, including ones it hears asked aloud. Filter to just Q&A or just commitment reminders, drag the panel wider, or pop it out into its own always-on-top window. Questions you type can also be about the slides shared so far. Pick a playbook (discovery call, 1:1, interview, or your own topics) and its checklist ticks off as the conversation covers each one.
- **Ask the Room.** *(Pro)* Listen to a meeting as a short spoken recap, each point in the voice of whoever raised it, made on your Mac. Then type a question and hear the answer in their voice.
- **Translate any meeting.** *(Pro)* Read the transcript and summaries in another language, line by line and still synced to playback, with the AI you choose.
- **Ask your meetings and docs.** Chat across every meeting and your knowledge base (PDF, Word, PowerPoint, Excel, web pages, your Google Drive and more), with citations. It can file what you find in Linear, Notion or Confluence too: "file a ticket for each open onboarding question".
- **Ask Nootle, in the meeting.** Ask about the meeting you're looking at, or have it make changes: "put those in my notes", tag it, add or close action items, write a summary from a template, name a speaker, pin a comment to a moment. With Linear connected, "file that in Linear" creates the issue in your default team, or your Linear workflow's team if you haven't picked one. With a Jira workflow set up, "file that in Jira" files it in that workflow's project. With a Notion or Confluence workflow set up, "write the decisions up in Notion" (or Confluence) adds a page to that workflow's database or space. With HubSpot or Salesforce connected, "log this call in HubSpot" (or Salesforce) puts a note or completed task on each attendee who is a contact. Each reply lists what it changed, with a link to anything it filed.
- **Meeting Coach (opt-in).** *(Pro)* A private card after each call on how you showed up (talk share, interruptions, questions, filler words, pace), with trends over time.
- **Your notes, expanded.** Jot shorthand while recording, and highlight the moments that matter in one click (⌘⇧H). Nootle fills your notes out from the transcript afterwards, and summaries give your highlights extra attention.
- **Note suggestions.** As you write notes, during the call or after, the model you picked suggests how each line goes on from what was said, with sub-points nested under it. Press Tab to take it.
- **Snapshots.** Captures shared slides and screens into your notes, and reads the text on them. They line up in a filmstrip as the meeting records, so you can look back at a slide without waiting for it to end. Summaries cite slides as clickable thumbnails, and a slide recap says what was said while each was up.
- **Workflows.** *(Pro)* Send recaps and action items to Slack, Notion, Linear, GitHub, Jira, Asana, Confluence, Obsidian, or email, log them on the HubSpot or Salesforce contacts you met with, or add interview notes to Greenhouse candidates.
- **Share links.** End-to-end encrypted `nootle.ai` links to a meeting's notes.
- **AI connector.** *(Pro)* Claude, ChatGPT, Gemini CLI and other AI apps connect to `nootle.ai/mcp` and read the shared meetings you pick, or every meeting with **Share all meetings** on. Each person signs in with their own key, so it works for Claude Team workspaces too.
- **Continue in Claude.** One click opens a meeting in Claude, ChatGPT, Codex, Perplexity, or any app that takes a prompt in a link, with your own icon if you like.
- **Built for agents.** A CLI and an MCP server (with a read-only mode) give Claude Code and other agents your meetings and upcoming calendar, and let them pin notes to a meeting's timeline.
- **Plain files you own.** Export any meeting, or all of them, as Markdown, text, SRT or WebVTT. Import recordings and transcripts from Otter, Fathom, Granola, Zoom, Teams and Meet.

See [every feature in detail](docs/features.md).

## Why Nootle

| | Nootle | Granola | Otter | Meetily |
|---|---|---|---|---|
| Records without a bot joining the call | ✅ | ✅ | Desktop app only | ✅ |
| Transcription on your Mac | ✅ | ❌ | ❌ | ✅ |
| Tells speakers apart, remembers names | ✅ free | "Me / Them" on desktop | ✅ | Pro |
| Any AI, including local models (Ollama) or your Claude / ChatGPT subscription | ✅ | ❌ | ❌ | ✅ |
| Full history as plain files you own | ✅ | Limited free history; encrypted local cache | Paid plans | ✅ |
| Answers from your own docs, live in the call (local knowledge base) | ✅ | ❌ | ❌ | ❌ |
| MCP server and CLI for agents | ✅ (read-only mode available) | MCP on paid plans | MCP (enterprise) | — |
| Open source | ✅ MIT | ❌ | ❌ | Open core |
| Price | Core free forever; Pro $2.99 a month or $29.99 a year (14-day trial) | Free / $14 a month | Free / from $8.33 a month | Free / about $10 a month |

Competitor details are as of October 2026 and change often; check their sites.


## Install

```bash
brew tap michellemayes/nootle https://github.com/michellemayes/nootle
brew install --cask nootle
```

Or download the latest `.dmg` from [Releases](https://github.com/michellemayes/nootle/releases). Nootle needs an Apple Silicon Mac (M1–M5) on macOS 14 or later. It updates itself from inside the app.

On first launch it asks for **Microphone**, **Screen Recording** (for system audio and Snapshots), and optionally **Calendar** (to name recordings after events).

> On v0.1.15 or earlier, in-app updates fail. Download the latest `.dmg` and drag it over the old app once.

## CLI and MCP server

`nootle-cli` ships inside the app. Add Nootle to Claude Code or Gemini CLI as an MCP server:

```bash
claude mcp add --scope user nootle -- /Applications/Nootle.app/Contents/MacOS/nootle-cli mcp
gemini mcp add --scope user nootle /Applications/Nootle.app/Contents/MacOS/nootle-cli mcp
```

Add `--read-only` to the end to stop agents editing or sending anything. The [CLI, MCP and URL scheme guide](docs/cli.md) covers every command.

### Cloud AI connector

Claude on the web, ChatGPT and other cloud AI apps can't run `nootle-cli`, so nootle.ai hosts a read-only MCP server for meetings you've shared. Add `https://nootle.ai/mcp` as a custom connector (in Claude: Settings → Connectors → Add custom connector; in Gemini CLI: `gemini mcp add --transport http --scope user nootle https://nootle.ai/mcp`, then `/mcp auth nootle`). When it asks you to sign in, click **Open Nootle to connect** and approve the app in Nootle, which makes your connector key the first time (or paste the key from Settings → Integrations → **AI connector**). On a Claude Team or Enterprise plan an owner adds the connector once and each member signs in with their own key, reaching only their own meetings. It lists only the shares you tick **Let AI connectors read this** on in the Share menu, unless you turn on **Share all meetings** in the AI connector settings: then it lists every finished meeting, with or without transcripts as you choose, and keeps them up to date as notes change. Turning it off revokes those copies and leaves your share links as they were. The tools are `list_shared_meetings`, `get_shared_meeting`, `search_shared_meetings` and `read_share_link`; listing and searching take `labels` and `exclude_labels` to keep or skip meetings by label.

Sign-in is standard MCP OAuth (discovery, dynamic client registration, PKCE). The connector doesn't use nootle.ai accounts and keeps no sign-in state: client ids, codes and tokens are sealed with a server secret (`OAUTH_SECRET`, or one derived from the Blob token), and the tokens carry your key. Shares stay encrypted on nootle.ai. Your key opens its list of shares (and that list holds each share's key), so nootle.ai decrypts them in memory only while answering your AI, and never stores a key. Clients without OAuth can send the key itself as `Authorization: Bearer <key>`, and old `nootle.ai/mcp/<key>` links keep working. **Reset key** signs every AI app out; **Turn off** removes the connector.

## Development

```bash
pnpm install
pnpm tauri dev
```

`pnpm verify` runs the repo checks and the type-check, and the pre-push hook runs it for you. [docs/development.md](docs/development.md) covers tests, releases, and how integration sign-in works. `pnpm check:layout` opens every page at window sizes from 300 × 600 up and fails on content that is cut off. [docs/security.md](docs/security.md) lists where Nootle uses cryptography and how it holds up against quantum computers.

## License

[MIT](LICENSE)

Models are downloaded when you pick them, not bundled, and Settings → Models shows what each takes on disk, deletes the ones you don't use, and cleans up unfinished downloads, audio from deleted meetings, and old logs. [Underdog Bark 3.0 Plus](https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus) is by Conway Research under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/), derived from NVIDIA's [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) and Moondream's [parakeet-ultra](https://huggingface.co/moondream/parakeet-ultra). [Cohere Transcribe 2](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) and [2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) are by Cohere Labs under Apache-2.0; Nootle downloads their quantized ONNX exports ([2B](https://huggingface.co/melser/cohere-transcribe-2.0-onnx), [Nano](https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx)).
