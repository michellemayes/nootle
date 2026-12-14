use nootle_app_lib::db::{
    AskFilters, Database, NewLinearTicket, NewMeeting, NewRecipe, NewSummary, NewTemplate,
    NewTranscriptSegment, TranscriptChunk, UpdateTemplate,
};

#[test]
fn test_database_initializes_tables() {
    let db = Database::new_in_memory().unwrap();
    let tables = db.list_tables().unwrap();
    assert!(tables.contains(&"meetings".to_string()));
    assert!(tables.contains(&"transcripts".to_string()));
    assert!(tables.contains(&"summaries".to_string()));
    assert!(tables.contains(&"labels".to_string()));
    assert!(tables.contains(&"templates".to_string()));
    assert!(tables.contains(&"recipes".to_string()));
}

#[test]
fn test_create_and_get_meeting() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Daily Standup".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();

    assert_eq!(meeting.title, "Daily Standup");
    assert_eq!(meeting.status, "recording");

    let fetched = db.get_meeting(&meeting.id).unwrap();
    assert_eq!(fetched.title, "Daily Standup");
}

#[test]
fn test_list_meetings() {
    let db = Database::new_in_memory().unwrap();
    db.create_meeting(NewMeeting {
        title: "Meeting 1".to_string(),
        calendar_event_id: None,
        template_id: None,
    })
    .unwrap();
    db.create_meeting(NewMeeting {
        title: "Meeting 2".to_string(),
        calendar_event_id: None,
        template_id: None,
    })
    .unwrap();

    let meetings = db.list_meetings(None, false, &Default::default()).unwrap();
    assert_eq!(meetings.len(), 2);
}

#[test]
fn test_update_meeting_status() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();

    db.update_meeting_status(&meeting.id, "summarized").unwrap();
    let updated = db.get_meeting(&meeting.id).unwrap();
    assert_eq!(updated.status, "summarized");
}

#[test]
fn test_finalize_meeting() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Finalize Test".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();

    assert!(meeting.end_time.is_none());
    assert!(meeting.audio_path.is_none());

    db.finalize_meeting(
        &meeting.id,
        "2026-02-25T12:00:00Z",
        Some("/path/to/audio.wav"),
        "transcribing",
    )
    .unwrap();

    let updated = db.get_meeting(&meeting.id).unwrap();
    assert_eq!(updated.end_time, Some("2026-02-25T12:00:00Z".to_string()));
    assert_eq!(updated.audio_path, Some("/path/to/audio.wav".to_string()));
    assert_eq!(updated.status, "transcribing");
}

#[test]
fn test_delete_meeting() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "To Delete".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();

    db.delete_meeting(&meeting.id).unwrap();
    let result = db.get_meeting(&meeting.id);
    assert!(result.is_err());
}

#[test]
fn test_create_and_list_labels() {
    let db = Database::new_in_memory().unwrap();
    db.create_label("Standup", "#22c55e", Some("\u{1F7E2}"))
        .unwrap();
    db.create_label("1:1", "#3B82F6", None).unwrap();
    let labels = db.list_labels().unwrap();
    assert_eq!(labels.len(), 2);
    assert_eq!(labels[0].name, "1:1"); // alphabetical
}

#[test]
fn test_transcript_segments() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    db.create_transcript_segment(NewTranscriptSegment {
        meeting_id: meeting.id.clone(),
        speaker_label: "Speaker 1".into(),
        text: "Hello everyone".into(),
        start_ms: 0,
        end_ms: 2000,
        confidence: 0.95,
    })
    .unwrap();
    db.create_transcript_segment(NewTranscriptSegment {
        meeting_id: meeting.id.clone(),
        speaker_label: "Speaker 2".into(),
        text: "Hi there".into(),
        start_ms: 2000,
        end_ms: 3500,
        confidence: 0.92,
    })
    .unwrap();
    let segments = db.get_transcript(&meeting.id).unwrap();
    assert_eq!(segments.len(), 2);
    assert_eq!(segments[0].text, "Hello everyone");
}

