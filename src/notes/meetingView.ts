import type { NavigateFunction } from "react-router-dom";

const KEY = "notes_meeting_view";

/** Whether the meetings were last shown as a grid in the document pane, the way Classic remembers its grid/list toggle. */
export function prefersMeetingGrid() {
  try {
    return localStorage.getItem(KEY) === "grid";
  } catch {
    return false;
  }
}

function remember(view: "grid" | "list") {
  try {
    localStorage.setItem(KEY, view);
  } catch {}
}

export function openMeetingGrid(navigate: NavigateFunction) {
  remember("grid");
  navigate("/grid");
}

export function closeMeetingGrid(navigate: NavigateFunction) {
  remember("list");
  navigate("/");
}
