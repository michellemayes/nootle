Add `https://nootle.ai/mcp` as a custom connector in Claude, ChatGPT, Gemini CLI, or any other AI app that supports MCP, and it can read the meetings you share with it.

@embed remote

## Connect an AI app

1. In Settings → Integrations → **AI connector**, click **Create connector key**.
2. Add the server URL above as a custom connector. In Claude, that's Settings → Connectors → **Add custom connector**. In Claude Code, run its command above, then `/mcp` to sign in. In Gemini CLI, run its command, then `/mcp auth nootle`.
3. When it asks you to sign in, paste your key.
4. In a meeting's Share menu, tick **Let AI connectors read this**, then click **Create link** or **Update link**.

The connector lists only those meetings and can't change anything. Its tools are **list_shared_meetings**, **get_shared_meeting**, **search_shared_meetings**, and **read_share_link**. Listing and searching take `labels` and `exclude_labels`, so an AI can skip meetings with a given label.

On a Claude Team or Enterprise plan, an owner adds the connector once and each member signs in with their own key. Treat the key like a password. **Reset key** signs every AI app out.

## Local server

For full access to every meeting, including edits, summaries, and automations, run the MCP server on your Mac. It works with Claude Code, Claude Desktop, Gemini CLI, and other apps on your Mac, and Nootle doesn't need to be open.

@embed local

Start a new session after adding it. Settings → About has the same setup.

### Read-only mode

Add `--read-only` after `mcp` to offer only the tools that read. Anyone in a meeting can influence what its transcript says, so read-only is the safer choice for agents that act on what they read.

## Local server tools

### Meetings

- **list_meetings**: meetings, newest first, filtered by title (`search`), labels to keep (`labels`) or leave out (`exclude_labels`); `include_archived` adds archived ones
- **get_meeting**: details, notes, summaries, labels, scratch notes, Linear tickets, and transcript
- **search_transcripts**: full-text search across every transcript, with the same `labels` and `exclude_labels` filters
- **update_meeting**, **delete_meeting**, **export_meeting** (Markdown, plain text, SRT, or VTT)
- **rename_speaker**: rename "Speaker 2" everywhere in a meeting, or merge two speakers
- **edit_transcript_segment**: fix a transcript line (`get_meeting` with `include_segment_ids` shows the IDs)
- **list_labels**, **save_label**, **update_meeting_labels**
- **add_scratch_note**
- **add_meeting_annotation**, **list_meeting_annotations**, **resolve_meeting_annotation**, **delete_meeting_annotation**: comments, highlights, and flags pinned to a moment of a meeting
- **list_snapshots**, **list_slides**: screen snapshots, and the same as numbered slides
- **list_dictionary**, **save_dictionary_entry**, **apply_dictionary**

Results come in pages of 50 meetings or matches, or 300 transcript lines.

### Insights and follow-through

- **list_insights**, **dismiss_insights**: decisions, action items, and custom insights, across meetings or for one
- **update_action_item**: mark it done or cancelled, or change its assignee or due date
- **list_commitments**, **update_commitment**: action items someone owns, and whether later meetings show them done or slipped
- **get_daily_digest**: a day's meetings, decisions, and what's due
- **list_calendar_events**: what's on your calendar in the coming hours, with call links and agendas
- **get_meeting_brief**: who's coming to an upcoming calendar meeting, open items, and last time's decisions

### AI features

These send the transcript to an LLM, like the same buttons in the app. Each takes an optional `provider` and `model`; **list_llm_models** shows the options.

- **summarize_meeting**, **extract_insights**, **generate_slide_recap**
- **ask_meeting**: a question about one meeting
- **ask_meetings**: a question across all meetings and your knowledge base, with citations (needs the search model from Settings → Models)
- **search_knowledge**, **list_knowledge_sources**
- **enrich_notes**, **analyze_sentiment**
- **generate_audio_recap**: a spoken recap, a voice per speaker
- **list_recipes**, **create_recipe**, **update_recipe**, **run_recipe**: slash commands like `/email`

### Analytics, search index, and conversations

- **get_meeting_analytics**: talk time, turns, interruptions, engagement, and sentiment
- **get_embedding_status**, **embed_meetings**: the index **ask_meetings** searches
- **list_conversations**, **get_conversation**, **rename_conversation**: saved Chat conversations

### Settings and automations

- **get_settings**, **set_setting**: noise reduction, call detection, dictionary auto-learn, and the provider automatic summaries use
- **get_automation_catalog**: integration types, their fields and actions, and `{{placeholders}}`
- **list_automations**
- **rename_integration**: integrations are connected in Settings → Integrations, never by an agent
- **create_workflow**, **update_workflow**, **run_workflow**, **list_workflow_runs**
- **create_template**, **update_template**: summary templates, including auto-run
- **create_insight_type**, **update_insight_type**

### Deleting

**delete_meeting** removes a meeting and everything from it. **delete** removes anything else by `kind`: integration, workflow, template, insight type, recipe, label, dictionary entry, scratch note, snapshot, or conversation. Claude asks before deleting.

## Resources

Transcripts are also MCP resources at `nootle://meetings/{id}/transcript`.

## Things to ask

- *"Summarize my last three meetings."*
- *"What did the team decide about the deployment timeline?"*
- *"What action items came out of the product review? Mark the deploy one done."*
- *"Rename Speaker 2 in yesterday's standup to Priya and label it Engineering."*
- *"Set up a workflow that opens GitHub issues in acme/app for my action items."*

## Troubleshooting

- **The connector finds no meetings:** tick **Let AI connectors read this** in the meeting's Share menu, then click **Update link**.
- **Sign-in rejects the key:** copy it again from Settings → Integrations → AI connector. After **Reset key**, use the new one.
- **Nootle isn't under `/mcp`:** start a new Claude Code session. If you moved Nootle out of Applications, copy the command again so the path matches.
- **The Nootle window opens instead:** update Nootle.
- **No meetings come back:** record a meeting first.
- **Changes don't show in the app:** reopen the page.