#[test]
fn test_rename_speaker() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    for (speaker, start_ms) in [("Speaker 1", 0), ("Speaker 2", 2000), ("Speaker 1", 4000)] {
        db.create_transcript_segment(NewTranscriptSegment {
            meeting_id: meeting.id.clone(),
            speaker_label: speaker.into(),
            text: "Hello".into(),
            start_ms,
            end_ms: start_ms + 2000,
            confidence: 0.9,
        })
        .unwrap();
    }

    assert_eq!(
        db.rename_speaker(&meeting.id, "Speaker 1", "Alice")
            .unwrap(),
        2
    );
    // Renaming onto an existing name merges speakers split by diarization.
    assert_eq!(
        db.rename_speaker(&meeting.id, "Speaker 2", "Alice")
            .unwrap(),
        1
    );
    let labels: Vec<_> = db
        .get_transcript(&meeting.id)
        .unwrap()
        .into_iter()
        .map(|s| s.speaker_label)
        .collect();
    assert_eq!(labels, ["Alice", "Alice", "Alice"]);
}

#[test]
fn test_rename_speaker_applies_to_lines_still_being_transcribed() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Live".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let line = |speaker: &str, start_ms: i64| NewTranscriptSegment {
        meeting_id: meeting.id.clone(),
        speaker_label: speaker.into(),
        text: "Hello".into(),
        start_ms,
        end_ms: start_ms + 1000,
        confidence: 0.9,
    };
    db.create_transcript_segments(vec![line("Speaker 1", 0), line("You", 1000)])
        .unwrap();
    db.rename_speaker(&meeting.id, "Speaker 1", "Ana").unwrap();
    db.rename_speaker(&meeting.id, "You", "Michelle").unwrap();
    db.rename_speaker(&meeting.id, "Ana", "Anna").unwrap();

    let stored = db
        .create_transcript_segments(vec![
            line("Speaker 1", 2000),
            line("You", 3000),
            line("Speaker 2", 4000),
        ])
        .unwrap();
    let labels: Vec<_> = stored.iter().map(|s| s.speaker_label.as_str()).collect();
    assert_eq!(labels, ["Anna", "Michelle", "Speaker 2"]);
    let labels: Vec<_> = db
        .get_transcript(&meeting.id)
        .unwrap()
        .into_iter()
        .map(|s| s.speaker_label)
        .collect();
    assert_eq!(
        labels,
        ["Anna", "Michelle", "Anna", "Michelle", "Speaker 2"]
    );

    // Renaming back undoes it, and a fresh transcript starts over.
    db.rename_speaker(&meeting.id, "Michelle", "You").unwrap();
    assert_eq!(
        db.create_transcript_segment(line("You", 5000))
            .unwrap()
            .speaker_label,
        "You"
    );
    db.delete_transcript(&meeting.id).unwrap();
    assert_eq!(
        db.create_transcript_segment(line("Speaker 1", 0))
            .unwrap()
            .speaker_label,
        "Speaker 1"
    );
}

#[test]
fn test_summaries() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    db.create_summary(NewSummary {
        meeting_id: meeting.id.clone(),
        template_id: None,
        provider: "openai".into(),
        model: "gpt-4o".into(),
        content: "Key points...".into(),
    })
    .unwrap();
    let sums = db.get_summaries_for_meeting(&meeting.id).unwrap();
    assert_eq!(sums.len(), 1);
    assert_eq!(sums[0].provider, "openai");
}

