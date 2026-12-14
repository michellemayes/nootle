import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

import { SettingRow } from "@/components/SettingRow";
import { toast } from "@/components/Toaster";
import { Select } from "@/components/ui/select";
import type { LinearTeam } from "@/types";

/** Where Ask Nootle and new tickets file Linear issues. Hidden until Linear answers with its teams. */
export function LinearTeamSetting() {
  const [teams, setTeams] = useState<LinearTeam[] | null>(null);
  const [teamId, setTeamId] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([
      invoke<LinearTeam[]>("list_linear_teams"),
      invoke<string | null>("get_linear_setting", { key: "default_team_id" }),
    ]).then(
      ([teams, saved]) => {
        if (!live) return;
        setTeams(teams);
        setTeamId(saved || (teams.length === 1 ? teams[0].id : ""));
      },
      () => live && setTeams(null),
    );
    return () => {
      live = false;
    };
  }, []);

  if (!teams?.length) return null;

  const choose = async (id: string) => {
    const previous = teamId;
    setTeamId(id);
    try {
      await invoke("set_linear_setting", { key: "default_team_id", value: id });
      await invoke("set_linear_setting", { key: "default_project_id", value: "" });
    } catch (err) {
      setTeamId(previous);
      toast(`Couldn't save the Linear team: ${err}`);
    }
  };

  return (
    <SettingRow
      nested
      className="mt-3"
      label="Default team"
      control={
        <Select
          size="sm"
          containerClassName="w-48"
          value={teamId}
          onChange={(e) => choose(e.target.value)}
          aria-label="Default Linear team"
        >
          {!teamId && (
            <option value="" disabled>
              Choose a team
            </option>
          )}
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </Select>
      }
    />
  );
}
