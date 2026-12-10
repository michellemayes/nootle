import { NOOTLE_PRICE } from "@/components/pricing";

export type Cell = { ok?: boolean; text?: string };

const yes = (text?: string): Cell => ({ ok: true, text });
const no: Cell = { ok: false };
const note = (text: string): Cell => ({ text });

export const columns = ["Nootle", "Granola", "Otter", "Meetily"];

/** `short` rows also appear in the focused home page's Granola comparison. */
export const rows: { label: string; cells: Cell[]; short?: string }[] = [
  { label: "Records without a bot joining the call", cells: [yes(), yes(), note("Desktop app only"), yes()] },
  { label: "Transcription on your Mac", short: "Transcribes on your Mac", cells: [yes(), no, no, yes()] },
  { label: "Tells speakers apart, remembers names", cells: [yes("Free"), note("“Me / Them” on desktop"), yes(), note("Pro")] },
  {
    label: "Any AI, including local models or your Claude / ChatGPT subscription",
    short: "Any AI, local models included",
    cells: [yes(), no, no, yes()],
  },
  {
    label: "Full history as plain files you own",
    cells: [yes(), note("Limited free history; encrypted local cache"), note("Paid plans"), yes()],
  },
  { label: "Answers from your own docs, live in the call", short: "Answers from your docs, mid-call", cells: [yes(), no, no, no] },
  {
    label: "MCP server and CLI for agents",
    cells: [yes("Read-only mode available"), note("MCP on paid plans"), note("MCP (enterprise)"), note("—")],
  },
  { label: "Open source", short: "Open source", cells: [yes("MIT"), no, no, note("Open core")] },
  {
    label: "Price",
    short: "Price",
    cells: [note(NOOTLE_PRICE), note("Free / $14 a month"), note("Free / from $8.33 a month"), note("Free / about $10 a month")],
  },
];

