/**
 * Minimal stand-in for the Tauri IPC bridge, injected into the page before the
 * app boots. It answers `invoke()` calls from `window.__NOOTLE_FIXTURES__` so
 * the real React app renders against demo data in a plain browser.
 *
 * Loaded by capture.mjs via `addInitScript` — it runs in the browser, not Node.
 */
(() => {
  const fixtures = window.__NOOTLE_FIXTURES__ || {};
  const callbacks = new Map();
  const listeners = new Map(); // event name -> Set of callback ids
  let nextId = 1;

  // Live Assist keeps its cards in localStorage, per recording.
  for (const [meetingId, cards] of Object.entries(fixtures.live_assist_cards || {})) {
    const key = `live-assist-cards:${meetingId}`;
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(cards));
  }

  // Which Nootle Pro state account_status reports: ?mockPlan= on the first
  // page load, or localStorage "mock_plan". trial-active (the default, so
  // Pro features show), trial-ended, trial-signed-in (trial with a referral
  // link), pro-yearly (with referrals), or pro-lifetime.
  // ?mockConnector=1 gives the AI connector an existing key.
  // ?mockDrive=N finds N Google Drive for desktop accounts.
  const params = new URLSearchParams(location.search);
  const mockPlan = params.get("mockPlan") || localStorage.getItem("mock_plan") || "trial-active";
  const mockConnector = params.has("mockConnector")
    ? { server_url: "https://nootle.ai/mcp", key: "nk_demo_connector_key" }
    : null;

  function accountStatus() {
    const day = 86_400_000;
    const now = Date.now();
    const trialEnds = (daysFromNow) => new Date(now + daysFromNow * day).toISOString();
    const signedOut = {
      signedIn: false,
      email: null,
      plan: null,
      proUntil: null,
      referral: null,
      offline: false,
    };
    if (mockPlan === "trial-ended") {
      return { ...signedOut, pro: false, paidPro: false, source: null, trialEndsAt: trialEnds(-3), trialDays: 14, trialDaysLeft: 0 };
    }
    const paid = (interval, renewsAt, referral) => ({
      signedIn: true,
      email: "sam@example.com",
      pro: true,
      paidPro: true,
      source: "plan",
      plan: { tier: "pro", interval, status: "active", renewsAt },
      trialEndsAt: trialEnds(-55),
      trialDays: 14,
      trialDaysLeft: 0,
      proUntil: null,
      referral,
      offline: false,
    });
    if (mockPlan === "pro-lifetime") return paid("lifetime", null, null);
    if (mockPlan === "pro-yearly") {
      return paid("yearly", trialEnds(296), { code: "K7MPQ4RX", url: "https://nootle.ai/r/K7MPQ4RX", joined: 5, paid: 2, monthsEarned: 2 });
    }
    const trial = { ...signedOut, pro: true, paidPro: false, source: "trial", trialEndsAt: trialEnds(9), trialDays: 14, trialDaysLeft: 9 };
    if (mockPlan === "trial-signed-in") {
      return {
        ...trial,
        signedIn: true,
        email: "sam@example.com",
        referral: { code: "K7MPQ4RX", url: "https://nootle.ai/r/K7MPQ4RX", joined: 0, paid: 0, monthsEarned: 0 },
      };
    }
    return trial;
  }

  // ?mockShareAll=1 starts with the AI connector sharing every meeting, transcripts included.
  const driveAccounts = ["sam@nootle.ai", "sam.rivera@gmail.com"].slice(0, Number(params.get("mockDrive") || 0));
  let shareAll = { enabled: params.has("mockShareAll"), include_transcript: params.has("mockShareAll") };

  const speakerRenames = new Map(); // meeting id -> Map(from label -> to label)
  const removedPeople = new Set();
  const forgottenVoices = new Set();
  const transcripts = () => (fixtures.get_transcript ||= {});
  const transcriptOf = (meetingId) => transcripts()[meetingId] || [];

  function resolve(cmd, args) {
    if (cmd === "account_status" || cmd === "account_refresh") return accountStatus();
    if (cmd === "get_ai_connector") return mockConnector;
    if (cmd === "list_drive_folders") {
      return driveAccounts.map((account) => ({
        account,
        path: `/Users/sam/Library/CloudStorage/GoogleDrive-${account}/My Drive`,
      }));
    }
    if (cmd === "share_meeting") {
      return {
        meeting_id: args.meetingId,
        share_id: "demo",
        url: "https://nootle.ai/s/demo#key",
        include_transcript: args.includeTranscript,
        ai_access: args.aiAccess,
        updated_at: new Date().toISOString(),
      };
    }
    if (cmd === "get_ai_connector_share_all") return shareAll;
    if (cmd === "get_meeting_ai_sharing") {
      return { shares_all: shareAll.enabled, include_transcript: shareAll.include_transcript, uploaded: shareAll.enabled };
    }
    if (cmd === "set_ai_connector_share_all") {
      shareAll = args.choice;
      return null;
    }
    // Conversation messages are keyed by conversation id.
    if (cmd === "list_chat_messages") {
      const byId = fixtures.list_chat_messages || {};
      return byId[args?.conversationId] || [];
    }
    // Transcripts are keyed by meeting id; the live recording's arrive as events.
    if (cmd === "get_transcript") return transcriptOf(args?.meetingId);
    // Only speakers still unnamed in the transcript, without names already taken.
    if (cmd === "get_speaker_suggestions") {
      const labels = new Set(transcriptOf(args?.meetingId).map((s) => s.speaker_label));
      return ((fixtures.get_speaker_suggestions || {})[args?.meetingId] || [])
        .filter((s) => labels.has(s.label))
        .map((s) => ({ ...s, candidates: s.candidates.filter((c) => !labels.has(c.name)) }));
    }
    // Like the backend, later lines from a renamed speaker arrive renamed.
    if (cmd === "rename_speaker") {
      const { meetingId, from, to } = args;
      const renames = speakerRenames.get(meetingId) || new Map();
      for (const [k, v] of renames) if (v === from) renames.set(k, to);
      renames.set(from, to);
      speakerRenames.set(meetingId, renames);
      return (transcripts()[meetingId] = transcriptOf(meetingId).map((s) =>
        s.speaker_label === from ? { ...s, speaker_label: to } : s,
      ));
    }
    // Removed people leave every people list and lose their voice until restored.
    if (cmd === "list_people") return (fixtures.list_people || []).filter((p) => !removedPeople.has(p.name.toLowerCase()));
    if (cmd === "list_voice_profiles") return (fixtures.list_voice_profiles || []).filter((v) => !forgottenVoices.has(v.name.toLowerCase()));
    if (cmd === "get_person") {
      const demo = fixtures.get_person;
      return demo?.name === args.name ? demo : { name: args.name, meetings: [], action_items: [] };
    }
    if (cmd === "remove_person") {
      removedPeople.add(args.name.toLowerCase());
      forgottenVoices.add(args.name.toLowerCase());
      setTimeout(() => window.__NOOTLE_EMIT__("people-changed", null));
      return null;
    }
    if (cmd === "restore_person") {
      removedPeople.delete(args.name.toLowerCase());
      setTimeout(() => window.__NOOTLE_EMIT__("people-changed", null));
      return null;
    }
    // Workflow runs belong to one meeting; a run finishes as soon as it starts.
    if (cmd === "list_workflow_runs") return (fixtures.list_workflow_runs || []).filter((r) => r.meeting_id === args?.meetingId);
    if (cmd === "run_workflow") {
      const workflow = (fixtures.list_workflows || []).find((w) => w.id === args.workflowId);
      const run = {
        id: `wr-${nextId++}`,
        meeting_id: args.meetingId,
        workflow_id: args.workflowId,
        status: "completed",
        result_json: '{"message":"Done"}',
        error: null,
        started_at: new Date().toISOString(),
        workflow_name: workflow?.name ?? null,
      };
      fixtures.list_workflow_runs = [run, ...(fixtures.list_workflow_runs || [])];
      return run;
    }
    // Annotations are keyed by meeting id, and can be added, resolved, or deleted.
    const annotations = fixtures.list_meeting_annotations || {};
    if (cmd === "list_meeting_annotations") return annotations[args?.meetingId] || [];
    // A translation is saved once made, so the menu lists it afterwards.
    if (cmd === "translate_meeting" && fixtures.translate_meeting) {
      const done = { ...fixtures.translate_meeting, language: args.language };
      fixtures.list_meeting_translations = [
        ...(fixtures.list_meeting_translations || []).filter((t) => t.language !== args.language),
        done,
      ];
      return done;
    }
    if (cmd === "highlight_transcript") {
      const added = {
        id: `hl-${nextId++}`,
        meeting_id: args.meetingId,
        start_ms: args.startMs,
        end_ms: args.endMs,
        kind: "highlight",
        body: args.text.trim(),
        author: "You",
        by_user: true,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      fixtures.list_meeting_annotations = annotations;
      annotations[args.meetingId] = [...(annotations[args.meetingId] || []), added];
      return added;
    }
    if (cmd === "resolve_meeting_annotation" || cmd === "delete_meeting_annotation") {
      for (const [meetingId, list] of Object.entries(annotations)) {
        annotations[meetingId] =
          cmd === "delete_meeting_annotation"
            ? list.filter((a) => a.id !== args.id)
            : list.map((a) =>
                a.id === args.id ? { ...a, resolved_at: args.resolved ? new Date().toISOString() : null } : a,
              );
      }
      return null;
    }
    // Mirror the backend's title search so the palette and library filter.
    if (cmd === "list_meetings" && (args?.search || args?.includeArchived)) {
      const q = (args.search || "").toLowerCase();
      const all = [...(fixtures.list_meetings || []), ...(args.includeArchived ? fixtures.archived_meetings || [] : [])];
      return all.filter((m) => m.title.toLowerCase().includes(q));
    }
    // Today's or yesterday's digest and recap, by the date the page asks for.
    if (cmd === "get_daily_digest" || cmd === "synthesize_daily_digest") {
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return fixtures[cmd]?.[args.date === today ? "today" : "yesterday"] ?? null;
    }
    // Honour the Insights filters so counts (e.g. open action items) are real.
    if (cmd === "get_all_insights") {
      return (fixtures.get_all_insights || []).filter(
        (i) =>
          !i.dismissed_at &&
          (!args?.insightType || i.type === args.insightType) &&
          (!args?.status || i.status === args.status || i.status === null),
      );
    }
    if (cmd === "set_insights_dismissed") {
      const ids = new Set(args.ids);
      let changed = 0;
      fixtures.get_all_insights = (fixtures.get_all_insights || []).map((i) => {
        if (!ids.has(i.id) || !i.dismissed_at === !args.dismissed) return i;
        changed++;
        return { ...i, dismissed_at: args.dismissed ? new Date().toISOString() : null };
      });
      return changed;
    }
    // Commitments filtered like the backend does: by owner (or first name) and status.
    if (cmd === "list_commitments") {
      const owner = args?.owner?.toLowerCase();
      return (fixtures.list_commitments || []).filter(
        (c) =>
          (!owner || c.owner.toLowerCase() === owner || c.owner.toLowerCase().split(" ")[0] === owner) &&
          (!args?.status || c.status === args.status),
      );
    }
    if (cmd === "update_commitment") {
      const found = (fixtures.list_commitments || []).find((c) => c.id === args?.id);
      return found && { ...found, status: args.status };
    }
    if (cmd === "get_meeting_followups") {
      return (fixtures.get_meeting_followups || {})[args?.meetingId] || [];
    }
    // Each commitment is brought up once per recording, as the backend does.
    if (cmd === "live_commitment_reminders") {
      return (fixtures.live_commitment_reminders || []).filter(
        (card) => !(args?.reminded || []).includes(card.commitment_id),
      );
    }
    // Playbook topics the demo transcript covers, as indexes into the asked items.
    if (cmd === "playbook_coverage") {
      const covered = fixtures.playbook_covered || [];
      return (args?.items || []).flatMap((item, i) => (covered.includes(item) ? [i] : []));
    }
    // Note suggestions keyed by the line being written, after a model-ish pause.
    if (cmd === "suggest_note_continuation") {
      const line = (args?.before ?? "").split("\n").pop();
      const words = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim().toLowerCase();
      const found = (fixtures.note_suggestions || {})[words];
      const reply = found ? { text: found.text ?? "", bullets: found.bullets ?? [] } : null;
      return new Promise((r) => setTimeout(() => r(reply), 900));
    }
    // Only the popped-out Live Assist page (liveassist.html) sees it open.
    if (cmd === "live_assist_window_meeting") {
      return location.pathname.endsWith("/liveassist.html") ? fixtures.live_assist_window_meeting : null;
    }
    if (cmd === "open_live_assist_window" || cmd === "close_live_assist_window") {
      setTimeout(() => window.__NOOTLE_EMIT__("live-assist-window", cmd === "open_live_assist_window"));
      return null;
    }
    if (cmd === "get_custom_endpoint") {
      return (fixtures.get_custom_endpoint || {})[args?.kind] ?? null;
    }
    // Settings by key, when the demo sets any.
    if (cmd === "get_app_setting" && fixtures.app_settings) {
      return fixtures.app_settings[args?.key] ?? null;
    }
    // A live recording's input levels, wobbling like speech for the meter.
    if (cmd === "recording_status") {
      const t = Date.now() / 180;
      return {
        meeting_id: "live",
        paused: false,
        elapsed_ms: 10_000,
        mic_level: 0.03 + 0.025 * Math.sin(t),
        system_level: 0.02 + 0.015 * Math.cos(t * 1.3),
      };
    }
    // Settings are keyed by name; unlisted ones are unset.
    if (cmd === "add_meeting_label" || cmd === "remove_meeting_label") {
      const entries = (fixtures.get_all_meeting_labels || []).filter(
        (e) => !(e.meeting_id === args.meetingId && e.label.id === args.labelId),
      );
      const label = (fixtures.list_labels || []).find((l) => l.id === args.labelId);
      if (cmd === "add_meeting_label" && label) entries.push({ meeting_id: args.meetingId, label });
      fixtures.get_all_meeting_labels = entries;
      return null;
    }
    if (cmd === "get_meeting_labels" && fixtures.get_all_meeting_labels) {
      return fixtures.get_all_meeting_labels.filter((e) => e.meeting_id === args?.meetingId).map((e) => e.label);
    }
    if (cmd === "get_app_setting") {
      return (fixtures.get_app_setting || {})[args?.key] ?? null;
    }
    if (cmd in fixtures) return fixtures[cmd];
    if (!cmd.startsWith("plugin:")) {
      console.warn(`[mock-tauri] no fixture for "${cmd}" — returning null`);
    }
    return null;
  }

  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: "main" },
      currentWebview: { windowLabel: "main", label: "main" },
    },
    transformCallback(callback, once = false) {
      const id = nextId++;
      callbacks.set(id, { callback, once });
      return id;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    runCallback(id, payload) {
      const entry = callbacks.get(id);
      if (!entry) return;
      if (entry.once) callbacks.delete(id);
      entry.callback(payload);
    },
    convertFileSrc(filePath) {
      return filePath;
    },
    async invoke(cmd, args) {
      if (cmd === "plugin:event|listen") {
        const set = listeners.get(args.event) || new Set();
        set.add(args.handler);
        listeners.set(args.event, set);
        return args.handler;
      }
      if (cmd === "plugin:event|unlisten") {
        listeners.get(args.event)?.delete(args.eventId);
        return null;
      }
      return resolve(cmd, args);
    },
  };

  // The event plugin bypasses `invoke` when tearing a listener down.
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(event, eventId) {
      listeners.get(event)?.delete(eventId);
    },
  };

  /** Fires a backend event at every registered listener. */
  window.__NOOTLE_EMIT__ = (event, payload) => {
    if (event === "transcript-update") {
      payload = payload.map((s) => {
        const to = speakerRenames.get(s.meeting_id)?.get(s.speaker_label);
        return to ? { ...s, speaker_label: to } : s;
      });
      for (const s of payload) transcripts()[s.meeting_id] = [...transcriptOf(s.meeting_id), s];
    }
    for (const id of listeners.get(event) || []) {
      window.__TAURI_INTERNALS__.runCallback(id, { event, id, payload });
    }
  };
})();
