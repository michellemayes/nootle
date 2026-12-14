use crate::http::CLIENT;
use crate::workflows::looks_like_uuid;
use serde::{Deserialize, Serialize};

/// A Linear key pasted in Settings, if there is one.
fn pasted_key(db: &crate::db::Database) -> Result<Option<String>, String> {
    Ok(db
        .get_linear_setting("api_key")
        .map_err(|e| e.to_string())?
        .filter(|k| !k.is_empty()))
}

/// Whether Linear is connected, by a pasted key or the integration.
pub fn is_connected(db: &crate::db::Database) -> bool {
    matches!(pasted_key(db), Ok(Some(_)))
        || matches!(db.get_integration_by_type("linear"), Ok(Some(_)))
}

const LINEAR_API_URL: &str = "https://api.linear.app/graphql";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinearTeam {
    pub id: String,
    pub name: String,
    pub key: String,
}

/// A Linear setting, if it's set to something.
pub fn default_setting(db: &crate::db::Database, key: &str) -> anyhow::Result<Option<String>> {
    Ok(db.get_linear_setting(key)?.filter(|v| !v.is_empty()))
}

/// No default team, and more than one team (or none) to choose from.
#[derive(Debug)]
pub struct NoTeam(pub Vec<LinearTeam>);

impl std::fmt::Display for NoTeam {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.0.is_empty() {
            return f.write_str("Nootle can't see any Linear teams. Reconnect Linear.");
        }
        let names: Vec<&str> = self.0.iter().map(|t| t.name.as_str()).collect();
        write!(f, "Choose a Linear team: {}", names.join(", "))
    }
}

impl std::error::Error for NoTeam {}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinearProject {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinearIssueResult {
    pub id: String,
    pub identifier: String,
    pub url: String,
    pub title: String,
}

#[derive(Deserialize)]
struct GqlResponse<T> {
    data: Option<T>,
    errors: Option<Vec<GqlError>>,
}

#[derive(Deserialize)]
struct GqlError {
    message: String,
}

#[derive(Deserialize)]
struct TeamsData {
    teams: Nodes<LinearTeam>,
}

#[derive(Deserialize)]
struct Nodes<T> {
    nodes: Vec<T>,
}

#[derive(Deserialize)]
struct ProjectsData {
    projects: Nodes<LinearProject>,
}

#[derive(Deserialize)]
struct IssueCreateData {
    #[serde(rename = "issueCreate")]
    issue_create: IssueCreatePayload,
}

#[derive(Deserialize)]
struct IssueCreatePayload {
    success: bool,
    issue: Option<LinearIssueResult>,
}

/// Linear over either connection: the GraphQL API with a pasted key, or
/// Linear's MCP server after a one-click sign-in.
pub enum Linear {
    /// A personal API key. Linear wants it as the bare `Authorization`
    /// header, without a `Bearer` prefix.
    Api(String),
    Mcp(crate::connectors::Session),
}

impl Linear {
    /// Linear as the user connected it: a key pasted in Settings, or the
    /// Linear integration.
    pub async fn connected(db: &crate::db::Database) -> Result<Self, String> {
        if let Some(key) = pasted_key(db)? {
            return Ok(Self::Api(key));
        }
        let integration = db
            .get_integration_by_type("linear")
            .map_err(|e| e.to_string())?
            .ok_or("Linear isn't connected. Connect it in Settings > Integrations.")?;
        Self::for_integration(db, &integration).await
    }

    /// Where new issues go: the default team and project from Settings,
    /// else the team and project of the newest Linear workflow, else the
    /// only team there is. Fails with [`NoTeam`] when none of those decide.
    pub async fn defaults(
        &self,
        db: &crate::db::Database,
    ) -> anyhow::Result<(String, Option<String>)> {
        let project = default_setting(db, "default_project_id")?;
        if let Some(team) = default_setting(db, "default_team_id")? {
            return Ok((team, project));
        }
        if let Some((team, project)) = crate::workflows::linear_workflow_target(db) {
            return Ok((
                self.team_id(&team).await.map_err(anyhow::Error::msg)?,
                project,
            ));
        }
        let mut teams = self.list_teams().await.map_err(anyhow::Error::msg)?;
        if teams.len() == 1 {
            return Ok((teams.remove(0).id, project));
        }
        Err(NoTeam(teams).into())
    }