#[test]
fn test_create_and_list_linear_tickets() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Linear Sync".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let summary = db
        .create_summary(NewSummary {
            meeting_id: meeting.id.clone(),
            template_id: None,
            provider: "openai".into(),
            model: "gpt-4o".into(),
            content: "Action items for ticket creation".into(),
        })
        .unwrap();

    let created = db
        .create_linear_ticket(NewLinearTicket {
            summary_id: &summary.id,
            meeting_id: &meeting.id,
            linear_issue_id: "issue_123",
            linear_issue_url: "https://linear.app/nootle/issue/NOOTLE-123/example",
            linear_identifier: "NOOTLE-123",
            title: "Follow up on action items",
            team_id: "team_abc",
            project_id: Some("project_xyz"),
        })
        .unwrap();

    assert_eq!(created.summary_id, summary.id);
    assert_eq!(created.meeting_id, meeting.id);
    assert_eq!(created.linear_identifier, "NOOTLE-123");
    assert_eq!(created.project_id, Some("project_xyz".to_string()));

    let tickets = db.get_linear_tickets(&meeting.id).unwrap();
    assert_eq!(tickets.len(), 1);
    assert_eq!(tickets[0].id, created.id);
    assert_eq!(tickets[0].title, "Follow up on action items");
}

#[test]
fn test_update_workflow_can_change_integration_id() {
    let db = Database::new_in_memory().unwrap();
    let slack = db
        .create_integration("slack", "Slack", r#"{"bot_token":"xoxb-test"}"#)
        .unwrap();
    let github = db
        .create_integration("github", "GitHub", r#"{"token":"ghp_test"}"#)
        .unwrap();

    let workflow = db
        .create_workflow(
            "Post summary",
            Some("Send summary to Slack"),
            Some("💬"),
            &slack.id,
            "post_summary",
            "{\"channel\":\"#general\"}",
        )
        .unwrap();

    let updated = db
        .update_workflow(
            &workflow.id,
            "Create issues",
            Some("Turn action items into GitHub issues"),
            Some("🐙"),
            &github.id,
            "create_issues",
            r#"{"repo":"owner/repo"}"#,
            true,
        )
        .unwrap();

    assert_eq!(updated.integration_id, github.id);
    assert_eq!(updated.action_type, "create_issues");
    assert_eq!(updated.config_json, r#"{"repo":"owner/repo"}"#);
}

#[test]
fn test_search_transcripts() {
    let db = Database::new_in_memory().unwrap();
    let m1 = db
        .create_meeting(NewMeeting {
            title: "Sprint Review".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    db.create_transcript_segment(NewTranscriptSegment {
        meeting_id: m1.id.clone(),
        speaker_label: "Alice".into(),
        text: "We shipped the authentication feature".into(),
        start_ms: 0,
        end_ms: 3000,
        confidence: 0.95,
    })
    .unwrap();
    db.create_transcript_segment(NewTranscriptSegment {
        meeting_id: m1.id.clone(),
        speaker_label: "Bob".into(),
        text: "The database migration is complete".into(),
        start_ms: 3000,
        end_ms: 6000,
        confidence: 0.90,
    })
    .unwrap();
    let results = db
        .search_transcripts("authentication", &Default::default())
        .unwrap();
    assert_eq!(results.len(), 1);
    assert!(results[0].text.contains("authentication"));
    assert_eq!(results[0].meeting_title, "Sprint Review");
}

#[test]
fn test_templates_crud() {
    let db = Database::new_in_memory().unwrap();
    // The DB seeds 12 built-in templates on init
    let initial_templates = db.list_templates().unwrap();
    assert_eq!(initial_templates.len(), 12);
    assert!(initial_templates.iter().all(|t| t.is_builtin));

    let custom = db
        .create_template(NewTemplate {
            name: "Standup".into(),
            description: "Quick daily sync".into(),
            sections: r#"["Blockers","Updates"]"#.into(),
            auto_apply_rules: "{}".into(),
            prompt: "Summarize the standup.".into(),
            is_favorite: false,
            is_auto_run: false,
        })
        .unwrap();
    assert_eq!(custom.name, "Standup");
    assert_eq!(custom.description, "Quick daily sync");
    assert_eq!(custom.prompt, "Summarize the standup.");
    assert!(!custom.is_builtin);

    let templates = db.list_templates().unwrap();
    assert_eq!(templates.len(), initial_templates.len() + 1);

    let updated = db
        .update_template(&UpdateTemplate {
            id: custom.id.clone(),
            name: "Daily Sync".to_string(),
            description: "Updated description".to_string(),
            sections: r#"["Blockers","Updates","Next Steps"]"#.to_string(),
            auto_apply_rules: "{}".to_string(),
            prompt: "Updated prompt.".to_string(),
            is_favorite: true,
            is_auto_run: false,
        })
        .unwrap();
    assert_eq!(updated.name, "Daily Sync");
    assert_eq!(updated.description, "Updated description");
    assert_eq!(updated.prompt, "Updated prompt.");

    db.delete_template(&custom.id).unwrap();
    let templates = db.list_templates().unwrap();
    assert_eq!(templates.len(), initial_templates.len());
}

#[test]
fn test_builtin_templates_have_prompts() {
    let db = Database::new_in_memory().unwrap();
    let templates = db.list_templates().unwrap();
    for t in &templates {
        assert!(t.is_builtin);
        assert!(
            !t.prompt.is_empty(),
            "Template '{}' should have a prompt",
            t.name
        );
        assert!(
            !t.description.is_empty(),
            "Template '{}' should have a description",
            t.name
        );
    }
}

#[test]
fn test_meeting_with_template_id() {
    let db = Database::new_in_memory().unwrap();
    let templates = db.list_templates().unwrap();
    let template_id = templates[0].id.clone();

    let meeting = db
        .create_meeting(NewMeeting {
            title: "Templated Meeting".into(),
            calendar_event_id: None,
            template_id: Some(template_id.clone()),
        })
        .unwrap();
    assert_eq!(meeting.template_id, Some(template_id.clone()));

    let fetched = db.get_meeting(&meeting.id).unwrap();
    assert_eq!(fetched.template_id, Some(template_id));
}

#[test]
fn test_create_and_list_labels_via_crud() {
    let db = Database::new_in_memory().unwrap();
    let label = db.create_label("Engineering", "#4EEABB", None).unwrap();
    assert_eq!(label.name, "Engineering");
    assert_eq!(label.color, "#4EEABB");
    let labels = db.list_labels().unwrap();
    assert_eq!(labels.len(), 1);
}

#[test]
fn test_update_label() {
    let db = Database::new_in_memory().unwrap();
    let label = db.create_label("Engineering", "#4EEABB", None).unwrap();
    let updated = db.update_label(&label.id, "Eng", "#C084FC", None).unwrap();
    assert_eq!(updated.name, "Eng");
    assert_eq!(updated.color, "#C084FC");
}

#[test]
fn test_duplicate_label_name_errors() {
    let db = Database::new_in_memory().unwrap();
    db.create_label("1:1", "#4EEABB", None).unwrap();
    let err = db.create_label("1:1", "#C084FC", None).unwrap_err();
    assert_eq!(err.to_string(), "A label named \"1:1\" already exists");

    let other = db.create_label("Standup", "#C084FC", None).unwrap();
    let err = db
        .update_label(&other.id, "1:1", "#C084FC", None)
        .unwrap_err();
    assert_eq!(err.to_string(), "A label named \"1:1\" already exists");
}

#[test]
fn test_delete_label() {
    let db = Database::new_in_memory().unwrap();
    let label = db.create_label("Engineering", "#4EEABB", None).unwrap();
    db.delete_label(&label.id).unwrap();
    let labels = db.list_labels().unwrap();
    assert_eq!(labels.len(), 0);
}

#[test]
fn test_meeting_labels() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let label1 = db.create_label("Engineering", "#4EEABB", None).unwrap();
    let label2 = db.create_label("Sprint 42", "#C084FC", None).unwrap();

    db.add_meeting_label(&meeting.id, &label1.id).unwrap();
    db.add_meeting_label(&meeting.id, &label2.id).unwrap();

    let labels = db.get_meeting_labels(&meeting.id).unwrap();
    assert_eq!(labels.len(), 2);

    db.remove_meeting_label(&meeting.id, &label1.id).unwrap();
    let labels = db.get_meeting_labels(&meeting.id).unwrap();
    assert_eq!(labels.len(), 1);
    assert_eq!(labels[0].name, "Sprint 42");
}

#[test]
fn test_get_all_meeting_labels() {
    let db = Database::new_in_memory().unwrap();
    let m1 = db
        .create_meeting(NewMeeting {
            title: "Meeting 1".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let m2 = db
        .create_meeting(NewMeeting {
            title: "Meeting 2".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let label = db.create_label("Shared", "#3B82F6", None).unwrap();
    db.add_meeting_label(&m1.id, &label.id).unwrap();
    db.add_meeting_label(&m2.id, &label.id).unwrap();

    let all = db.get_all_meeting_labels().unwrap();
    assert_eq!(all.len(), 2);
}

#[test]
fn test_scratch_notes() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Test".into(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();

    let note = db
        .add_scratch_note(&meeting.id, "Important pricing discussion", 323000)
        .unwrap();
    assert_eq!(note.content, "Important pricing discussion");
    assert_eq!(note.timestamp_ms, 323000);

    let notes = db.get_scratch_notes(&meeting.id).unwrap();
    assert_eq!(notes.len(), 1);

    db.delete_scratch_note(&note.id).unwrap();
    let notes = db.get_scratch_notes(&meeting.id).unwrap();
    assert_eq!(notes.len(), 0);
}

#[test]
fn test_recipe_crud() {
    let db = Database::new_in_memory().unwrap();

    // Should have 5 built-in recipes from seed
    let recipes = db.list_recipes().unwrap();
    assert_eq!(recipes.len(), 5);
    assert!(recipes.iter().all(|r| r.is_builtin));

    let recipe = db
        .create_recipe(NewRecipe {
            name: "Custom".into(),
            description: "Test recipe".into(),
            slash_command: "custom".into(),
            prompt_template: "Do something with {{transcript}}".into(),
            output_format: "markdown".into(),
        })
        .unwrap();
    assert_eq!(recipe.slash_command, "custom");
    assert!(!recipe.is_builtin);

    let found = db.get_recipe_by_command("custom").unwrap();
    assert_eq!(found.id, recipe.id);

    let recipes = db.list_recipes().unwrap();
    assert_eq!(recipes.len(), 6);

    let updated = db
        .update_recipe(
            &recipe.id,
            "Custom Updated",
            "Updated description",
            "custom-v2",
            "New template {{transcript}}",
            "markdown",
        )
        .unwrap();
    assert_eq!(updated.name, "Custom Updated");
    assert_eq!(updated.slash_command, "custom-v2");

    db.delete_recipe(&recipe.id).unwrap();
    let recipes = db.list_recipes().unwrap();
    assert_eq!(recipes.len(), 5);
}

#[test]
fn test_delete_template_in_use_by_meeting() {
    let db = Database::new_in_memory().unwrap();
    let template = db
        .create_template(NewTemplate {
            name: "Retro".into(),
            description: String::new(),
            sections: "[]".into(),
            auto_apply_rules: "{}".into(),
            prompt: "Summarize the retro.".into(),
            is_favorite: false,
            is_auto_run: false,
        })
        .unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Sprint retro".to_string(),
            calendar_event_id: None,
            template_id: Some(template.id.clone()),
        })
        .unwrap();

    db.delete_template(&template.id).unwrap();

    assert!(db.get_template(&template.id).is_err());
    assert_eq!(db.get_meeting(&meeting.id).unwrap().template_id, None);
}

#[test]
fn test_similar_chunks_date_to_includes_whole_day() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Planning".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let day = &db.get_meeting(&meeting.id).unwrap().start_time[..10];
    db.insert_chunk(&TranscriptChunk {
        id: "c1".to_string(),
        meeting_id: meeting.id.clone(),
        chunk_index: 0,
        text: "roadmap".to_string(),
        start_ms: 0,
        end_ms: 1000,
        speaker_labels: "[]".to_string(),
    })
    .unwrap();
    let embedding = vec![0.1f32; 384];
    db.insert_chunk_embedding("c1", &embedding).unwrap();

    let hits = db
        .search_similar_chunks(
            &embedding,
            5,
            &AskFilters {
                date_from: Some(day.to_string()),
                date_to: Some(day.to_string()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(hits.len(), 1, "a meeting on the end date must match");
}

#[test]
fn test_rename_speaker_drops_stale_search_chunks() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "1:1".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    db.create_transcript_segment(NewTranscriptSegment {
        meeting_id: meeting.id.clone(),
        speaker_label: "Speaker 1".to_string(),
        text: "Hello".to_string(),
        start_ms: 0,
        end_ms: 1000,
        confidence: 0.9,
    })
    .unwrap();
    let chunk = TranscriptChunk {
        id: "c1".to_string(),
        meeting_id: meeting.id.clone(),
        chunk_index: 0,
        text: "Speaker 1: Hello".to_string(),
        start_ms: 0,
        end_ms: 1000,
        speaker_labels: r#"["Speaker 1"]"#.to_string(),
    };
    db.insert_embedded_chunks(&[(chunk, vec![0.1f32; 384])])
        .unwrap();
    assert!(db.has_meeting_chunks(&meeting.id).unwrap());

    assert_eq!(
        db.rename_speaker(&meeting.id, "Speaker 1", "Ana").unwrap(),
        1
    );
    assert!(!db.has_meeting_chunks(&meeting.id).unwrap());
}

#[test]
fn test_hybrid_search_finds_exact_terms_the_vectors_miss() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Infra sync".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    let chunk = |id: &str, text: &str| TranscriptChunk {
        id: id.to_string(),
        meeting_id: meeting.id.clone(),
        chunk_index: 0,
        text: text.to_string(),
        start_ms: 0,
        end_ms: 1000,
        speaker_labels: "[]".to_string(),
    };
    let query = vec![1.0f32; 384];
    let mut far = vec![-1.0f32; 384];
    far[0] = 1.0;
    db.insert_embedded_chunks(&[
        (
            chunk("close", "We talked about the weather."),
            query.clone(),
        ),
        (
            chunk("exact", "Ticket NOO-482 blocks the Kubernetes upgrade."),
            far,
        ),
    ])
    .unwrap();

    let keyword_hits = db
        .search_chunks_by_keywords("What's blocking NOO-482?", 5, &AskFilters::default())
        .unwrap();
    assert_eq!(keyword_hits[0].chunk_id, "exact");

    let filters = nootle_app_lib::ops::AskFilters::default();
    let hits =
        nootle_app_lib::ops::hybrid_search(&db, &query, "What's blocking NOO-482?", &filters, 2)
            .unwrap();
    let ids: Vec<&str> = hits.iter().map(|h| h.chunk_id.as_str()).collect();
    assert_eq!(ids[0], "exact", "a passage both indexes rank first wins");
    assert!(ids.contains(&"close"));
}

#[test]
fn test_keyword_search_ignores_fts_syntax_in_questions() {
    let db = Database::new_in_memory().unwrap();
    for q in ["\"unbalanced", "NEAR(", "*", "a OR", "?!"] {
        assert!(
            db.search_chunks_by_keywords(q, 5, &AskFilters::default())
                .is_ok(),
            "{q}"
        );
    }
}

#[test]
fn test_deleting_a_meeting_removes_its_keyword_index() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Gone".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    db.insert_embedded_chunks(&[(
        TranscriptChunk {
            id: "c1".to_string(),
            meeting_id: meeting.id.clone(),
            chunk_index: 0,
            text: "zebra".to_string(),
            start_ms: 0,
            end_ms: 1,
            speaker_labels: "[]".to_string(),
        },
        vec![0.1f32; 384],
    )])
    .unwrap();
    db.delete_meeting_chunks(&meeting.id).unwrap();
    assert!(db
        .search_chunks_by_keywords("zebra", 5, &AskFilters::default())
        .unwrap()
        .is_empty());
}

