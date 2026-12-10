# Developing Nootle

## Running from source

```bash
# Install dependencies
pnpm install

# Run in dev mode
pnpm tauri dev
```

## Integration sign-in

Notion, Linear, and Confluence connect with one click through each vendor's official MCP server (`mcp.notion.com`, `mcp.linear.app`, `mcp.atlassian.com`). Those servers support OAuth dynamic client registration, so Nootle registers itself the first time you connect. There's no OAuth app to create and nothing to configure at build time. Sign-in opens the vendor's consent page and catches the redirect on a one-off `127.0.0.1` port. Workflows then call the server's MCP tools, and `rmcp` refreshes the token when it expires.

GitHub can reuse a signed-in GitHub CLI (`gh auth token`). Slack and Asana connect with a pasted token, because their MCP servers require a registered app. The **Get a token** button opens the right page for each, and Slack's app setup comes pre-filled. Every service still accepts a pasted token.

## Releases

Every push to `main` publishes a release, versioned from the [conventional commits](https://www.conventionalcommits.org/) since the last tag by the `[bump]` rules in `cliff.toml`.

The build job first checks that Apple notarization works. If Apple has a new agreement waiting, it fails in seconds with a link to accept it at [developer.apple.com/account](https://developer.apple.com/account). Re-run the workflow after accepting.

## Testing

```bash
# Repo checks and type-check (CI runs these on every pull request)
pnpm verify

# Rust tests (also run on Linux, apart from macOS capture code)
cd src-tauri && cargo test

# Golden tests: a short two-speaker call through the real transcription,
# speaker and search models, checking word error rate and speaker labels.
# Models download (and are hash-checked) into a folder of your choice.
scripts/fetch-test-models.sh ~/nootle-test-models
cd src-tauri && XDG_DATA_HOME=~/nootle-test-models cargo test --profile golden --test models_test -- --ignored
```

On macOS, point the golden tests at your own downloaded models instead by leaving `XDG_DATA_HOME` unset. CI runs these on every backend change.

[`formal/`](../formal/README.md) has TLA+ models of the speech endpointer and the cancellable download and summary jobs. Run `formal/tla/check.sh` (needs Java) after changing `vad.rs`, `DownloadManager` or `SummaryJobsState`.

## Built with

- [Tauri 2](https://tauri.app) — native app shell
- [React 19](https://react.dev) — frontend UI
- [ONNX Runtime](https://onnxruntime.ai) — local ML inference
- [Tailwind CSS](https://tailwindcss.com) — styling

## Screenshots and demo GIF

The README's demo GIF and the site's screenshots are generated from the real UI with demo data. See [`scripts/screenshots`](../scripts/screenshots).