    pub async fn for_integration(
        db: &crate::db::Database,
        integration: &crate::db::Integration,
    ) -> Result<Self, String> {
        let creds = crate::workflows::parse_creds(integration)?;
        if crate::connectors::is_mcp(&creds) {
            return crate::connectors::Session::open(db, integration)
                .await
                .map(Self::Mcp);
        }
        creds["api_key"]
            .as_str()
            .filter(|k| !k.is_empty())
            .map(|k| Self::Api(k.to_string()))
            .ok_or_else(|| "Missing api_key in Linear credentials".to_string())
    }

    pub async fn list_teams(&self) -> Result<Vec<LinearTeam>, String> {
        let session = match self {
            Self::Api(key) => return list_teams(key).await.map_err(|e| e.to_string()),
            Self::Mcp(session) => session,
        };
        let result = session
            .call("list_teams", serde_json::json!({ "limit": 250 }))
            .await?;
        Ok(crate::connectors::find_records(&result, &["id", "name"])
            .into_iter()
            .map(|t| LinearTeam {
                id: str_field(t, "id"),
                name: str_field(t, "name"),
                key: str_field(t, "key"),
            })
            .collect())
    }

    pub async fn list_projects(&self, team_id: &str) -> Result<Vec<LinearProject>, String> {
        let session = match self {
            Self::Api(key) => return list_projects(key, team_id).await.map_err(|e| e.to_string()),
            Self::Mcp(session) => session,
        };
        let result = session
            .call(
                "list_projects",
                serde_json::json!({ "team": team_id, "limit": 250 }),
            )
            .await?;
        Ok(crate::connectors::find_records(&result, &["id", "name"])
            .into_iter()
            .map(|p| LinearProject {
                id: str_field(p, "id"),
                name: str_field(p, "name"),
            })
            .collect())
    }

    pub async fn create_issue(
        &self,
        team_id: &str,
        project_id: Option<&str>,
        title: &str,
        description: &str,
        due: Option<&str>,
    ) -> Result<LinearIssueResult, String> {
        let issue = IssueInput {
            team_id,
            project_id,
            title,
            description,
            due: due.filter(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok()),
        };
        let session = match self {
            Self::Api(key) => return create_issue(key, &issue).await.map_err(|e| e.to_string()),
            Self::Mcp(session) => session,
        };
        let result = session.call("save_issue", issue.mcp_args()).await?;
        let field = |key| crate::connectors::find_str(&result, key).unwrap_or_default();
        Ok(LinearIssueResult {
            id: field("id"),
            identifier: field("identifier"),
            url: field("url"),
            title: title.to_string(),
        })
    }

    /// `input` as a team ID: kept when it already is one, else looked up.
    pub async fn team_id(&self, input: &str) -> Result<String, String> {
        if looks_like_uuid(input) {
            Ok(input.to_string())
        } else {
            self.resolve_team_id(input).await
        }
    }

