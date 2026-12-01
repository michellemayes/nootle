Nootle uses large language models for titles, summaries, insights, and Chat. Pick the provider and model at the bottom of the sidebar; automatic work after a recording uses the same choice.

## Providers

| Provider | Key | Models |
|----------|-----|--------|
| **Anthropic** | [console.anthropic.com](https://console.anthropic.com) | Claude Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2 |
| **OpenAI** | [platform.openai.com](https://platform.openai.com) | GPT-6.2 Sol, GPT-6.2 Astra, GPT-6.1 Terra, GPT-6 Luna |
| **Google** | [aistudio.google.com](https://aistudio.google.com) | Gemini 3.8 Flash, Gemini 4 Neon, Carbon, and Argon |
| **Groq** | [console.groq.com](https://console.groq.com) | GPT-OSS 120B and 20B, Llama 3.3 70B, Llama 3.1 8B |
| **OpenRouter** | [openrouter.ai](https://openrouter.ai) | Claude, GPT, Gemini, Qwen, and Llama, through one key |
| **AWS Bedrock** | A Bedrock API key | Claude Opus 5.5, Sonnet 5.5, Haiku 5.5 |
| **Codex (API key)** | An OpenAI key | GPT-6.2 Sol, GPT-6 Luna |
| **Claude (subscription)** | None | Your Claude plan, through the `claude` CLI |
| **Codex CLI (subscription)** | None | Your ChatGPT plan, through the `codex` CLI |
| **Ollama** | None | Any model you've pulled, on your Mac |
| **Custom endpoint** | Depends | Any OpenAI-compatible API, with the models you list |

## Adding a key

Open **Settings → API keys**, click **Add key** beside the provider, and paste it. Keys stay on your Mac.

For **AWS Bedrock**, enter the key as `region:key`, for example `us-east-1:ABSK…`. Without a region, Nootle uses `us-east-1`.

## Custom endpoint

Use any server that speaks the OpenAI chat API, such as OpenRouter, Azure, Together, LM Studio, or vLLM.

1. Open **Settings → API keys → Custom endpoint**.
2. Enter the **Base URL**, e.g. `https://openrouter.ai/api/v1` or `http://localhost:1234/v1` for LM Studio. A full `…/chat/completions` URL works too.
3. Add the API key, if the server needs one.
4. Type each model ID and press Enter, e.g. `anthropic/claude-sonnet-5.5` or `qwen/qwen3.8-flash`.
5. Click **Save**. Nootle sends a test message and shows whether it worked.

The models appear under **custom** in the model picker. A custom endpoint counts as cloud AI, so it's off in Local-only mode.

## Claude subscription

1. Install [Claude Code](https://code.claude.com/docs/en/setup).
2. Run `claude` once and sign in.
3. Restart Nootle. **Claude (subscription)** appears in the model picker.

Nootle finds `claude` on the same `PATH` your terminal uses, including Homebrew, `~/.local/bin`, and nvm installs. Usage counts against your Claude plan.

## Codex subscription

Install the [Codex CLI](https://github.com/openai/codex), sign in with `codex`, and restart Nootle. **Codex default** uses whichever model your ChatGPT plan gives Codex.

## Ollama

Ollama runs models entirely on your Mac, with no key and nothing leaving your machine.

1. Install Ollama from [ollama.com](https://ollama.com).
2. Pull a model, e.g. `ollama pull qwen3`.
3. Keep Ollama running. Nootle finds it on its own.

## Cloud transcription

Recordings are transcribed on your Mac. If your audio is noisy and a hosted model does better, **Settings → Models → Cloud transcription** sends each finished recording to an OpenAI-compatible `/audio/transcriptions` endpoint, such as OpenAI, Groq, or your own Whisper server.

- The live transcript during a call is still made on your Mac. When the meeting ends, the endpoint's transcript replaces it, and speakers are labelled on your Mac as usual.
- If the endpoint fails, the transcript from your Mac stays.
- **Transcribe again** in the transcript header re-sends an earlier recording.
- Cloud transcription is paused in Local-only mode.
