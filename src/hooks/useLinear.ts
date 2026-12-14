import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LinearTicket, LinearTeam, LinearProject } from "@/types";

export function useLinearTickets(meetingId: string) {
  const [tickets, setTickets] = useState<LinearTicket[]>([]);

  const refresh = useCallback(async () => {
    await invoke<LinearTicket[]>("get_linear_tickets", { meetingId }).then(setTickets, () => {});
  }, [meetingId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const createTicket = useCallback(
    async (
      summaryId: string,
      teamId: string,
      projectId: string | null,
      provider: string,
      model: string,
    ) => {
      const ticket = await invoke<LinearTicket>("create_linear_ticket", {
        summaryId,
        teamId,
        projectId,
        provider,
        model,
      });
      await refresh();
      return ticket;
    },
    [refresh],
  );

  return { tickets, createTicket };
}

export function useLinearTeams() {
  const [teams, setTeams] = useState<LinearTeam[]>([]);

  const fetchTeams = useCallback(async () => {
    await invoke<LinearTeam[]>("list_linear_teams").then(setTeams, () => {});
  }, []);

  return { teams, fetchTeams };
}

export function useLinearProjects(teamId: string | null) {
  const [projects, setProjects] = useState<LinearProject[]>([]);

  useEffect(() => {
    if (!teamId) {
      setProjects([]);
      return;
    }
    invoke<LinearProject[]>("list_linear_projects", { teamId }).then(setProjects, () => {});
  }, [teamId]);

  return { projects };
}

export function useLinearSettings() {
  const [defaultTeamId, setDefaultTeamId] = useState<string | null>(null);
  const [defaultProjectId, setDefaultProjectId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const teamId = await invoke<string | null>("get_linear_setting", {
        key: "default_team_id",
      });
      const projectId = await invoke<string | null>("get_linear_setting", {
        key: "default_project_id",
      });
      setDefaultTeamId(teamId);
      setDefaultProjectId(projectId);
    })();
  }, []);

  return { defaultTeamId, defaultProjectId };
}