    /// Resolves a team key (e.g. "MIC"), name, or ID to the team's ID.
    pub async fn resolve_team_id(&self, input: &str) -> Result<String, String> {
        let teams = self
            .list_teams()
            .await
            .map_err(|e| format!("Failed to look up Linear team: {e}"))?;
        let needle = input.to_ascii_lowercase();
        teams
            .into_iter()
            .find(|t| {
                t.id == input
                    || t.key.to_ascii_lowercase() == needle
                    || t.name.to_ascii_lowercase() == needle
            })
            .map(|t| t.id)
            .ok_or_else(|| {
                format!(
                    "No Linear team matched '{input}'. Use the team key (e.g. MIC), name, or UUID."
                )
            })
    }
}

fn str_field(map: &serde_json::Map<String, serde_json::Value>, key: &str) -> String {
    map.get(key)
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string()
}

/// Sends a GraphQL request with a pasted key and returns its data.
async fn graphql<T: serde::de::DeserializeOwned>(
    api_key: &str,
    body: serde_json::Value,
) -> anyhow::Result<T> {
    let resp = CLIENT
        .post(LINEAR_API_URL)
        .header("Authorization", api_key)
        .json(&body)
        .send()
        .await?
        .json::<GqlResponse<T>>()
        .await?;
    if let Some(errs) = resp.errors {
        let err = errs
            .into_iter()
            .map(|e| e.message)
            .collect::<Vec<_>>()
            .join("; ");
        anyhow::bail!("Linear API error: {}", err);
    }
    resp.data
        .ok_or_else(|| anyhow::anyhow!("No data in response"))
}

async fn list_teams(api_key: &str) -> anyhow::Result<Vec<LinearTeam>> {
    let body = serde_json::json!({
        "query": "{ teams { nodes { id name key } } }"
    });
    Ok(graphql::<TeamsData>(api_key, body).await?.teams.nodes)
}

async fn list_projects(api_key: &str, team_id: &str) -> anyhow::Result<Vec<LinearProject>> {
    let query = r#"query ListProjects($teamId: String!) { projects(filter: { accessibleTeams: { id: { eq: $teamId } } }) { nodes { id name } } }"#;
    let body = serde_json::json!({
        "query": query,
        "variables": { "teamId": team_id }
    });
    Ok(graphql::<ProjectsData>(api_key, body).await?.projects.nodes)
}

/// A new issue: where it goes, what it says and when it's due.
struct IssueInput<'a> {
    team_id: &'a str,
    project_id: Option<&'a str>,
    title: &'a str,
    description: &'a str,
    due: Option<&'a str>,
}

impl IssueInput<'_> {
    fn graphql_input(&self) -> serde_json::Value {
        self.with_optional(
            serde_json::json!({
                "teamId": self.team_id,
                "title": self.title,
                "description": self.description,
            }),
            "projectId",
        )
    }

    fn mcp_args(&self) -> serde_json::Value {
        self.with_optional(
            serde_json::json!({
                "title": self.title,
                "team": self.team_id,
                "description": self.description,
            }),
            "project",
        )
    }

    /// `fields` with the project under `project_key` and the due date, when set.
    fn with_optional(&self, mut fields: serde_json::Value, project_key: &str) -> serde_json::Value {
        if let Some(pid) = self.project_id {
            fields[project_key] = serde_json::json!(pid);
        }
        if let Some(due) = self.due {
            fields["dueDate"] = serde_json::json!(due);
        }
        fields
    }
}

async fn create_issue(api_key: &str, issue: &IssueInput<'_>) -> anyhow::Result<LinearIssueResult> {
    let body = serde_json::json!({
        "query": "mutation CreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier url title } } }",
        "variables": { "input": issue.graphql_input() }
    });
    let data = graphql::<IssueCreateData>(api_key, body).await?;
    if !data.issue_create.success {
        anyhow::bail!("Linear issue creation failed");
    }
    data.issue_create
        .issue
        .ok_or_else(|| anyhow::anyhow!("No issue returned"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn issues_carry_their_due_date_both_ways() {
        let issue = IssueInput {
            team_id: "team-1",
            project_id: Some("proj-1"),
            title: "Draft the explainer",
            description: "x",
            due: Some("2026-12-11"),
        };
        let gql = issue.graphql_input();
        assert_eq!(
            (&gql["teamId"], &gql["projectId"], &gql["dueDate"]),
            (&"team-1".into(), &"proj-1".into(), &"2026-12-11".into())
        );
        let mcp = issue.mcp_args();
        assert_eq!(
            (&mcp["team"], &mcp["project"], &mcp["dueDate"]),
            (&"team-1".into(), &"proj-1".into(), &"2026-12-11".into())
        );

        let undated = IssueInput {
            due: None,
            project_id: None,
            ..issue
        };
        assert!(undated.graphql_input().get("dueDate").is_none());
        assert!(undated.mcp_args().get("project").is_none());
    }
}