#[test]
fn test_reopening_a_database_does_not_rerun_migrations() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("nootle.db");
    let path = path.to_str().unwrap();
    let meeting_id = {
        let db = Database::new(path).unwrap();
        let meeting = db
            .create_meeting(NewMeeting {
                title: "Kept".to_string(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        db.insert_embedded_chunks(&[(
            TranscriptChunk {
                id: "c1".to_string(),
                meeting_id: meeting.id.clone(),
                chunk_index: 0,
                text: "indexed after the tokenizer fix".to_string(),
                start_ms: 0,
                end_ms: 1,
                speaker_labels: "[]".to_string(),
            },
            vec![0.1f32; 384],
        )])
        .unwrap();
        meeting.id
    };
    let db = Database::new(path).unwrap();
    assert!(
        db.has_meeting_chunks(&meeting_id).unwrap(),
        "the one-time re-index migration must not wipe a fresh index"
    );
}

#[test]
fn test_consent_is_noted_once() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Call".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    assert_eq!(db.consent_noted_at(&meeting.id).unwrap(), None);
    let first = db.note_consent(&meeting.id).unwrap();
    assert_eq!(
        db.note_consent(&meeting.id).unwrap(),
        first,
        "the first time is kept"
    );
    assert_eq!(db.consent_noted_at(&meeting.id).unwrap(), Some(first));
}

#[test]
fn test_people_are_named_speakers_across_meetings() {
    let db = Database::new_in_memory().unwrap();
    for (title, speakers) in [("One", ["Priya", "Speaker 2"]), ("Two", ["Priya", "You"])] {
        let meeting = db
            .create_meeting(NewMeeting {
                title: title.to_string(),
                calendar_event_id: None,
                template_id: None,
            })
            .unwrap();
        for (i, speaker) in speakers.iter().enumerate() {
            db.create_transcript_segment(NewTranscriptSegment {
                meeting_id: meeting.id.clone(),
                speaker_label: speaker.to_string(),
                text: "hi".to_string(),
                start_ms: i as i64 * 1000,
                end_ms: i as i64 * 1000 + 1000,
                confidence: 1.0,
            })
            .unwrap();
        }
    }
    let people = db.list_people().unwrap();
    assert_eq!(people.len(), 1, "You and Speaker N aren't people");
    assert_eq!(people[0].name, "Priya");
    assert_eq!(people[0].meeting_count, 2);
    assert_eq!(people[0].talk_time_ms, 2000);
    assert_eq!(db.meetings_with("Priya").unwrap().len(), 2);
}

#[test]
fn test_removed_people_leave_people_lists_until_named_again() {
    let db = Database::new_in_memory().unwrap();
    let meeting = db
        .create_meeting(NewMeeting {
            title: "Sync".to_string(),
            calendar_event_id: None,
            template_id: None,
        })
        .unwrap();
    for (i, speaker) in ["Priya", "Speaker 2"].iter().enumerate() {
        db.create_transcript_segment(NewTranscriptSegment {
            meeting_id: meeting.id.clone(),
            speaker_label: speaker.to_string(),
            text: "hi".to_string(),
            start_ms: i as i64 * 1000,
            end_ms: i as i64 * 1000 + 1000,
            confidence: 1.0,
        })
        .unwrap();
    }
    db.save_voice_profile("Priya", &[1.0, 0.0], 1).unwrap();

    db.remove_person("priya").unwrap();
    assert!(db.list_people().unwrap().is_empty());
    assert!(db
        .meeting_speakers()
        .unwrap()
        .iter()
        .all(|(_, s)| s != "Priya"));
    assert!(
        db.list_voice_profiles().unwrap().is_empty(),
        "their voice is forgotten"
    );
    assert_eq!(
        db.get_transcript(&meeting.id).unwrap()[0].speaker_label,
        "Priya"
    );

    db.restore_person("Priya").unwrap();
    assert_eq!(db.list_people().unwrap().len(), 1);

    db.remove_person("Priya").unwrap();
    db.rename_speaker(&meeting.id, "Speaker 2", "Priya")
        .unwrap();
    assert_eq!(
        db.list_people().unwrap()[0].name,
        "Priya",
        "naming them again brings them back"
    );
}
