// Pre-fills a Slack app with the bot scopes Nootle needs, so creating one is
// "Create → Install → copy the token".
const SLACK_MANIFEST = {
  display_information: { name: "Nootle" },
  features: { bot_user: { display_name: "Nootle", always_online: false } },
  oauth_config: { scopes: { bot: ["chat:write", "chat:write.public"] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
};

/**
 * `signIn` marks services that connect in one click through their MCP
 * server. `tokenUrl` opens the page where the user creates a credential to
 * paste instead; `tokenHint` says what to do there.
 */
export const INTEGRATION_TYPES = [
  {
    type: "slack", name: "Slack",
    fields: [{ key: "bot_token", label: "Bot token", placeholder: "xoxb-..." }],
    tokenUrl: `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_MANIFEST))}`,
    tokenHint: "Pick your workspace and create the pre-filled app, click Install to Workspace, then copy the Bot User OAuth Token.",
  },
  {
    type: "notion", name: "Notion", signIn: true,
    fields: [{ key: "api_key", label: "API key", placeholder: "secret_..." }],
    tokenUrl: "https://www.notion.so/profile/integrations",
    tokenHint: "Create an internal integration and copy its secret. Then open your database, choose ••• → Connections, and add the integration.",
  },
  {
    type: "confluence", name: "Confluence", signIn: true,
    fields: [
      { key: "email", label: "Email", placeholder: "user@example.com" },
      { key: "api_token", label: "API token", placeholder: "Enter API token" },
      { key: "base_url", label: "Base URL", placeholder: "https://your-domain.atlassian.net" },
    ],
    tokenUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
    tokenHint: "Create an API token, then enter it with your Atlassian email and your site's URL.",
  },
  {
    type: "github", name: "GitHub",
    fields: [{ key: "token", label: "Token", placeholder: "ghp_..." }],
    tokenUrl: "https://github.com/settings/tokens/new?scopes=repo&description=Nootle",
    tokenHint: "The repo scope is pre-selected. Pick an expiration, generate the token, and copy it.",
  },
  {
    type: "linear", name: "Linear", signIn: true,
    fields: [{ key: "api_key", label: "API key", placeholder: "lin_api_..." }],
    tokenUrl: "https://linear.app/settings/account/security",
    tokenHint: "Under Personal API keys, create a new key and copy it.",
  },
  {
    type: "asana", name: "Asana",
    fields: [{ key: "token", label: "Token", placeholder: "Enter Asana token" }],
    tokenUrl: "https://app.asana.com/0/my-apps",
    tokenHint: "Create a personal access token and copy it.",
  },
  {
    type: "jira", name: "Jira",
    fields: [
      { key: "base_url", label: "Site", placeholder: "acme.atlassian.net" },
      { key: "email", label: "Email", placeholder: "you@acme.com" },
      { key: "api_token", label: "API token", placeholder: "Atlassian API token" },
    ],
    tokenUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
    tokenHint: "Create an API token, then enter it with your Atlassian email and your Jira site.",
  },
  {
    type: "hubspot", name: "HubSpot",
    fields: [{ key: "token", label: "Access token", placeholder: "pat-..." }],
    tokenUrl: "https://developers.hubspot.com/docs/api/private-apps",
    tokenHint: "In HubSpot, open Settings → Integrations → Private Apps, create an app with the crm.objects.contacts read and write scopes, and copy its access token.",
  },
  {
    type: "salesforce", name: "Salesforce",
    fields: [
      { key: "domain", label: "My Domain", placeholder: "acme.my.salesforce.com" },
      { key: "client_id", label: "Key", placeholder: "Consumer key (3MVG9...)" },
      { key: "client_secret", label: "Secret", placeholder: "Consumer secret" },
    ],
    tokenUrl: "https://developer.salesforce.com/blogs/2023/03/using-the-client-credentials-flow-for-easier-api-authentication",
    tokenHint: "In Setup → External Client App Manager, create an app with the api scope and the client credentials flow on. Under its policies, pick a run-as user who can read contacts and leads and create tasks, then copy the consumer key and secret.",
  },
  {
    type: "greenhouse", name: "Greenhouse",
    fields: [
      { key: "client_id", label: "Client ID", placeholder: "Harvest V3 (OAuth) client ID" },
      { key: "client_secret", label: "Secret", placeholder: "Client secret" },
      { key: "user_id", label: "User ID", placeholder: "Write notes as this user (optional)", optional: true },
    ],
    tokenUrl: "https://harvestdocs.greenhouse.io/docs/authentication",
    tokenHint: "In Greenhouse's API Credentials page, create Harvest V3 (OAuth) credentials with the harvest:candidates:list and harvest:notes:create scopes, and copy the client ID and secret.",
  },
  { type: "email", name: "Email", fields: [] },
  { type: "obsidian", name: "Obsidian", fields: [{ key: "vault_path", label: "Vault path", placeholder: "/path/to/vault" }] },
] as const;

/** Whether every credential field the service needs has a value. */
export function credentialsFilled(
  intType: (typeof INTEGRATION_TYPES)[number],
  values: Record<string, string | undefined>,
): boolean {
  return intType.fields.every((f) => ("optional" in f && f.optional) || values[f.key]?.trim());
}

export const ACTION_TYPES_BY_INTEGRATION: Record<string, { value: string; label: string; configFields: { key: string; label: string; placeholder: string; required: boolean }[] }[]> = {
  slack: [{ value: "post_summary", label: "Post summary", configFields: [
    { key: "channel", label: "Channel", placeholder: "#general", required: true },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
    { key: "message_template", label: "Message template", placeholder: "Optional custom template", required: false },
  ] }],
  notion: [{ value: "create_page", label: "Create page", configFields: [
    { key: "database_id", label: "Database ID", placeholder: "Enter Notion database ID", required: true },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
  ] }],
  confluence: [{ value: "create_page", label: "Create page", configFields: [
    { key: "space_key", label: "Space key", placeholder: "e.g. ENG", required: true },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
  ] }],
  github: [{ value: "create_issues", label: "Create issues", configFields: [
    { key: "repo", label: "Repository", placeholder: "owner/repo", required: true },
    { key: "description_prompt", label: "Description prompt", placeholder: "Describe what info should be in each issue (e.g. 'Include the action item, why it matters, and any related decisions')", required: false },
  ] }],
  linear: [{ value: "create_issues", label: "Create issues", configFields: [
    { key: "team_id", label: "Team ID", placeholder: "Enter Linear team ID", required: true },
    { key: "project_id", label: "Project ID", placeholder: "Optional project ID", required: false },
    { key: "description_prompt", label: "Description prompt", placeholder: "Describe what info should be in each issue (e.g. 'Include the action item, why it matters, and any related decisions')", required: false },
  ] }],
  asana: [{ value: "create_tasks", label: "Create tasks", configFields: [
    { key: "project_id", label: "Project ID", placeholder: "Enter Asana project ID", required: true },
    { key: "description_prompt", label: "Description prompt", placeholder: "Describe what info should be in each task (e.g. 'Include the action item, why it matters, and any related decisions')", required: false },
  ] }],
  jira: [{ value: "create_issues", label: "Create issues", configFields: [
    { key: "project_key", label: "Project key", placeholder: "e.g. ENG", required: true },
    { key: "issue_type", label: "Issue type", placeholder: "Task", required: false },
    { key: "description_prompt", label: "Description prompt", placeholder: "Describe what info should be in each issue (e.g. 'Include the action item, why it matters, and any related decisions')", required: false },
  ] }],
  hubspot: [{ value: "log_notes", label: "Log notes on contacts", configFields: [
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
  ] }],
  salesforce: [{ value: "log_tasks", label: "Log tasks on contacts and leads", configFields: [
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
  ] }],
  greenhouse: [{ value: "log_notes", label: "Add notes on candidates", configFields: [
    { key: "visibility", label: "Visibility", placeholder: "private, public or admin_only (default private)", required: false },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
  ] }],
  email: [{ value: "generate_draft", label: "Generate draft", configFields: [
    { key: "subject", label: "Subject", placeholder: "Optional subject line", required: false },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
    { key: "body", label: "Body", placeholder: "Defaults to {{template_summary}} when a source template is set, otherwise {{summary}} + action items", required: false },
  ] }],
  obsidian: [{ value: "create_note", label: "Create note", configFields: [
    { key: "subfolder", label: "Subfolder", placeholder: "Meetings", required: true },
    { key: "template_id", label: "Source template", placeholder: "Use this template's summary as {{template_summary}}", required: false },
    { key: "filename_template", label: "Filename template", placeholder: "{{date}} - {{title}}", required: false },
    { key: "note_template", label: "Note template", placeholder: "Optional custom template", required: false },
  ] }],
};
