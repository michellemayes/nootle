use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Serialize, Deserialize)]
pub struct WorkflowContext {
    pub meeting_title: String,
    pub meeting_date: String,
    pub summary: Option<String>,
    /// Summary from the workflow's configured `template_id`, generated on the
    /// fly if it didn't exist yet. None when the workflow has no source
    /// template configured. Exposed to templates as `{{template_summary}}`.
    pub template_summary: Option<String>,
    pub action_items: Vec<ActionItemContext>,
    /// Who the calendar event invited, by name or email.
    #[serde(default)]
    pub attendees: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ActionItemContext {
    pub content: String,
    pub assignee: Option<String>,
    pub due_date: Option<String>,
    /// AI-extracted surrounding context from the transcript. Used to enrich
    /// issue descriptions when pushing to Linear/GitHub/Asana.
    pub context: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WorkflowResult {
    pub message: String,
    pub output: Option<String>,
}

pub async fn execute_workflow(
    db: &crate::db::Database,
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> std::result::Result<WorkflowResult, String> {
    match integration.integration_type.as_str() {
        "email" => execute_email(workflow, context),
        "slack" => execute_slack(workflow, integration, context).await,
        "notion" => execute_wiki(Wiki::Notion, db, workflow, integration, context).await,
        "confluence" => execute_wiki(Wiki::Confluence, db, workflow, integration, context).await,
        "github" => {
            execute_github(workflow, integration, context, llm, llm_provider, llm_model).await
        }
        "linear" => {
            execute_linear(
                db,
                workflow,
                integration,
                context,
                llm,
                llm_provider,
                llm_model,
            )
            .await
        }
        "asana" => {
            execute_asana(workflow, integration, context, llm, llm_provider, llm_model).await
        }
        "jira" => execute_jira(workflow, integration, context, llm, llm_provider, llm_model).await,
        "greenhouse" => {
            let (creds, config) = parse_creds_and_config(integration, workflow)?;
            GreenhouseApi::from_creds(&creds)?
                .log_notes(
                    &context.attendees,
                    &context.meeting_title,
                    &render_default_summary_body(context),
                    &note_visibility(&config)?,
                )
                .await
        }
        "obsidian" => execute_obsidian(workflow, integration, context).await,
        "hubspot" | "salesforce" => {
            let crm = if integration.integration_type == "hubspot" {
                Crm::HubSpot
            } else {
                Crm::Salesforce
            };
            crm.log(
                integration,
                &context.attendees,
                &context.meeting_title,
                &context.meeting_date,
                &render_default_summary_body(context),
            )
            .await
        }
        other => Err(format!("Unknown integration type: {other}")),
    }
}

/// Runs `workflow_id` against `meeting_id` and records the attempt as a
/// workflow run. The returned run is `completed` or `failed`; `Err` means the
/// run couldn't be started or recorded at all.
pub async fn run_workflow_for_meeting(
    db: &crate::db::Database,
    llm: &crate::llm::LlmRegistry,
    meeting_id: &str,
    workflow_id: &str,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> crate::error::Result<crate::db::WorkflowRun> {
    crate::llm::ensure_may_send_to_integrations(db).map_err(crate::error::NootleError::Other)?;
    let workflow = db.get_workflow(workflow_id)?;
    let integration = db.get_integration(&workflow.integration_id)?;
    let meeting = db.get_meeting(meeting_id)?;

    let summaries = db.get_summaries_for_meeting(meeting_id)?;
    let summary_text = summaries.first().map(|s| s.content.clone());

    // If the workflow has a source template configured, use that template's
    // summary. Auto-generate one if it doesn't exist yet (requires LLM).
    let workflow_config: serde_json::Value =
        serde_json::from_str(&workflow.config_json).unwrap_or_else(|_| serde_json::json!({}));
    let configured_template_id = workflow_config
        .get("template_id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty());

    let template_summary = if let Some(template_id) = configured_template_id {
        match summaries
            .iter()
            .find(|s| s.template_id.as_deref() == Some(template_id))
        {
            Some(existing) => Some(existing.content.clone()),
            None => match (llm_provider, llm_model) {
                (Some(provider), Some(model)) => crate::summarization::summarize_meeting(
                    db,
                    llm,
                    meeting_id,
                    template_id,
                    provider,
                    model,
                )
                .await
                .ok()
                .map(|s| s.content),
                _ => None,
            },
        }
    } else {
        None
    };

    let insights = db.get_insights_for_meeting(meeting_id)?;
    let action_items: Vec<ActionItemContext> = insights
        .iter()
        .filter(|i| i.insight_type == "action_item")
        .map(|i| ActionItemContext {
            content: i.content.clone(),
            assignee: i.assignee.clone(),
            due_date: i.due_date.clone(),
            context: i.context.clone(),
        })
        .collect();

    let context = WorkflowContext {
        meeting_title: meeting.title.clone(),
        meeting_date: meeting.start_time.clone(),
        summary: summary_text,
        template_summary,
        action_items,
        attendees: meeting_attendees(db, meeting_id)?,
    };

    let run = db.create_workflow_run(meeting_id, workflow_id)?;

    db.update_workflow_run_status(&run.id, "running", None, None)?;

    match execute_workflow(
        db,
        &workflow,
        &integration,
        &context,
        Some(llm),
        llm_provider,
        llm_model,
    )
    .await
    {
        Ok(result) => {
            let result_json = serde_json::to_string(&result).unwrap_or_default();
            db.update_workflow_run_status(&run.id, "completed", Some(&result_json), None)?;
        }
        Err(e) => {
            db.update_workflow_run_status(&run.id, "failed", None, Some(&e))?;
        }
    }

    db.get_workflow_run(&run.id)
}

/// Render an issue description for a single action item. If the workflow's
/// config has a `description_prompt` and an LLM is available, ask the LLM to
/// compose the description from the user's instructions plus all available
/// context. Otherwise fall back to a plain template that already includes the
/// AI-extracted insight context if present.
async fn render_issue_description(
    config: &serde_json::Value,
    context: &WorkflowContext,
    item: &ActionItemContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> String {
    let user_prompt = config
        .get("description_prompt")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let (Some(user_prompt), Some(llm), Some(provider), Some(model)) =
        (user_prompt, llm, llm_provider, llm_model)
    {
        if let Some(provider_impl) = llm.get_provider(provider) {
            let summary = context
                .summary
                .as_deref()
                .unwrap_or("(no summary available)");
            let item_context = item.context.as_deref().unwrap_or("");
            let assignee = item.assignee.as_deref().unwrap_or("(unassigned)");
            let due = item.due_date.as_deref().unwrap_or("(no due date)");
            let user_message = format!(
                "Meeting: {title} ({date})\n\nMeeting summary:\n{summary}\n\nAction item: {content}\nAssignee: {assignee}\nDue: {due}\nContext from transcript: {item_context}",
                title = context.meeting_title,
                date = context.meeting_date,
                summary = summary,
                content = item.content,
            );
            let messages = crate::ops::prompt(format!(
                        "You compose issue descriptions for tickets created from meeting action items. Follow the user's instructions and stay grounded in the supplied context — do not invent facts. Output the description as Markdown, no preamble.\n\nUser instructions:\n{user_prompt}"
                    ), user_message);
            if let Ok(response) = provider_impl.chat(messages, model).await {
                let trimmed = response.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
        }
    }

    let mut parts = vec![format!(
        "From meeting: **{}** ({})",
        context.meeting_title, context.meeting_date,
    )];
    parts.push(format!("Action item: {}", item.content));
    if let Some(ctx) = item.context.as_deref().filter(|s| !s.is_empty()) {
        parts.push(format!("Context: {ctx}"));
    }
    if let Some(assignee) = item.assignee.as_deref() {
        parts.push(format!("Assignee: {assignee}"));
    }
    if let Some(due) = item.due_date.as_deref() {
        parts.push(format!("Due: {due}"));
    }
    parts.join("\n\n")
}

pub(crate) fn parse_creds(
    integration: &crate::db::Integration,
) -> std::result::Result<serde_json::Value, String> {
    serde_json::from_str(&integration.credentials_json)
        .map_err(|e| format!("Invalid credentials: {e}"))
}

fn parse_config(workflow: &crate::db::Workflow) -> std::result::Result<serde_json::Value, String> {
    serde_json::from_str(&workflow.config_json).map_err(|e| format!("Invalid config: {e}"))
}

fn parse_creds_and_config(
    integration: &crate::db::Integration,
    workflow: &crate::db::Workflow,
) -> std::result::Result<(serde_json::Value, serde_json::Value), String> {
    Ok((parse_creds(integration)?, parse_config(workflow)?))
}

/// A string field of `json`, trimmed, when it isn't blank.
fn text_field(json: &serde_json::Value, key: &str) -> Option<String> {
    json[key]
        .as_str()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
}

/// A required credential, trimmed, or an error naming it by `label`.
fn required_cred(
    creds: &serde_json::Value,
    key: &str,
    label: &str,
    service: &str,
) -> std::result::Result<String, String> {
    text_field(creds, key).ok_or(format!("Missing {label} in {service} credentials"))
}

/// A site's URL, given with or without its scheme, without a trailing slash.
fn site_url(site: String) -> String {
    let url = if site.contains("://") {
        site
    } else {
        format!("https://{site}")
    };
    url.trim_end_matches('/').to_string()
}

fn no_action_items_error() -> String {
    "No action items found for this meeting. Generate a summary on the Summaries tab and run insight extraction first — the workflow needs action items to push.".to_string()
}

pub(crate) fn looks_like_uuid(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    bytes.iter().enumerate().all(|(i, &b)| match i {
        8 | 13 | 18 | 23 => b == b'-',
        _ => b.is_ascii_hexdigit(),
    })
}

/// Placeholders `render_template` substitutes.
pub const PLACEHOLDERS: &[&str] = &[
    "{{title}}",
    "{{date}}",
    "{{summary}}",
    "{{template_summary}}",
    "{{action_items}}",
];

/// A line of the Markdown that pages are written in: the headings, bullet
/// lists and paragraphs that both wikis can show.
enum MarkdownLine<'a> {
    Heading(usize, &'a str),
    Bullet(&'a str),
    Text(&'a str),
}

fn markdown_lines(markdown: &str) -> impl Iterator<Item = MarkdownLine<'_>> {
    markdown
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(markdown_line)
}

fn markdown_line(line: &str) -> MarkdownLine<'_> {
    if let Some(item) = line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")) {
        MarkdownLine::Bullet(item)
    } else {
        match line.split_once(' ') {
            Some((hashes, text))
                if (1..=6).contains(&hashes.len()) && hashes.chars().all(|c| c == '#') =>
            {
                MarkdownLine::Heading(hashes.len(), text)
            }
            _ => MarkdownLine::Text(line),
        }
    }
}

/// How many child blocks Notion takes in one create or append request.
const NOTION_MAX_BLOCKS: usize = 100;

/// Markdown as Notion blocks, one per line. Notion has three heading levels
/// and caps each rich_text item at 2000 characters, so deeper headings become
/// level 3 and long lines span several rich_text items.
fn notion_blocks(markdown: &str) -> Vec<serde_json::Value> {
    const MAX_CHARS: usize = 2000;
    markdown_lines(markdown)
        .map(|line| {
            let (kind, text) = match line {
                MarkdownLine::Heading(level, text) => (
                    ["heading_1", "heading_2", "heading_3"][level.min(3) - 1],
                    text,
                ),
                MarkdownLine::Bullet(text) => ("bulleted_list_item", text),
                MarkdownLine::Text(text) => ("paragraph", text),
            };
            let chars: Vec<char> = text.chars().collect();
            let rich_text: Vec<_> = chars
                .chunks(MAX_CHARS)
                .map(|c| serde_json::json!({ "text": { "content": c.iter().collect::<String>() } }))
                .collect();
            serde_json::json!({
                "object": "block",
                "type": kind,
                kind: { "rich_text": rich_text }
            })
        })
        .collect()
}

/// Escapes text for Confluence storage format, keeping line breaks.
fn xhtml_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\n', "<br/>")
}

/// Wraps mapped speaker names in wiki links. Reuses the dictionary's
/// single-pass, longest-first, whole-word matcher, so "Speaker 1" never
/// rewrites the prefix of "Speaker 10".
fn link_speakers(text: &str, speaker_map: &HashMap<String, String>) -> String {
    let links: Vec<crate::dictionary::LearnedCorrection> = speaker_map
        .iter()
        .filter(|(raw, _)| !raw.is_empty())
        .map(|(raw, mapped)| crate::dictionary::LearnedCorrection {
            from: raw.clone(),
            to: format!("[[{mapped}]]"),
        })
        .collect();
    crate::dictionary::Rules::from_corrections(&links).apply(text)
}

fn action_items_text(context: &WorkflowContext) -> String {
    context
        .action_items
        .iter()
        .map(|ai| {
            let mut line = format!("- {}", ai.content);
            if let Some(ref assignee) = ai.assignee {
                line.push_str(&format!(" (assigned to {assignee})"));
            }
            if let Some(ref due) = ai.due_date {
                line.push_str(&format!(" [due: {due}]"));
            }
            line
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn template_summary_text(context: &WorkflowContext) -> &str {
    context
        .template_summary
        .as_deref()
        .or(context.summary.as_deref())
        .unwrap_or("No summary available")
}

/// A YAML double-quoted scalar. JSON's string escaping is valid YAML, so
/// quotes, backslashes and newlines in meeting text can't add frontmatter keys.
fn yaml_string(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

fn render_template(template: &str, context: &WorkflowContext) -> String {
    template
        .replace("{{title}}", &context.meeting_title)
        .replace("{{date}}", &context.meeting_date)
        .replace(
            "{{summary}}",
            context.summary.as_deref().unwrap_or("No summary available"),
        )
        .replace("{{template_summary}}", template_summary_text(context))
        .replace("{{action_items}}", &action_items_text(context))
}

/// `context` with `f` applied to every piece of meeting text, for
/// destinations where that text needs escaping. The user's own template is
/// left alone.
fn map_text(context: &WorkflowContext, f: impl Fn(&str) -> String) -> WorkflowContext {
    let opt = |s: &Option<String>| s.as_deref().map(&f);
    WorkflowContext {
        meeting_title: f(&context.meeting_title),
        meeting_date: f(&context.meeting_date),
        summary: opt(&context.summary),
        template_summary: opt(&context.template_summary),
        action_items: context
            .action_items
            .iter()
            .map(|a| ActionItemContext {
                content: f(&a.content),
                assignee: opt(&a.assignee),
                due_date: opt(&a.due_date),
                context: opt(&a.context),
            })
            .collect(),
        attendees: context.attendees.iter().map(|a| f(a)).collect(),
    }
}

/// Slack reads `<...>` as links and mentions (`<!channel>`, `<@U123>`), so
/// meeting text has `&`, `<` and `>` escaped as Slack asks.
fn slack_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn render_default_summary_body(context: &WorkflowContext) -> String {
    render_template(
        "{{template_summary}}\n\n## Action Items\n{{action_items}}",
        context,
    )
}

fn execute_email(
    workflow: &crate::db::Workflow,
    context: &WorkflowContext,
) -> std::result::Result<WorkflowResult, String> {
    let config = parse_config(workflow)?;

    let subject_template = config["subject"]
        .as_str()
        .unwrap_or("Meeting Notes: {{title}}");
    let subject = render_template(subject_template, context);
    let body = if let Some(body_template) = config["body"].as_str() {
        render_template(body_template, context)
    } else {
        render_default_summary_body(context)
    };

    Ok(WorkflowResult {
        message: "Email draft generated".to_string(),
        output: Some(format!("Subject: {subject}\n\n{body}")),
    })
}

async fn execute_slack(
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
) -> std::result::Result<WorkflowResult, String> {
    let (creds, config) = parse_creds_and_config(integration, workflow)?;

    let token = creds["bot_token"]
        .as_str()
        .ok_or("Missing bot_token in Slack credentials")?;
    let channel = config["channel"]
        .as_str()
        .ok_or("Missing channel in workflow config")?;

    let message_template = config["message_template"]
        .as_str()
        .unwrap_or("*{{title}}* — {{date}}\n\n{{template_summary}}");
    let text = render_template(message_template, &map_text(context, slack_escape));

    let client = reqwest::Client::new();
    let resp = client
        .post("https://slack.com/api/chat.postMessage")
        .bearer_auth(token)
        .json(&serde_json::json!({
            "channel": channel,
            "text": text,
        }))
        .send()
        .await
        .map_err(|e| format!("Slack API error: {e}"))?;

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Slack response: {e}"))?;

    if body["ok"].as_bool() == Some(true) {
        Ok(WorkflowResult {
            message: format!("Posted to {channel}"),
            output: None,
        })
    } else {
        Err(format!(
            "Slack error: {}",
            body["error"].as_str().unwrap_or("unknown")
        ))
    }
}

async fn execute_wiki(
    wiki: Wiki,
    db: &crate::db::Database,
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
) -> std::result::Result<WorkflowResult, String> {
    let location = wiki.workflow_location(workflow)?;
    let title = match wiki {
        Wiki::Notion => context.meeting_title.clone(),
        Wiki::Confluence => format!("Meeting Notes: {}", context.meeting_title),
    };
    let body = render_default_summary_body(context);
    wiki.create_page(db, integration, &location, &title, &body)
        .await
}

/// A wiki that workflows write pages to, which other features (such as Ask
/// Nootle) can add pages to as well, in the place the workflow uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wiki {
    Notion,
    Confluence,
}

impl Wiki {
    pub fn name(self) -> &'static str {
        match self {
            Wiki::Notion => "Notion",
            Wiki::Confluence => "Confluence",
        }
    }

    fn integration_type(self) -> &'static str {
        match self {
            Wiki::Notion => "notion",
            Wiki::Confluence => "confluence",
        }
    }

    /// What the place pages go is called.
    pub fn place(self) -> &'static str {
        match self {
            Wiki::Notion => "database",
            Wiki::Confluence => "space",
        }
    }

    /// The workflow config field naming where pages go.
    fn location_key(self) -> &'static str {
        match self {
            Wiki::Notion => "database_id",
            Wiki::Confluence => "space_key",
        }
    }

    fn location(self, config: &serde_json::Value) -> Option<String> {
        text_field(config, self.location_key())
    }

    fn workflow_location(
        self,
        workflow: &crate::db::Workflow,
    ) -> std::result::Result<String, String> {
        self.location(&parse_config(workflow)?)
            .ok_or_else(|| format!("Missing {} in workflow config", self.location_key()))
    }

    /// The connection and location of the newest workflow for this wiki that
    /// names one.
    pub fn target(self, db: &crate::db::Database) -> Option<(crate::db::Integration, String)> {
        workflows_for(db, self.integration_type())
            .into_iter()
            .find_map(|(integration, w)| {
                let location = self.location(&parse_config(&w).ok()?)?;
                Some((integration, location))
            })
    }

    /// Adds a Markdown page at `location`, returning its URL as the output.
    pub async fn create_page(
        self,
        db: &crate::db::Database,
        integration: &crate::db::Integration,
        location: &str,
        title: &str,
        markdown: &str,
    ) -> std::result::Result<WorkflowResult, String> {
        match self {
            Wiki::Notion => create_notion_page(db, integration, location, title, markdown).await,
            Wiki::Confluence => {
                create_confluence_page(db, integration, location, title, markdown).await
            }
        }
    }
}

/// The team (an ID or key) and project of the newest Linear workflow that
/// names a team.
pub fn linear_workflow_target(db: &crate::db::Database) -> Option<(String, Option<String>)> {
    workflows_for(db, "linear").into_iter().find_map(|(_, w)| {
        let config = parse_config(&w).ok()?;
        Some((
            text_field(&config, "team_id")?,
            text_field(&config, "project_id"),
        ))
    })
}

/// The workflows that send to a connected `integration_type`, in
/// `list_workflows` order, each with its connection.
fn workflows_for(
    db: &crate::db::Database,
    integration_type: &str,
) -> Vec<(crate::db::Integration, crate::db::Workflow)> {
    let (Ok(integrations), Ok(workflows)) = (db.list_integrations(), db.list_workflows()) else {
        return Vec::new();
    };
    workflows
        .into_iter()
        .filter_map(|w| {
            let integration = integrations
                .iter()
                .find(|i| i.id == w.integration_id && i.integration_type == integration_type)?;
            Some((integration.clone(), w))
        })
        .collect()
}

/// Adds a page to a Notion database through whichever way Notion is
/// connected, returning its URL as the output.
async fn create_notion_page(
    db: &crate::db::Database,
    integration: &crate::db::Integration,
    database_id: &str,
    title: &str,
    content: &str,
) -> std::result::Result<WorkflowResult, String> {
    let creds = parse_creds(integration)?;
    if crate::connectors::is_mcp(&creds) {
        return notion_mcp_create_page(db, integration, database_id, title, content).await;
    }

    let token = creds["api_key"]
        .as_str()
        .ok_or("Missing api_key in Notion credentials")?;
    notion_rest_create_page("https://api.notion.com", token, database_id, title, content).await
}

/// Creates the page through Notion's REST API at `api`. A request takes at
/// most 100 blocks, so the page is created with the first 100 and the rest
/// are appended in batches.
async fn notion_rest_create_page(
    api: &str,
    token: &str,
    database_id: &str,
    title: &str,
    content: &str,
) -> std::result::Result<WorkflowResult, String> {
    let client = &*crate::http::CLIENT;
    let send = |request: reqwest::RequestBuilder, body: serde_json::Value| {
        send_api(
            request
                .bearer_auth(token)
                .header("Notion-Version", "2022-06-28")
                .json(&body),
            "Notion",
            "Notion error",
            None,
        )
    };

    let blocks = notion_blocks(content);
    let mut batches = blocks.chunks(NOTION_MAX_BLOCKS);
    let page = send(
        client.post(format!("{api}/v1/pages")),
        serde_json::json!({
            "parent": { "database_id": database_id },
            "properties": {
                "title": {
                    "title": [{ "text": { "content": title } }]
                }
            },
            "children": batches.next().unwrap_or_default()
        }),
    )
    .await?;
    let url = page["url"].as_str().map(String::from);
    let page_id = page["id"].as_str().unwrap_or_default();
    for batch in batches {
        send(
            client.patch(format!("{api}/v1/blocks/{page_id}/children")),
            serde_json::json!({ "children": batch }),
        )
        .await
        .map_err(|e| format!("Created the page in Notion but couldn't add all of it: {e}"))?;
    }
    Ok(WorkflowResult {
        message: "Page created in Notion".to_string(),
        output: url,
    })
}

/// Creates the page through Notion's MCP server, which takes Markdown content
/// and keys properties by name. The title property is usually "title"
/// ("Name" in many databases), so on failure look its name up and retry.
async fn notion_mcp_create_page(
    db: &crate::db::Database,
    integration: &crate::db::Integration,
    database_id: &str,
    title: &str,
    content: &str,
) -> std::result::Result<WorkflowResult, String> {
    let session = crate::connectors::Session::open(db, integration).await?;
    let create = |title_property: &str| {
        session.call(
            "notion-create-pages",
            serde_json::json!({
                "parent": { "database_id": database_id },
                "pages": [{
                    "properties": { title_property: title },
                    "content": content,
                }],
            }),
        )
    };
    let result = match create("title").await {
        Ok(result) => result,
        Err(first_error) => {
            let schema = session
                .call("notion-fetch", serde_json::json!({ "id": database_id }))
                .await?;
            let name = notion_title_property(&schema).ok_or(first_error)?;
            create(&name).await?
        }
    };
    Ok(WorkflowResult {
        message: "Page created in Notion".to_string(),
        output: crate::connectors::find_str(&result, "url"),
    })
}

/// The name of a database's title property, from `notion-fetch` output, which
/// describes the schema as JSON like `"Name":{"type":"title",…}`.
fn notion_title_property(schema: &serde_json::Value) -> Option<String> {
    let text = match schema {
        serde_json::Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let compact = text.replace("\": {", "\":{").replace("\": \"", "\":\"");
    let at = compact.find("{\"type\":\"title\"")?;
    let before = compact[..at].strip_suffix(':')?.strip_suffix('"')?;
    let start = before.rfind('"')?;
    Some(before[start + 1..].to_string())
}

/// Confluence REST access with a pasted API token (basic auth).
struct ConfluenceApi {
    base: String,
    email: String,
    api_token: String,
}

impl ConfluenceApi {
    fn from_creds(creds: &serde_json::Value) -> std::result::Result<Self, String> {
        let field = |key: &str| {
            creds[key]
                .as_str()
                .map(String::from)
                .ok_or_else(|| format!("Missing {key} in Confluence credentials"))
        };
        Ok(Self {
            base: field("base_url")?.trim_end_matches('/').to_string(),
            email: field("email")?,
            api_token: field("api_token")?,
        })
    }

    fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        crate::http::CLIENT
            .request(method, format!("{}{path}", self.base))
            .basic_auth(&self.email, Some(&self.api_token))
    }

    /// The v2 pages API wants the numeric space ID, but users know spaces by
    /// key (e.g. ENG), so look the key up unless it's already an ID.
    async fn space_id(&self, space: &str) -> std::result::Result<String, String> {
        if space.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(space.to_string());
        }
        let body: serde_json::Value = self
            .request(reqwest::Method::GET, "/wiki/api/v2/spaces")
            .query(&[("keys", space)])
            .send()
            .await
            .map_err(|e| format!("Confluence API error: {e}"))?
            .json()
            .await
            .map_err(|e| format!("Failed to parse Confluence response: {e}"))?;
        body["results"][0]["id"]
            .as_str()
            .map(String::from)
            .ok_or_else(|| format!("No Confluence space found with key '{space}'"))
    }
}

/// Adds a Markdown page to a Confluence space through whichever way
/// Confluence is connected, returning its URL as the output.
async fn create_confluence_page(
    db: &crate::db::Database,
    integration: &crate::db::Integration,
    space_key: &str,
    title: &str,
    markdown: &str,
) -> std::result::Result<WorkflowResult, String> {
    let creds = parse_creds(integration)?;

    if crate::connectors::is_mcp(&creds) {
        // Atlassian's MCP tools take Markdown and accept a space key directly,
        // but need the site's cloud ID.
        let session = crate::connectors::Session::open(db, integration).await?;
        let sites = session
            .call("getAccessibleAtlassianResources", serde_json::json!({}))
            .await?;
        let cloud_id = crate::connectors::find_str(&sites, "id")
            .ok_or("This Atlassian account has no Confluence site")?;
        let result = session
            .call(
                "createConfluencePage",
                serde_json::json!({
                    "cloudId": cloud_id,
                    "spaceId": space_key,
                    "title": title,
                    "body": markdown,
                    "contentFormat": "markdown",
                }),
            )
            .await?;
        return Ok(WorkflowResult {
            message: "Page created in Confluence".to_string(),
            output: crate::connectors::find_str(&result, "webui")
                .or_else(|| crate::connectors::find_str(&result, "url")),
        });
    }

    let api = ConfluenceApi::from_creds(&creds)?;
    let space_id = api.space_id(space_key).await?;

    let body = send_api(
        api.request(reqwest::Method::POST, "/wiki/api/v2/pages")
            .json(&serde_json::json!({
                "spaceId": space_id,
                "status": "current",
                "title": title,
                "body": {
                    "representation": "storage",
                    "value": storage_format(markdown)
                }
            })),
        "Confluence",
        "Confluence error",
        None,
    )
    .await?;
    let links = &body["_links"];
    let base = links["base"]
        .as_str()
        .map(String::from)
        .unwrap_or_else(|| format!("{}/wiki", api.base));
    Ok(WorkflowResult {
        message: "Page created in Confluence".to_string(),
        output: links["webui"].as_str().map(|path| format!("{base}{path}")),
    })
}

/// Markdown as Confluence storage format (XHTML): headings, bullet lists and
/// paragraphs, with all text escaped, since a raw "&" or "<" is a 400.
fn storage_format(markdown: &str) -> String {
    let mut out = String::new();
    let mut in_list = false;
    for line in markdown_lines(markdown) {
        let bullet = matches!(line, MarkdownLine::Bullet(_));
        if bullet != in_list {
            out.push_str(if in_list { "</ul>" } else { "<ul>" });
            in_list = bullet;
        }
        out.push_str(&match line {
            MarkdownLine::Bullet(item) => format!("<li>{}</li>", xhtml_text(item)),
            MarkdownLine::Heading(n, text) => format!("<h{n}>{}</h{n}>", xhtml_text(text)),
            MarkdownLine::Text(text) => format!("<p>{}</p>", xhtml_text(text)),
        });
    }
    if in_list {
        out.push_str("</ul>");
    }
    out
}

async fn execute_github(
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> std::result::Result<WorkflowResult, String> {
    let (creds, config) = parse_creds_and_config(integration, workflow)?;

    let token = creds["token"]
        .as_str()
        .ok_or("Missing token in GitHub credentials")?;
    let repo = config["repo"]
        .as_str()
        .ok_or("Missing repo in workflow config (format: owner/repo)")?;

    if context.action_items.is_empty() {
        return Err(no_action_items_error());
    }

    let client = reqwest::Client::new();
    let mut created = Vec::new();

    for item in &context.action_items {
        let body =
            render_issue_description(&config, context, item, llm, llm_provider, llm_model).await;

        let issue = send_api(
            client
                .post(format!("https://api.github.com/repos/{repo}/issues"))
                .bearer_auth(token)
                .header("User-Agent", "Nootle")
                .header("Accept", "application/vnd.github+json")
                .json(&serde_json::json!({
                    "title": item.content,
                    "body": body,
                })),
            "GitHub",
            "GitHub error creating issue",
            None,
        )
        .await?;
        if let Some(url) = issue["html_url"].as_str() {
            created.push(url.to_string());
        }
    }

    Ok(WorkflowResult {
        message: format!("Created {} GitHub issue(s)", created.len()),
        output: Some(created.join("\n")),
    })
}

async fn execute_linear(
    db: &crate::db::Database,
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> std::result::Result<WorkflowResult, String> {
    let (_, config) = parse_creds_and_config(integration, workflow)?;

    let team_input = config["team_id"]
        .as_str()
        .ok_or("Missing team_id in workflow config")?;
    let project_id = config["project_id"].as_str();

    if context.action_items.is_empty() {
        return Err(no_action_items_error());
    }

    let linear = crate::linear::Linear::for_integration(db, integration).await?;
    let team_id = linear.team_id(team_input).await?;

    let mut created = Vec::new();
    for item in &context.action_items {
        let description =
            render_issue_description(&config, context, item, llm, llm_provider, llm_model).await;
        let issue = linear
            .create_issue(
                &team_id,
                project_id,
                &item.content,
                &description,
                item.due_date.as_deref(),
            )
            .await
            .map_err(|e| format!("Linear error: {e}"))?;
        created.push(format!("{}: {}", issue.identifier, issue.url));
    }

    Ok(WorkflowResult {
        message: format!("Created {} Linear issue(s)", created.len()),
        output: Some(created.join("\n")),
    })
}

async fn execute_asana(
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> std::result::Result<WorkflowResult, String> {
    let (creds, config) = parse_creds_and_config(integration, workflow)?;

    let token = creds["token"]
        .as_str()
        .ok_or("Missing token in Asana credentials")?;
    let project_id = config["project_id"]
        .as_str()
        .ok_or("Missing project_id in workflow config")?;

    if context.action_items.is_empty() {
        return Err(no_action_items_error());
    }

    let client = reqwest::Client::new();
    let mut created = Vec::new();

    for item in &context.action_items {
        let notes =
            render_issue_description(&config, context, item, llm, llm_provider, llm_model).await;

        let mut task_data = serde_json::json!({
            "name": item.content,
            "notes": notes,
            "projects": [project_id],
        });
        if let Some(ref due) = item.due_date {
            task_data["due_on"] = serde_json::json!(due);
        }

        let body = send_api(
            client
                .post("https://app.asana.com/api/1.0/tasks")
                .bearer_auth(token)
                .json(&serde_json::json!({ "data": task_data })),
            "Asana",
            "Asana error",
            None,
        )
        .await?;
        if let Some(gid) = body["data"]["gid"].as_str() {
            created.push(format!("https://app.asana.com/0/0/{gid}"));
        }
    }

    Ok(WorkflowResult {
        message: format!("Created {} Asana task(s)", created.len()),
        output: Some(created.join("\n")),
    })
}

/// Jira Cloud's REST API with an Atlassian account email and API token.
struct JiraApi {
    base: String,
    email: String,
    api_token: String,
}

/// One issue to file: its summary, Markdown description and due date.
struct JiraIssue {
    summary: String,
    description: String,
    due: Option<String>,
}

/// `markdown` as an Atlassian Document Format document, keeping headings
/// and bullet lists; Jira's v3 API takes descriptions only in this form.
fn adf_doc(markdown: &str) -> serde_json::Value {
    let text = |t: &str| serde_json::json!([{ "type": "text", "text": t }]);
    let mut content: Vec<serde_json::Value> = Vec::new();
    let mut bullets: Vec<serde_json::Value> = Vec::new();
    let flush = |bullets: &mut Vec<serde_json::Value>, content: &mut Vec<serde_json::Value>| {
        if !bullets.is_empty() {
            content.push(
                serde_json::json!({ "type": "bulletList", "content": std::mem::take(bullets) }),
            );
        }
    };
    for line in markdown_lines(markdown) {
        let block = match line {
            MarkdownLine::Bullet(item) => {
                bullets.push(serde_json::json!({
                    "type": "listItem",
                    "content": [{ "type": "paragraph", "content": text(item.trim()) }],
                }));
                continue;
            }
            MarkdownLine::Heading(level, title) => serde_json::json!({
                "type": "heading",
                "attrs": { "level": level },
                "content": text(title.trim()),
            }),
            MarkdownLine::Text(line) => {
                serde_json::json!({ "type": "paragraph", "content": text(line) })
            }
        };
        flush(&mut bullets, &mut content);
        content.push(block);
    }
    flush(&mut bullets, &mut content);
    serde_json::json!({ "type": "doc", "version": 1, "content": content })
}

impl JiraApi {
    fn from_creds(creds: &serde_json::Value) -> std::result::Result<Self, String> {
        let field = |key: &str, label: &str| required_cred(creds, key, label, "Jira");
        Ok(Self {
            base: site_url(field("base_url", "site URL")?),
            email: field("email", "email")?,
            api_token: field("api_token", "API token")?,
        })
    }

    /// Files each issue in `project` as `issue_type`, returning their links.
    async fn create_issues(
        &self,
        project: &str,
        issue_type: &str,
        issues: &[JiraIssue],
    ) -> std::result::Result<Vec<String>, String> {
        let mut links = Vec::new();
        for issue in issues {
            let mut fields = serde_json::json!({
                "project": { "key": project },
                "issuetype": { "name": issue_type },
                "summary": issue.summary.chars().take(255).collect::<String>(),
                "description": adf_doc(&issue.description),
            });
            if let Some(due) = &issue.due {
                fields["duedate"] = serde_json::json!(due);
            }
            let created = send_api(
                crate::http::CLIENT
                    .post(format!("{}/rest/api/3/issue", self.base))
                    .basic_auth(&self.email, Some(&self.api_token))
                    .json(&serde_json::json!({ "fields": fields })),
                "Jira",
                "Jira error",
                Some("Jira turned down the email and API token. Check both, and that this account can create issues in the project."),
            )
            .await?;
            if let Some(key) = created["key"].as_str() {
                links.push(format!("{}/browse/{key}", self.base));
            }
        }
        Ok(links)
    }
}

/// The project a Jira workflow files in and the issue type, a Task unless
/// it names another.
fn jira_project(config: &serde_json::Value) -> Option<(String, String)> {
    Some((
        text_field(config, "project_key")?,
        text_field(config, "issue_type").unwrap_or_else(|| "Task".into()),
    ))
}

/// Where Ask Nootle files Jira issues: the connection, project and issue
/// type of the newest Jira workflow that names a project.
pub struct JiraTarget {
    api: JiraApi,
    project: String,
    issue_type: String,
}

impl JiraTarget {
    pub fn find(db: &crate::db::Database) -> Option<Self> {
        workflows_for(db, "jira")
            .into_iter()
            .find_map(|(integration, w)| {
                let (creds, config) = parse_creds_and_config(&integration, &w).ok()?;
                let (project, issue_type) = jira_project(&config)?;
                Some(Self {
                    api: JiraApi::from_creds(&creds).ok()?,
                    project,
                    issue_type,
                })
            })
    }

    /// Files one issue, returning its link.
    pub async fn file(&self, summary: &str, markdown: &str) -> std::result::Result<String, String> {
        let issue = JiraIssue {
            summary: summary.to_string(),
            description: markdown.to_string(),
            due: None,
        };
        self.api
            .create_issues(
                &self.project,
                &self.issue_type,
                std::slice::from_ref(&issue),
            )
            .await?
            .pop()
            .ok_or_else(|| "Jira didn't say which issue it created".to_string())
    }
}

async fn execute_jira(
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
    llm: Option<&crate::llm::LlmRegistry>,
    llm_provider: Option<&str>,
    llm_model: Option<&str>,
) -> std::result::Result<WorkflowResult, String> {
    let (creds, config) = parse_creds_and_config(integration, workflow)?;
    let api = JiraApi::from_creds(&creds)?;
    let (project, issue_type) =
        jira_project(&config).ok_or("Missing project_key in workflow config")?;
    if context.action_items.is_empty() {
        return Err(no_action_items_error());
    }
    let mut issues = Vec::new();
    for item in &context.action_items {
        issues.push(JiraIssue {
            summary: item.content.clone(),
            description: render_issue_description(
                &config,
                context,
                item,
                llm,
                llm_provider,
                llm_model,
            )
            .await,
            due: item
                .due_date
                .as_deref()
                .filter(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok())
                .map(String::from),
        });
    }
    let links = api.create_issues(&project, &issue_type, &issues).await?;
    Ok(WorkflowResult {
        message: format!("Created {} Jira issue(s)", links.len()),
        output: Some(links.join("\n")),
    })
}

/// A CRM contact or lead a meeting is logged on.
#[derive(Debug, PartialEq)]
struct CrmPerson {
    id: String,
    name: String,
}

fn no_attendees(crm: &str) -> String {
    format!("This meeting has no calendar attendees to find in {crm}.")
}

/// The people on record for `attendees`, each once, found by `find`. Fails
/// when there are no attendees or none of them is on record as `records`.
async fn people_on_record<F, Fut>(
    attendees: &[String],
    crm: &str,
    records: &str,
    mut find: F,
) -> std::result::Result<Vec<CrmPerson>, String>
where
    F: FnMut(String) -> Fut,
    Fut: std::future::Future<Output = std::result::Result<Option<CrmPerson>, String>>,
{
    if attendees.is_empty() {
        return Err(no_attendees(crm));
    }
    let mut people: Vec<CrmPerson> = Vec::new();
    for attendee in attendees {
        if let Some(person) = find(attendee.trim().to_string()).await? {
            if !people.iter().any(|p| p.id == person.id) {
                people.push(person);
            }
        }
    }
    if people.is_empty() {
        return Err(format!(
            "None of this meeting's attendees are {records}: {}",
            attendees.join(", ")
        ));
    }
    Ok(people)
}

fn names(people: Vec<CrmPerson>) -> String {
    people
        .into_iter()
        .map(|p| p.name)
        .collect::<Vec<_>>()
        .join(", ")
}

/// When the meeting started, or now when its start can't be read.
fn meeting_start(date: &str) -> chrono::DateTime<chrono::Local> {
    chrono::DateTime::parse_from_rfc3339(date)
        .map(|d| d.with_timezone(&chrono::Local))
        .unwrap_or_else(|_| chrono::Local::now())
}

/// Sends a request to another tool and reads its JSON reply. A failure is
/// reported as `failed` with the reply's text, or, when given, as `refused`
/// if the tool turned down the credentials.
async fn send_api(
    request: reqwest::RequestBuilder,
    api: &str,
    failed: &str,
    refused: Option<&str>,
) -> std::result::Result<serde_json::Value, String> {
    let resp = request
        .send()
        .await
        .map_err(|e| format!("{api} API error: {e}"))?;
    let status = resp.status();
    if status.is_success() {
        return resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse {api} response: {e}"));
    }
    match refused {
        Some(refused)
            if matches!(
                status,
                reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN
            ) =>
        {
            Err(refused.into())
        }
        _ => Err(format!(
            "{failed}: {}",
            resp.text().await.unwrap_or_default()
        )),
    }
}

/// HubSpot's CRM API with a private app's access token.
struct HubSpotApi {
    base: String,
    token: String,
}

impl HubSpotApi {
    fn from_integration(integration: &crate::db::Integration) -> std::result::Result<Self, String> {
        let creds = parse_creds(integration)?;
        let token = creds["token"]
            .as_str()
            .ok_or("Missing token in HubSpot credentials")?;
        Ok(Self {
            base: "https://api.hubapi.com".into(),
            token: token.into(),
        })
    }

    async fn post(
        &self,
        path: &str,
        body: serde_json::Value,
    ) -> std::result::Result<serde_json::Value, String> {
        send_api(
            crate::http::CLIENT
                .post(format!("{}{path}", self.base))
                .bearer_auth(&self.token)
                .json(&body),
            "HubSpot",
            "HubSpot error",
            Some("HubSpot turned down the token. Check that the private app has the contacts read and write scopes."),
        )
        .await
    }

    /// The contact for a calendar attendee: by email when the attendee is
    /// one, otherwise the contact whose full name matches exactly.
    async fn find_contact(&self, attendee: &str) -> std::result::Result<Option<CrmPerson>, String> {
        let attendee = attendee.trim();
        let properties = ["firstname", "lastname", "email"];
        let by_email = attendee.contains('@');
        let search = if by_email {
            serde_json::json!({
                "filterGroups": [{ "filters": [{ "propertyName": "email", "operator": "EQ", "value": attendee }] }],
                "properties": properties,
                "limit": 1,
            })
        } else {
            serde_json::json!({ "query": attendee, "properties": properties, "limit": 10 })
        };
        let found = self.post("/crm/v3/objects/contacts/search", search).await?;
        let contact = found["results"]
            .as_array()
            .into_iter()
            .flatten()
            .find_map(|c| {
                let p = &c["properties"];
                let name = format!(
                    "{} {}",
                    p["firstname"].as_str().unwrap_or_default(),
                    p["lastname"].as_str().unwrap_or_default()
                )
                .trim()
                .to_string();
                let matches = by_email || name.eq_ignore_ascii_case(attendee);
                matches.then(|| CrmPerson {
                    id: c["id"].as_str().unwrap_or_default().to_string(),
                    name: if name.is_empty() {
                        attendee.to_string()
                    } else {
                        name
                    },
                })
            });
        Ok(contact.filter(|c| !c.id.is_empty()))
    }

    /// Logs `markdown` as one note, headed by the meeting's title and dated
    /// by its start, on every attendee who is a contact.
    async fn log_note(
        &self,
        attendees: &[String],
        meeting_title: &str,
        meeting_date: &str,
        markdown: &str,
    ) -> std::result::Result<WorkflowResult, String> {
        /// HubSpot's association type for a note on a contact.
        const NOTE_TO_CONTACT: u32 = 202;
        let contacts = people_on_record(attendees, "HubSpot", "HubSpot contacts", |a| async move {
            self.find_contact(&a).await
        })
        .await?;
        let timestamp = meeting_start(meeting_date).timestamp_millis();
        let body = format!(
            "<h2>{}</h2>{}",
            xhtml_text(meeting_title),
            storage_format(markdown)
        );
        let associations: Vec<_> = contacts
            .iter()
            .map(|c| {
                serde_json::json!({
                    "to": { "id": c.id },
                    "types": [{ "associationCategory": "HUBSPOT_DEFINED", "associationTypeId": NOTE_TO_CONTACT }]
                })
            })
            .collect();
        self.post(
            "/crm/v3/objects/notes",
            serde_json::json!({
                "properties": { "hs_timestamp": timestamp.to_string(), "hs_note_body": body },
                "associations": associations,
            }),
        )
        .await?;
        Ok(WorkflowResult {
            message: format!("Logged a note in HubSpot on {}", names(contacts)),
            output: None,
        })
    }
}

/// The names or emails on the meeting's calendar invite.
fn meeting_attendees(db: &crate::db::Database, meeting_id: &str) -> anyhow::Result<Vec<String>> {
    Ok(db
        .get_meeting_calendar_context(meeting_id)?
        .map(|c| c.attendees)
        .unwrap_or_default())
}

/// A CRM that meetings are logged on, against the attendees it has on
/// record.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Crm {
    HubSpot,
    Salesforce,
}

impl Crm {
    pub fn name(self) -> &'static str {
        match self {
            Crm::HubSpot => "HubSpot",
            Crm::Salesforce => "Salesforce",
        }
    }

    fn integration_type(self) -> &'static str {
        match self {
            Crm::HubSpot => "hubspot",
            Crm::Salesforce => "salesforce",
        }
    }

    pub fn is_connected(self, db: &crate::db::Database) -> bool {
        matches!(
            db.get_integration_by_type(self.integration_type()),
            Ok(Some(_))
        )
    }

    async fn log(
        self,
        integration: &crate::db::Integration,
        attendees: &[String],
        meeting_title: &str,
        meeting_date: &str,
        markdown: &str,
    ) -> std::result::Result<WorkflowResult, String> {
        match self {
            Crm::HubSpot => {
                HubSpotApi::from_integration(integration)?
                    .log_note(attendees, meeting_title, meeting_date, markdown)
                    .await
            }
            Crm::Salesforce => {
                SalesforceApi::from_integration(integration)?
                    .log_task(attendees, meeting_title, meeting_date, markdown)
                    .await
            }
        }
    }
}

/// Logs `markdown` in the connected `crm` on the meeting's attendees it has
/// on record, and says who it went on.
pub async fn log_in_crm(
    db: &crate::db::Database,
    crm: Crm,
    meeting_id: &str,
    markdown: &str,
) -> std::result::Result<String, String> {
    let integration = db
        .get_integration_by_type(crm.integration_type())
        .map_err(|e| e.to_string())?
        .ok_or(format!("Connect {} in Settings first", crm.name()))?;
    let meeting = db.get_meeting(meeting_id).map_err(|e| e.to_string())?;
    let attendees = meeting_attendees(db, meeting_id).map_err(|e| e.to_string())?;
    crm.log(
        &integration,
        &attendees,
        &meeting.title,
        &meeting.start_time,
        markdown,
    )
    .await
    .map(|r| r.message)
}

/// Salesforce's REST API through an external client app's client
/// credentials flow, which signs in as the app's run-as user.
struct SalesforceApi {
    base: String,
    client_id: String,
    client_secret: String,
}

/// Quotes `text` as a SOQL string literal.
fn soql_string(text: &str) -> String {
    format!("'{}'", text.replace('\\', "\\\\").replace('\'', "\\'"))
}

impl SalesforceApi {
    const VERSION: &'static str = "v62.0";

    fn from_integration(integration: &crate::db::Integration) -> std::result::Result<Self, String> {
        let creds = parse_creds(integration)?;
        let field = |key: &str, label: &str| required_cred(&creds, key, label, "Salesforce");
        Ok(Self {
            base: site_url(field("domain", "My Domain URL")?),
            client_id: field("client_id", "consumer key")?,
            client_secret: field("client_secret", "consumer secret")?,
        })
    }

    /// Signs in, returning the instance URL and access token.
    async fn sign_in(&self) -> std::result::Result<(String, String), String> {
        let form = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("grant_type", "client_credentials")
            .append_pair("client_id", &self.client_id)
            .append_pair("client_secret", &self.client_secret)
            .finish();
        let resp = crate::http::CLIENT
            .post(format!("{}/services/oauth2/token", self.base))
            .header(
                reqwest::header::CONTENT_TYPE,
                "application/x-www-form-urlencoded",
            )
            .body(form)
            .send()
            .await
            .map_err(|e| format!("Salesforce sign-in error: {e}"))?;
        let ok = resp.status().is_success();
        let body: serde_json::Value = resp.json().await.unwrap_or_default();
        if !ok {
            return Err(format!(
                "Salesforce turned down the consumer key and secret: {}. Check that the client credentials flow is on and has a run-as user.",
                body["error_description"].as_str().unwrap_or("no reason given")
            ));
        }
        let token = body["access_token"]
            .as_str()
            .ok_or("Salesforce sent no access token")?;
        let instance = body["instance_url"].as_str().unwrap_or(&self.base);
        Ok((
            instance.trim_end_matches('/').to_string(),
            token.to_string(),
        ))
    }

    async fn send(
        request: reqwest::RequestBuilder,
    ) -> std::result::Result<serde_json::Value, String> {
        send_api(
            request,
            "Salesforce",
            "Salesforce error",
            Some("Salesforce turned down the request. Check that the run-as user can read contacts and leads and create tasks."),
        )
        .await
    }

    /// The contact, or failing that the open lead, for a calendar attendee:
    /// by email when the attendee is one, otherwise by exact full name.
    async fn find_person(
        instance: &str,
        token: &str,
        attendee: &str,
    ) -> std::result::Result<Option<CrmPerson>, String> {
        let field = if attendee.contains('@') {
            "Email"
        } else {
            "Name"
        };
        for (object, extra) in [("Contact", ""), ("Lead", " AND IsConverted = false")] {
            let soql = format!(
                "SELECT Id, Name FROM {object} WHERE {field} = {}{extra} LIMIT 1",
                soql_string(attendee)
            );
            let found = Self::send(
                crate::http::CLIENT
                    .get(format!("{instance}/services/data/{}/query", Self::VERSION))
                    .bearer_auth(token)
                    .query(&[("q", soql)]),
            )
            .await?;
            if let Some(record) = found["records"].as_array().and_then(|r| r.first()) {
                let id = record["Id"].as_str().unwrap_or_default();
                if !id.is_empty() {
                    return Ok(Some(CrmPerson {
                        id: id.to_string(),
                        name: record["Name"].as_str().unwrap_or(attendee).to_string(),
                    }));
                }
            }
        }
        Ok(None)
    }

    /// Logs the meeting as a completed task, dated by its start, on every
    /// attendee who is a contact or an open lead.
    async fn log_task(
        &self,
        attendees: &[String],
        meeting_title: &str,
        meeting_date: &str,
        markdown: &str,
    ) -> std::result::Result<WorkflowResult, String> {
        if attendees.is_empty() {
            return Err(no_attendees("Salesforce"));
        }
        let (instance, token) = self.sign_in().await?;
        let people = people_on_record(
            attendees,
            "Salesforce",
            "Salesforce contacts or leads",
            |a| {
                let (instance, token) = (&instance, &token);
                async move { Self::find_person(instance, token, &a).await }
            },
        )
        .await?;
        let date = meeting_start(meeting_date).format("%Y-%m-%d").to_string();
        let subject: String = format!("Meeting: {meeting_title}")
            .chars()
            .take(255)
            .collect();
        let description: String = markdown.chars().take(32_000).collect();
        let records: Vec<_> = people
            .iter()
            .map(|p| {
                serde_json::json!({
                    "attributes": { "type": "Task" },
                    "Subject": subject,
                    "Description": description,
                    "ActivityDate": date,
                    "Status": "Completed",
                    "WhoId": p.id,
                })
            })
            .collect();
        let created = Self::send(
            crate::http::CLIENT
                .post(format!(
                    "{instance}/services/data/{}/composite/sobjects",
                    Self::VERSION
                ))
                .bearer_auth(&token)
                .json(&serde_json::json!({ "allOrNone": true, "records": records })),
        )
        .await?;
        let failed: Vec<_> = created
            .as_array()
            .into_iter()
            .flatten()
            .filter(|r| r["success"] == false)
            .flat_map(|r| r["errors"].as_array().cloned().unwrap_or_default())
            .filter_map(|e| e["message"].as_str().map(String::from))
            .collect();
        if !failed.is_empty() {
            return Err(format!(
                "Salesforce didn't log the meeting: {}",
                failed.join("; ")
            ));
        }
        Ok(WorkflowResult {
            message: format!("Logged the meeting in Salesforce on {}", names(people)),
            output: None,
        })
    }
}

/// Greenhouse's Harvest v3 API, signed in through the client credentials
/// flow of a custom integration's Harvest V3 (OAuth) credentials.
struct GreenhouseApi {
    auth: String,
    api: String,
    client_id: String,
    client_secret: String,
    /// The Greenhouse user the notes are written as; without one they come
    /// from the credentials' integration user.
    user_id: Option<String>,
}

/// Who can read a Greenhouse note: `private` unless the workflow picks
/// `public` or `admin_only`.
fn note_visibility(config: &serde_json::Value) -> std::result::Result<String, String> {
    let visibility = text_field(config, "visibility").unwrap_or_else(|| "private".into());
    match visibility.as_str() {
        "private" | "public" | "admin_only" => Ok(visibility),
        other => Err(format!(
            "Greenhouse note visibility must be private, public or admin_only, not {other}"
        )),
    }
}

impl GreenhouseApi {
    fn from_creds(creds: &serde_json::Value) -> std::result::Result<Self, String> {
        let field = |key: &str, label: &str| required_cred(creds, key, label, "Greenhouse");
        Ok(Self {
            auth: "https://auth.greenhouse.io".into(),
            api: "https://harvest.greenhouse.io".into(),
            client_id: field("client_id", "client ID")?,
            client_secret: field("client_secret", "client secret")?,
            user_id: text_field(creds, "user_id"),
        })
    }

    async fn sign_in(&self) -> std::result::Result<String, String> {
        let form = {
            let mut form = url::form_urlencoded::Serializer::new(String::new());
            form.append_pair("grant_type", "client_credentials");
            if let Some(user) = &self.user_id {
                form.append_pair("sub", user);
            }
            form.finish()
        };
        let body = send_api(
            crate::http::CLIENT
                .post(format!("{}/token", self.auth))
                .basic_auth(&self.client_id, Some(&self.client_secret))
                .header(
                    reqwest::header::CONTENT_TYPE,
                    "application/x-www-form-urlencoded",
                )
                .body(form),
            "Greenhouse",
            "Greenhouse sign-in error",
            Some("Greenhouse turned down the client ID and secret. Check that they're Harvest V3 (OAuth) credentials."),
        )
        .await?;
        body["access_token"]
            .as_str()
            .map(String::from)
            .ok_or("Greenhouse sent no access token".into())
    }

    async fn send(
        request: reqwest::RequestBuilder,
    ) -> std::result::Result<serde_json::Value, String> {
        send_api(
            request,
            "Greenhouse",
            "Greenhouse error",
            Some("Greenhouse turned down the request. Check that the credentials have the harvest:candidates:list and harvest:notes:create scopes."),
        )
        .await
    }

    /// The candidate with an attendee's email address. Attendees named
    /// without an email aren't looked up, since names aren't unique.
    async fn find_candidate(
        &self,
        token: &str,
        attendee: &str,
    ) -> std::result::Result<Option<CrmPerson>, String> {
        if !attendee.contains('@') {
            return Ok(None);
        }
        let found = Self::send(
            crate::http::CLIENT
                .get(format!("{}/v3/candidates", self.api))
                .bearer_auth(token)
                .query(&[
                    ("email", attendee),
                    ("fields", "id,first_name,last_name"),
                    ("per_page", "1"),
                ]),
        )
        .await?;
        Ok(found.as_array().and_then(|c| c.first()).and_then(|c| {
            let id = c["id"].as_i64()?;
            let name = format!(
                "{} {}",
                c["first_name"].as_str().unwrap_or_default(),
                c["last_name"].as_str().unwrap_or_default()
            )
            .trim()
            .to_string();
            Some(CrmPerson {
                id: id.to_string(),
                name: if name.is_empty() {
                    attendee.into()
                } else {
                    name
                },
            })
        }))
    }

    /// Adds `markdown`, headed by the meeting's title, as a note on every
    /// attendee who is a candidate.
    async fn log_notes(
        &self,
        attendees: &[String],
        meeting_title: &str,
        markdown: &str,
        visibility: &str,
    ) -> std::result::Result<WorkflowResult, String> {
        if attendees.is_empty() {
            return Err(no_attendees("Greenhouse"));
        }
        let token = self.sign_in().await?;
        let candidates = people_on_record(
            attendees,
            "Greenhouse",
            "Greenhouse candidates (matched by email)",
            |a| {
                let token = &token;
                async move { self.find_candidate(token, &a).await }
            },
        )
        .await?;
        let body = format!("{meeting_title}\n\n{}", markdown.trim());
        for candidate in &candidates {
            Self::send(
                crate::http::CLIENT
                    .post(format!("{}/v3/notes", self.api))
                    .bearer_auth(&token)
                    .json(&serde_json::json!({
                        "candidate_id": candidate.id.parse::<i64>().unwrap_or_default(),
                        "note_type": "NOTE",
                        "visibility": visibility,
                        "body": body,
                    })),
            )
            .await?;
        }
        Ok(WorkflowResult {
            message: format!("Added a note in Greenhouse on {}", names(candidates)),
            output: None,
        })
    }
}

pub(crate) fn sanitize_filename(name: &str) -> String {
    let sanitized: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let sanitized = sanitized.trim();
    match sanitized {
        "" | "." | ".." => "untitled".to_string(),
        s => s.to_string(),
    }
}

async fn execute_obsidian(
    workflow: &crate::db::Workflow,
    integration: &crate::db::Integration,
    context: &WorkflowContext,
) -> std::result::Result<WorkflowResult, String> {
    let (creds, config) = parse_creds_and_config(integration, workflow)?;

    let vault_path = creds["vault_path"]
        .as_str()
        .ok_or("Missing vault_path in Obsidian credentials")?;

    let speaker_map: HashMap<String, String> = match creds.get("speaker_map") {
        Some(serde_json::Value::String(s)) => serde_json::from_str(s).unwrap_or_default(),
        Some(v) => serde_json::from_value(v.clone()).unwrap_or_default(),
        None => HashMap::new(),
    };

    let subfolder = config["subfolder"]
        .as_str()
        .ok_or("Missing subfolder in workflow config")?;

    let has_traversal = subfolder.split(&['/', '\\']).any(|part| part == "..");
    if has_traversal {
        return Err(format!("Subfolder '{subfolder}' contains path traversal"));
    }

    let filename_template = config["filename_template"]
        .as_str()
        .unwrap_or("{{date}} - {{title}}");
    let note_template = config["note_template"].as_str();

    // start_time is stored in UTC; name the note after the local day the
    // meeting happened on, not the UTC one.
    let local_date = chrono::DateTime::parse_from_rfc3339(&context.meeting_date)
        .ok()
        .map(|dt| {
            dt.with_timezone(&chrono::Local)
                .format("%Y-%m-%d")
                .to_string()
        });
    let date = local_date.as_deref().unwrap_or_else(|| {
        context
            .meeting_date
            .split('T')
            .next()
            .unwrap_or(&context.meeting_date)
    });

    let raw_filename = filename_template
        .replace("{{date}}", date)
        .replace("{{title}}", &context.meeting_title);
    let filename = sanitize_filename(&raw_filename);

    let stays_inside = std::path::Path::new(subfolder).components().all(|c| {
        matches!(
            c,
            std::path::Component::Normal(_) | std::path::Component::CurDir
        )
    });
    if !stays_inside {
        return Err(format!(
            "Subfolder '{subfolder}' escapes vault path '{vault_path}'"
        ));
    }
    let dir_path = if subfolder.is_empty() {
        std::path::PathBuf::from(vault_path)
    } else {
        std::path::PathBuf::from(vault_path).join(subfolder)
    };

    let vault_canonical = tokio::fs::canonicalize(vault_path)
        .await
        .map_err(|e| format!("Invalid vault path {vault_path}: {e}"))?;
    tokio::fs::create_dir_all(&dir_path)
        .await
        .map_err(|e| format!("Failed to create directory {}: {e}", dir_path.display()))?;
    let dir_canonical = tokio::fs::canonicalize(&dir_path)
        .await
        .map_err(|e| format!("Failed to resolve directory {}: {e}", dir_path.display()))?;
    if !dir_canonical.starts_with(&vault_canonical) {
        return Err(format!(
            "Subfolder '{subfolder}' escapes vault path '{vault_path}'"
        ));
    }

    let mut file_path = dir_path.join(format!("{filename}.md"));
    let mut counter = 2u32;
    while tokio::fs::try_exists(&file_path).await.unwrap_or(false) {
        file_path = dir_path.join(format!("{filename} ({counter}).md"));
        counter += 1;
    }

    let replace_speakers = |text: &str| link_speakers(text, &speaker_map);

    let unique_speakers: BTreeSet<String> = context
        .action_items
        .iter()
        .filter_map(|ai| ai.assignee.clone())
        .collect();

    let speakers_yaml: String = unique_speakers
        .iter()
        .map(|name| match speaker_map.get(name.as_str()) {
            Some(mapped) => format!("  - {}", yaml_string(&format!("[[{mapped}]]"))),
            None => format!("  - {}", yaml_string(name)),
        })
        .collect::<Vec<_>>()
        .join("\n");

    let mut frontmatter = format!(
        "---\ndate: {}\ntitle: {}\ntags:\n  - meeting\n  - nootle\n",
        if date.chars().all(|c| c.is_ascii_digit() || c == '-') {
            date.to_string()
        } else {
            yaml_string(date)
        },
        yaml_string(&context.meeting_title)
    );
    if !unique_speakers.is_empty() {
        frontmatter.push_str("speakers:\n");
        frontmatter.push_str(&speakers_yaml);
        frontmatter.push('\n');
    }
    frontmatter.push_str("---\n");

    let body = if let Some(tmpl) = note_template {
        render_template(tmpl, context)
    } else {
        let summary_text = context
            .template_summary
            .as_deref()
            .or(context.summary.as_deref())
            .unwrap_or("No summary available");
        let summary_with_links = replace_speakers(summary_text);

        let action_items_text = context
            .action_items
            .iter()
            .map(|ai| {
                let assignee_part = ai
                    .assignee
                    .as_deref()
                    .map(|a| {
                        let display = speaker_map
                            .get(a)
                            .map_or_else(|| a.to_string(), |m| format!("[[{m}]]"));
                        format!(" ({display})")
                    })
                    .unwrap_or_default();

                let due_part = ai
                    .due_date
                    .as_deref()
                    .map(|d| format!(" [due: {d}]"))
                    .unwrap_or_default();

                format!("- [ ] {}{assignee_part}{due_part}", ai.content)
            })
            .collect::<Vec<_>>()
            .join("\n");

        format!(
            "# {title}\n\n## Summary\n\n{summary}\n\n## Action Items\n\n{actions}\n",
            title = context.meeting_title,
            summary = summary_with_links,
            actions = action_items_text,
        )
    };

    let full_content = format!("{frontmatter}\n{body}");

    tokio::fs::write(&file_path, full_content)
        .await
        .map_err(|e| format!("Failed to write Obsidian note: {e}"))?;

    let path_str = file_path.to_string_lossy().to_string();

    Ok(WorkflowResult {
        message: format!("Note created: {}.md", filename),
        output: Some(path_str),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_render_issue_description_fallback_includes_action_item_content() {
        let context = WorkflowContext {
            meeting_title: "Weekly Standup".to_string(),
            meeting_date: "2026-03-07".to_string(),
            summary: Some("Discussed the release plan.".to_string()),
            template_summary: Some("Template-specific release summary.".to_string()),
            attendees: vec![],
            action_items: vec![],
        };
        let item = ActionItemContext {
            content: "Ship the release checklist".to_string(),
            assignee: Some("Speaker 1".to_string()),
            due_date: Some("2026-03-10".to_string()),
            context: Some("This blocks the launch review.".to_string()),
        };

        let rendered =
            render_issue_description(&serde_json::json!({}), &context, &item, None, None, None)
                .await;

        assert!(rendered.contains("Ship the release checklist"));
        assert!(rendered.contains("This blocks the launch review."));
    }

    #[test]
    fn test_render_default_summary_body_prefers_template_summary() {
        let context = WorkflowContext {
            meeting_title: "Weekly Standup".to_string(),
            meeting_date: "2026-03-07".to_string(),
            summary: Some("Generic meeting summary.".to_string()),
            template_summary: Some("Template-specific meeting summary.".to_string()),
            attendees: vec![],
            action_items: vec![ActionItemContext {
                content: "Review PR #42".to_string(),
                assignee: Some("Speaker 1".to_string()),
                due_date: Some("2026-03-10".to_string()),
                context: None,
            }],
        };

        let rendered = render_default_summary_body(&context);

        assert!(rendered.contains("Template-specific meeting summary."));
        assert!(!rendered.contains("Generic meeting summary."));
        assert!(rendered.contains("Review PR #42"));
    }

    #[test]
    fn notion_title_property_reads_fetch_schema() {
        let schema = serde_json::json!(
            "<data-source-state>{\"schema\": {\"Status\": {\"type\": \"status\"}, \"Meeting\": {\"type\": \"title\"}}}</data-source-state>"
        );
        assert_eq!(notion_title_property(&schema).as_deref(), Some("Meeting"));
        assert_eq!(notion_title_property(&serde_json::json!("no schema")), None);
    }

    #[test]
    fn test_sanitize_filename_basic() {
        assert_eq!(sanitize_filename("My Meeting"), "My Meeting");
    }

    #[test]
    fn test_sanitize_filename_strips_invalid_chars() {
        assert_eq!(
            sanitize_filename("Q1: Review / Planning"),
            "Q1_ Review _ Planning"
        );
    }

    #[test]
    fn test_sanitize_filename_all_special() {
        assert_eq!(
            sanitize_filename("a\\b:c*d?e\"f<g>h|i"),
            "a_b_c_d_e_f_g_h_i"
        );
    }

    #[test]
    fn test_sanitize_filename_empty() {
        assert_eq!(sanitize_filename(""), "untitled");
    }

    #[test]
    fn test_sanitize_filename_dots() {
        assert_eq!(sanitize_filename("."), "untitled");
        assert_eq!(sanitize_filename(".."), "untitled");
    }

    #[test]
    fn meeting_text_cannot_escape_yaml_or_slack_markup() {
        let evil = "Standup\"\nadmin: true\n\\";
        let y = yaml_string(evil);
        assert!(!y.contains('\n'));
        assert_eq!(serde_json::from_str::<String>(&y).unwrap(), evil);
        assert_eq!(
            slack_escape("<!channel> & <@U1>"),
            "&lt;!channel&gt; &amp; &lt;@U1&gt;"
        );
    }

    #[tokio::test]
    async fn obsidian_refuses_subfolders_outside_the_vault_before_creating_them() {
        let vault = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let target = outside.path().join("made-by-nootle");
        for subfolder in [
            target.to_str().unwrap().to_string(),
            "../escape".to_string(),
        ] {
            let integration = crate::db::Integration {
                id: "int-1".to_string(),
                integration_type: "obsidian".to_string(),
                name: "Obsidian".to_string(),
                credentials_json: serde_json::json!({ "vault_path": vault.path() }).to_string(),
                created_at: String::new(),
            };
            let workflow = crate::db::Workflow {
                id: "wf-1".to_string(),
                name: "Obsidian".to_string(),
                description: None,
                icon: None,
                integration_id: "int-1".to_string(),
                action_type: "create_note".to_string(),
                config_json: serde_json::json!({ "subfolder": subfolder }).to_string(),
                is_enabled: true,
                created_at: String::new(),
            };
            let context = WorkflowContext {
                meeting_title: "T".into(),
                meeting_date: "2026-03-07".into(),
                summary: None,
                template_summary: None,
                attendees: vec![],
                action_items: vec![],
            };
            assert!(execute_obsidian(&workflow, &integration, &context)
                .await
                .is_err());
        }
        assert!(!target.exists());
        assert!(!vault.path().parent().unwrap().join("escape").exists());
    }

    #[tokio::test]
    async fn test_execute_obsidian_creates_file() {
        let tmp = tempfile::tempdir().unwrap();
        let vault_path = tmp.path().to_str().unwrap();

        let integration = crate::db::Integration {
            id: "int-1".to_string(),
            integration_type: "obsidian".to_string(),
            name: "Obsidian".to_string(),
            credentials_json: serde_json::json!({
                "vault_path": vault_path,
                "speaker_map": { "Speaker 1": "Michelle Mayes" }
            })
            .to_string(),
            created_at: "2026-03-07".to_string(),
        };

        let workflow = crate::db::Workflow {
            id: "wf-1".to_string(),
            name: "Export to Obsidian".to_string(),
            description: None,
            icon: None,
            integration_id: "int-1".to_string(),
            action_type: "create_note".to_string(),
            config_json: serde_json::json!({
                "subfolder": "Meetings"
            })
            .to_string(),
            is_enabled: true,
            created_at: "2026-03-07".to_string(),
        };

        let context = WorkflowContext {
            meeting_title: "Weekly Standup".to_string(),
            meeting_date: "2026-03-07T10:00:00".to_string(),
            summary: Some("Discussed Q1 roadmap. Speaker 1 will lead the effort.".to_string()),
            template_summary: None,
            attendees: vec![],
            action_items: vec![ActionItemContext {
                content: "Review PR #42".to_string(),
                assignee: Some("Speaker 1".to_string()),
                due_date: Some("2026-03-10".to_string()),
                context: None,
            }],
        };

        let result = execute_obsidian(&workflow, &integration, &context)
            .await
            .unwrap();
        assert!(result.message.contains("Note created"));

        let file_path = tmp
            .path()
            .join("Meetings")
            .join("2026-03-07 - Weekly Standup.md");
        assert!(file_path.exists(), "File should exist at {:?}", file_path);

        let content = std::fs::read_to_string(&file_path).unwrap();
        assert!(content.contains("date: 2026-03-07"));
        assert!(content.contains("title: \"Weekly Standup\""));
        assert!(content.contains("[[Michelle Mayes]]"));
        assert!(content.contains("- [ ] Review PR #42"));
        assert!(content.contains("[due: 2026-03-10]"));
    }

    #[tokio::test]
    async fn test_execute_obsidian_deduplicates_filename() {
        let tmp = tempfile::tempdir().unwrap();
        let vault_path = tmp.path().to_str().unwrap();
        let meetings_dir = tmp.path().join("Meetings");
        std::fs::create_dir_all(&meetings_dir).unwrap();
        std::fs::write(meetings_dir.join("2026-03-07 - Standup.md"), "existing").unwrap();

        let integration = crate::db::Integration {
            id: "int-1".to_string(),
            integration_type: "obsidian".to_string(),
            name: "Obsidian".to_string(),
            credentials_json: serde_json::json!({ "vault_path": vault_path }).to_string(),
            created_at: "2026-03-07".to_string(),
        };

        let workflow = crate::db::Workflow {
            id: "wf-1".to_string(),
            name: "Export".to_string(),
            description: None,
            icon: None,
            integration_id: "int-1".to_string(),
            action_type: "create_note".to_string(),
            config_json: serde_json::json!({ "subfolder": "Meetings" }).to_string(),
            is_enabled: true,
            created_at: "2026-03-07".to_string(),
        };

        let context = WorkflowContext {
            meeting_title: "Standup".to_string(),
            meeting_date: "2026-03-07".to_string(),
            summary: Some("Summary".to_string()),
            template_summary: None,
            attendees: vec![],
            action_items: vec![],
        };

        let result = execute_obsidian(&workflow, &integration, &context)
            .await
            .unwrap();
        assert!(result.output.unwrap().contains("(2)"));
    }
    #[test]
    fn test_link_speakers_respects_word_boundaries() {
        let map = HashMap::from([
            ("Speaker 1".to_string(), "Ana".to_string()),
            ("Speaker 10".to_string(), "Bo".to_string()),
        ]);
        assert_eq!(
            link_speakers("Speaker 1 and Speaker 10 met Speaker 11.", &map),
            "[[Ana]] and [[Bo]] met Speaker 11."
        );
    }

    #[test]
    fn notion_blocks_split_long_lines_within_a_block() {
        let long = "é".repeat(4500);
        let blocks = notion_blocks(&format!("intro\n\n{long}"));
        assert_eq!(blocks.len(), 2);
        let items = blocks[1]["paragraph"]["rich_text"].as_array().unwrap();
        assert_eq!(items.len(), 3);
        for item in items {
            let text = item["text"]["content"].as_str().unwrap();
            assert!(text.chars().count() <= 2000);
        }
    }

    #[tokio::test]
    async fn long_notion_pages_are_appended_past_the_first_hundred_blocks() {
        let (api, requests) = crate::test_http::serve(vec![
            (
                200,
                r#"{"id": "page-1", "url": "https://notion.so/page-1"}"#,
            ),
            (200, r#"{"results": []}"#),
            (200, r#"{"results": []}"#),
        ])
        .await;
        let content: Vec<String> = (1..=250).map(|i| format!("- item {i}")).collect();
        let result = notion_rest_create_page(&api, "secret", "db-1", "Notes", &content.join("\n"))
            .await
            .unwrap();
        assert_eq!(result.output.as_deref(), Some("https://notion.so/page-1"));

        let requests = requests.await.unwrap();
        assert!(requests[0].starts_with("POST /v1/pages "));
        assert!(requests[1].starts_with("PATCH /v1/blocks/page-1/children "));
        let counts: Vec<_> = requests
            .iter()
            .map(|r| r.matches("bulleted_list_item\":{").count())
            .collect();
        assert_eq!(counts, [100, 100, 50]);
        assert!(requests[0].contains("item 100\"") && !requests[0].contains("item 101\""));
        assert!(requests[2].contains("item 250\""));
    }

    fn hubspot(base: &str, token: &str) -> HubSpotApi {
        HubSpotApi {
            base: base.into(),
            token: token.into(),
        }
    }

    fn hubspot_context(attendees: &[&str]) -> WorkflowContext {
        WorkflowContext {
            meeting_title: "Renewal call".into(),
            meeting_date: "2026-11-20T15:00:00Z".into(),
            summary: Some("## Decisions\n- Renew for a year".into()),
            template_summary: None,
            action_items: vec![],
            attendees: attendees.iter().map(|a| a.to_string()).collect(),
        }
    }

    #[tokio::test]
    async fn hubspot_notes_go_on_attendees_who_are_contacts() {
        let (api, requests) = crate::test_http::serve(vec![
            (
                200,
                r#"{"results": [{"id": "11", "properties": {"firstname": "Dana", "lastname": "Kimball"}}, {"id": "12", "properties": {"firstname": "Dana", "lastname": "Kim"}}]}"#,
            ),
            (
                200,
                r#"{"results": [{"id": "21", "properties": {"firstname": "", "lastname": "", "email": "lee@acme.com"}}]}"#,
            ),
            (200, r#"{"results": [{"id": "31", "properties": {"firstname": "Sam", "lastname": "Other"}}]}"#),
            (201, r#"{"id": "note-1"}"#),
        ])
        .await;
        let context = hubspot_context(&["Dana Kim", "lee@acme.com", "Sam"]);
        let result = hubspot(&api, "pat-1")
            .log_note(
                &context.attendees,
                &context.meeting_title,
                &context.meeting_date,
                &render_default_summary_body(&context),
            )
            .await
            .unwrap();
        assert_eq!(
            result.message,
            "Logged a note in HubSpot on Dana Kim, lee@acme.com"
        );

        let requests = requests.await.unwrap();
        assert!(requests[0].contains("authorization: Bearer pat-1"));
        assert!(requests[1].contains(r#""operator":"EQ""#));
        let note = &requests[3];
        assert!(note.starts_with("POST /crm/v3/objects/notes "));
        assert!(note.contains(r#""hs_timestamp":"1795186800000""#));
        assert!(note
            .contains("<h2>Renewal call</h2><h2>Decisions</h2><ul><li>Renew for a year</li></ul>"));
        assert!(note.contains(r#"{"id":"12"}"#) && note.contains(r#"{"id":"21"}"#));
        assert!(!note.contains(r#"{"id":"11"}"#) && !note.contains(r#"{"id":"31"}"#));
    }

    #[tokio::test]
    async fn hubspot_needs_an_attendee_who_is_a_contact() {
        let none = hubspot("http://127.0.0.1:9", "t")
            .log_note(&[], "Kickoff", "", "x")
            .await;
        assert!(none.unwrap_err().contains("no calendar attendees"));

        let (api, _requests) = crate::test_http::serve(vec![(200, r#"{"results": []}"#)]).await;
        let missing = hubspot(&api, "t")
            .log_note(&["Pat Doe".to_string()], "Kickoff", "", "x")
            .await;
        assert!(missing.unwrap_err().contains("Pat Doe"));
    }

    fn salesforce(base: &str) -> SalesforceApi {
        SalesforceApi {
            base: base.into(),
            client_id: "key-1".into(),
            client_secret: "secret-1".into(),
        }
    }

    #[tokio::test]
    async fn salesforce_tasks_go_on_attendees_who_are_contacts_or_leads() {
        let (api, requests) = crate::test_http::serve(vec![
            (200, r#"{"access_token": "tok-1"}"#),
            (200, r#"{"records": [{"Id": "003A", "Name": "Dana O'Kim"}]}"#),
            (200, r#"{"records": []}"#),
            (200, r#"{"records": [{"Id": "00QB", "Name": "Lee Park"}]}"#),
            (200, r#"{"records": []}"#),
            (200, r#"{"records": []}"#),
            (
                200,
                r#"[{"id": "00TA", "success": true, "errors": []}, {"id": "00TB", "success": true, "errors": []}]"#,
            ),
        ])
        .await;
        let context = hubspot_context(&["Dana O'Kim", "lee@acme.com", "Sam"]);
        let result = salesforce(&api)
            .log_task(
                &context.attendees,
                &context.meeting_title,
                &context.meeting_date,
                &render_default_summary_body(&context),
            )
            .await
            .unwrap();
        assert_eq!(
            result.message,
            "Logged the meeting in Salesforce on Dana O'Kim, Lee Park"
        );

        let requests = requests.await.unwrap();
        assert!(requests[0].starts_with("POST /services/oauth2/token "));
        assert!(requests[0]
            .contains("grant_type=client_credentials&client_id=key-1&client_secret=secret-1"));
        assert!(requests[1].contains("authorization: Bearer tok-1"));
        assert!(requests[1].contains("FROM+Contact+WHERE+Name+%3D+%27Dana+O%5C%27Kim%27"));
        assert!(
            requests[3].contains("FROM+Lead+WHERE+Email+%3D+%27lee%40acme.com%27+AND+IsConverted")
        );
        let task = &requests[6];
        assert!(task.starts_with("POST /services/data/v62.0/composite/sobjects "));
        assert!(task.contains(r#""allOrNone":true"#) && task.contains(r#""type":"Task""#));
        assert!(task.contains(r#""WhoId":"003A""#) && task.contains(r#""WhoId":"00QB""#));
        assert!(task.contains(r#""Subject":"Meeting: Renewal call""#));
        assert!(task.contains(r#""ActivityDate":"2026-11-20""#));
        assert!(task.contains(r#""Status":"Completed""#));
        assert!(task.contains("## Decisions\\n- Renew for a year"));
    }

    #[tokio::test]
    async fn salesforce_needs_credentials_and_an_attendee_on_record() {
        let none = salesforce("http://127.0.0.1:9")
            .log_task(&[], "Kickoff", "", "x")
            .await;
        assert!(none.unwrap_err().contains("no calendar attendees"));

        let (api, _requests) = crate::test_http::serve(vec![(
            400,
            r#"{"error": "invalid_client", "error_description": "invalid client credentials"}"#,
        )])
        .await;
        let refused = salesforce(&api)
            .log_task(&["Pat Doe".to_string()], "Kickoff", "", "x")
            .await;
        assert!(refused.unwrap_err().contains("invalid client credentials"));

        let (api, _requests) = crate::test_http::serve(vec![
            (200, r#"{"access_token": "t"}"#),
            (200, r#"{"records": []}"#),
            (200, r#"{"records": []}"#),
        ])
        .await;
        let missing = salesforce(&api)
            .log_task(&["Pat Doe".to_string()], "Kickoff", "", "x")
            .await;
        assert!(missing.unwrap_err().contains("Pat Doe"));
    }

    #[test]
    fn salesforce_credentials_accept_a_bare_domain() {
        let integration = |creds: &str| crate::db::Integration {
            id: "i".into(),
            integration_type: "salesforce".into(),
            name: "CRM".into(),
            credentials_json: creds.into(),
            created_at: String::new(),
        };
        let api = SalesforceApi::from_integration(&integration(
            r#"{"domain": "acme.my.salesforce.com/", "client_id": "k", "client_secret": "s"}"#,
        ))
        .unwrap();
        assert_eq!(api.base, "https://acme.my.salesforce.com");
        let missing = SalesforceApi::from_integration(&integration(r#"{"domain": "acme"}"#));
        assert!(missing.err().unwrap().contains("consumer key"));
    }

    #[test]
    fn adf_docs_keep_headings_and_lists() {
        let doc = adf_doc("## Why\n- Ship it\n* Soon\n\nThanks\n#tag");
        let kinds: Vec<_> = doc["content"]
            .as_array()
            .unwrap()
            .iter()
            .map(|n| n["type"].as_str().unwrap())
            .collect();
        assert_eq!(kinds, ["heading", "bulletList", "paragraph", "paragraph"]);
        assert_eq!(doc["content"][0]["attrs"]["level"], 2);
        assert_eq!(
            doc["content"][1]["content"][1]["content"][0]["content"][0]["text"],
            "Soon"
        );
        assert_eq!(doc["content"][3]["content"][0]["text"], "#tag");
    }

    #[test]
    fn linear_ask_falls_back_to_the_workflows_team() {
        let db = crate::db::Database::new_in_memory().unwrap();
        assert_eq!(linear_workflow_target(&db), None);
        let linear = db.create_integration("linear", "Linear", "{}").unwrap();
        db.create_workflow("No team", None, None, &linear.id, "create_issues", "{}")
            .unwrap();
        assert_eq!(linear_workflow_target(&db), None);
        db.create_workflow(
            "Issues",
            None,
            None,
            &linear.id,
            "create_issues",
            r#"{"team_id": " ENG ", "project_id": ""}"#,
        )
        .unwrap();
        assert_eq!(linear_workflow_target(&db), Some(("ENG".into(), None)));
    }

    fn greenhouse(base: &str, user_id: Option<&str>) -> GreenhouseApi {
        GreenhouseApi {
            auth: base.into(),
            api: base.into(),
            client_id: "cid".into(),
            client_secret: "secret".into(),
            user_id: user_id.map(String::from),
        }
    }

    #[tokio::test]
    async fn greenhouse_notes_go_on_attendees_who_are_candidates() {
        let (base, requests) = crate::test_http::serve(vec![
            (
                200,
                r#"{"token_type": "Bearer", "access_token": "at-1", "expires_in": 3600}"#,
            ),
            (
                200,
                r#"[{"id": 41, "first_name": "Dana", "last_name": "Kim"}]"#,
            ),
            (200, "[]"),
            (201, r#"{"id": 9, "candidate_id": 41}"#),
        ])
        .await;
        let attendees = ["dana@example.com", "lee@acme.com", "Sam"].map(String::from);
        let result = greenhouse(&base, Some("77"))
            .log_notes(
                &attendees,
                "Onsite: system design",
                "- Strong on caching",
                "private",
            )
            .await
            .unwrap();
        assert_eq!(result.message, "Added a note in Greenhouse on Dana Kim");

        let requests = requests.await.unwrap();
        assert_eq!(requests.len(), 4);
        let token = &requests[0];
        assert!(token.starts_with("POST /token "));
        assert!(token.contains("authorization: Basic Y2lkOnNlY3JldA=="));
        assert!(token.ends_with("grant_type=client_credentials&sub=77"));
        assert!(requests[1].starts_with("GET /v3/candidates?email=dana%40example.com&"));
        assert!(requests[1].contains("authorization: Bearer at-1"));
        let note = &requests[3];
        assert!(note.starts_with("POST /v3/notes "));
        assert!(note.contains(r#""candidate_id":41"#));
        assert!(note.contains(r#""note_type":"NOTE""#));
        assert!(note.contains(r#""visibility":"private""#));
        assert!(note.contains(r#"Onsite: system design\n\n- Strong on caching"#));
    }

    #[tokio::test]
    async fn greenhouse_needs_an_attendee_who_is_a_candidate() {
        let none = greenhouse("http://127.0.0.1:9", None)
            .log_notes(&[], "x", "x", "private")
            .await
            .unwrap_err();
        assert!(none.contains("no calendar attendees"));

        let (base, requests) =
            crate::test_http::serve(vec![(200, r#"{"access_token": "at-1"}"#), (200, "[]")]).await;
        let attendees = ["pat@example.com".to_string(), "Sam".to_string()];
        let missing = greenhouse(&base, None)
            .log_notes(&attendees, "x", "x", "private")
            .await
            .unwrap_err();
        assert!(missing.contains("Greenhouse candidates"));
        assert!(requests.await.unwrap()[0].ends_with("grant_type=client_credentials"));
    }

    #[tokio::test]
    async fn greenhouse_explains_refused_credentials() {
        let (base, _requests) =
            crate::test_http::serve(vec![(401, r#"{"error": "invalid_client"}"#)]).await;
        let err = greenhouse(&base, None)
            .log_notes(&["pat@example.com".into()], "x", "x", "private")
            .await
            .unwrap_err();
        assert!(err.contains("Greenhouse turned down the client ID and secret"));
    }

    #[test]
    fn greenhouse_visibility_defaults_to_private() {
        assert_eq!(note_visibility(&serde_json::json!({})).unwrap(), "private");
        assert_eq!(
            note_visibility(&serde_json::json!({ "visibility": " public " })).unwrap(),
            "public"
        );
        assert!(note_visibility(&serde_json::json!({ "visibility": "everyone" })).is_err());
        assert!(GreenhouseApi::from_creds(&serde_json::json!({ "client_id": "x" })).is_err());
    }

    #[tokio::test]
    async fn jira_files_one_issue_per_item() {
        let (base, requests) = crate::test_http::serve(vec![
            (201, r#"{"id": "1", "key": "ENG-7"}"#),
            (201, r#"{"id": "2", "key": "ENG-8"}"#),
        ])
        .await;
        let api = JiraApi {
            base: base.clone(),
            email: "pat@acme.com".into(),
            api_token: "tok".into(),
        };
        let issues = [
            JiraIssue {
                summary: "Draft the explainer".into(),
                description: "- by Friday".into(),
                due: Some("2026-12-11".into()),
            },
            JiraIssue {
                summary: "Book the venue".into(),
                description: "x".into(),
                due: None,
            },
        ];
        let links = api.create_issues("ENG", "Task", &issues).await.unwrap();
        assert_eq!(
            links,
            [
                format!("{base}/browse/ENG-7"),
                format!("{base}/browse/ENG-8")
            ]
        );

        let requests = requests.await.unwrap();
        let first = &requests[0];
        assert!(first.starts_with("POST /rest/api/3/issue "));
        assert!(first.contains("authorization: Basic cGF0QGFjbWUuY29tOnRvaw=="));
        assert!(first.contains(r#""project":{"key":"ENG"}"#));
        assert!(first.contains(r#""issuetype":{"name":"Task"}"#));
        assert!(first.contains(r#""duedate":"2026-12-11""#));
        assert!(first.contains(r#""type":"bulletList""#));
        assert!(!requests[1].contains("duedate"));
    }

    #[tokio::test]
    async fn jira_explains_a_refused_token() {
        let (base, _requests) =
            crate::test_http::serve(vec![(401, r#"{"errorMessages": ["nope"]}"#)]).await;
        let api = JiraApi {
            base,
            email: "pat@acme.com".into(),
            api_token: "bad".into(),
        };
        let issue = JiraIssue {
            summary: "x".into(),
            description: "x".into(),
            due: None,
        };
        let err = api
            .create_issues("ENG", "Task", &[issue])
            .await
            .unwrap_err();
        assert!(err.contains("Jira turned down"));
    }

    #[test]
    fn jira_credentials_accept_a_bare_site() {
        let api = JiraApi::from_creds(&serde_json::json!({
            "base_url": "acme.atlassian.net/", "email": "pat@acme.com", "api_token": "t"
        }))
        .unwrap();
        assert_eq!(api.base, "https://acme.atlassian.net");
        let missing = JiraApi::from_creds(&serde_json::json!({ "base_url": "acme.atlassian.net" }));
        assert!(missing.err().unwrap().contains("email"));
    }

    #[test]
    fn notion_blocks_keep_headings_and_lists() {
        let blocks = notion_blocks("## Decisions\n- Ship it\n#### Detail\n#hashtag");
        let kinds: Vec<_> = blocks.iter().map(|b| b["type"].as_str().unwrap()).collect();
        assert_eq!(
            kinds,
            ["heading_2", "bulleted_list_item", "heading_3", "paragraph"]
        );
        assert_eq!(
            blocks[1]["bulleted_list_item"]["rich_text"][0]["text"]["content"],
            "Ship it"
        );
    }

    #[test]
    fn storage_format_keeps_headings_lists_and_escapes() {
        assert_eq!(
            storage_format("## Decisions\n- Ship R&D\n* Defer <calendar>\n\nThanks"),
            "<h2>Decisions</h2><ul><li>Ship R&amp;D</li><li>Defer &lt;calendar&gt;</li></ul><p>Thanks</p>"
        );
        assert_eq!(storage_format("#hashtag"), "<p>#hashtag</p>");
    }

    #[test]
    fn wiki_targets_come_from_the_newest_workflow_naming_a_place() {
        let db = crate::db::Database::new_in_memory().unwrap();
        assert!(Wiki::Confluence.target(&db).is_none());
        let wiki = db.create_integration("confluence", "Wiki", "{}").unwrap();
        db.create_workflow("Notes", None, None, &wiki.id, "create_page", "{}")
            .unwrap();
        assert!(Wiki::Confluence.target(&db).is_none());
        db.create_workflow(
            "Recaps",
            None,
            None,
            &wiki.id,
            "create_page",
            r#"{"space_key": " ENG "}"#,
        )
        .unwrap();
        assert_eq!(Wiki::Confluence.target(&db).unwrap().1, "ENG");
        assert!(Wiki::Notion.target(&db).is_none());
    }

    #[test]
    fn test_xhtml_text_escapes_markup() {
        assert_eq!(xhtml_text("R&D <5 min\nnext"), "R&amp;D &lt;5 min<br/>next");
    }
}
