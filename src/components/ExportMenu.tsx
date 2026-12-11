import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { Download } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/Toaster";
import type { Meeting } from "@/types";

const FORMATS = [
  { format: "md", label: "Markdown", hint: "Summaries, action items, notes, transcript" },
  { format: "txt", label: "Transcript", hint: "Plain text with timestamps" },
  { format: "srt", label: "Subtitles (SRT)", hint: "For video players and editors" },
  { format: "vtt", label: "Subtitles (WebVTT)", hint: "For the web, with speaker names" },
] as const;

/** Characters macOS Finder or other apps choke on in a file name. */
const fileSafe = (title: string) => title.replace(/[/\\:*?"<>|]+/g, "-").trim() || "Meeting";

/** Save a meeting to a file in one of the formats `export_meeting` writes. A submenu of the meeting's More menu. */
export function ExportSubmenu({ meeting }: { meeting: Meeting }) {
  const exportAs = async (format: string) => {
    const path = await save({
      defaultPath: `${fileSafe(meeting.title)}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!path) return;
    try {
      await invoke("export_meeting", { meetingId: meeting.id, format, path });
      toast(`Saved to ${path}`);
    } catch (err) {
      toast(`Export failed: ${err}`);
    }
  };

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Download />
        Export
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        {FORMATS.map(({ format, label, hint }) => (
          <DropdownMenuItem key={format} onClick={() => exportAs(format)}>
            <span className="flex flex-col">
              <span>{label}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
