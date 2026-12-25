/**
 * Checks that every page fits the window at the sizes people actually use,
 * from the narrowest window Nootle allows up to a large display.
 *
 *   pnpm check:layout                 # every page at every size
 *   pnpm check:layout --shots out/    # also save a screenshot of each
 *   pnpm check:layout --only /chat    # just the pages whose name or route contains "/chat"
 *   pnpm check:layout --shots out/ --theme dark --sizes default,narrow --scale 2   # PR screenshots
 *   pnpm check:layout --layout notes  # just the Notes layout (or classic); both by default
 *
 * It boots the real frontend against the demo library (see app.mjs) and, for
 * each page and window size, fails on content you can't fully see or reach:
 * cut off by the window or by a container that doesn't scroll, pushing a pane
 * into scrolling sideways, or spilling out of a bordered box such as a card.
 * Truncation with an ellipsis is fine. CI runs it, so a new feature that only
 * fits at the size it was built at fails the PR. Run locally, a last pass at
 * the smallest size gives every list an entry with very long names.
 *
 * Mark an element `data-layout-ignore` when clipping it is the point (an
 * off-screen panel, a decorative bleed), and `data-layout-scroll-x` when it
 * scrolls sideways on purpose (a wide table).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  emitLiveSnapshots,
  emitLiveTranscript,
  launchBrowser,
  newDemoContext,
  openPage,
  reloadAt,
  repoRoot,
  startDevServer,
} from "./app.mjs";

const tauriWindow = JSON.parse(
  await readFile(path.join(repoRoot, "src-tauri/tauri.conf.json"), "utf8"),
).app.windows[0];

/**
 * Window sizes: the smallest window Nootle allows, either side of the
 * sidebar's compact width (COMPACT_WIDTH in src/lib/layout.ts, 800 px), a
 * short laptop window, the default window, and a large display.
 */
const VIEWPORTS = [
  { name: "min", width: tauriWindow.minWidth, height: tauriWindow.minHeight },
  { name: "narrow", width: 480, height: 700 },
  { name: "compact", width: 720, height: 640 },
  { name: "short", width: 900, height: 600 },
  { name: "default", width: 1200, height: 800 },
  { name: "wide", width: 1920, height: 1080 },
];

/** Runs on your machine only, so it adds no GitHub Actions minutes. */
const LONG_NAMES_VIEWPORT = { name: "min-long-names", width: tauriWindow.minWidth, height: tauriWindow.minHeight, longNames: true };

/**
 * Runs in the page before the app boots: adds an entry with very long names
 * to every list the demo library serves, since a short demo name hides a
 * field or picker that grows with its text.
 */
function addLongNames() {
  const LONG = "Maximiliana Alexandra Featherstonehaugh-Montgomery de la Cruz";
  for (const list of Object.values(window.__NOOTLE_FIXTURES__ ?? {})) {
    if (!Array.isArray(list) || !list[0] || typeof list[0] !== "object") continue;
    const entry = structuredClone(list[0]);
    for (const key of ["title", "name", "owner", "assignee", "content", "meeting_title"]) {
      if (typeof entry[key] === "string") entry[key] = `${LONG} ${entry[key]}`;
    }
    if (typeof entry.id === "string") entry.id += "-long";
    list.push(entry);
  }
}

/** Every top-level page, driven into its busiest state. */
const PAGES = [
  { route: "/", ready: "text=Design Review — Onboarding Flow" },
  {
    name: "library-digest-yesterday",
    route: "/",
    ready: "role=tab[name='Yesterday']",
    async prepare(page) {
      await page.getByRole("tab", { name: "Yesterday" }).click();
      await page.getByText("Split the transcription worker refactor into two tickets").waitFor();
    },
  },
  {
    name: "library-year-in-review",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      // The button only shows through the holidays.
      await reloadAt(page, "2026-12-10T17:00:00Z", "text=Design Review — Onboarding Flow");
      await page.getByRole("button", { name: "Your 2026 in meetings" }).click();
      await page.getByText("Busiest:").waitFor();
    },
  },
  {
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      const show = page.getByTitle("Show transcript");
      if (await show.isVisible()) await show.click();
    },
  },
  {
    name: "meeting-summary-tabs",
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      await page.getByRole("button", { name: "A follow-up email" }).click();
      await page.getByRole("tab", { name: /Follow-up/ }).first().waitFor();
    },
  },
  {
    name: "meeting-more-menu",
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Export" }).click();
      await page.getByRole("menuitem", { name: /Markdown/ }).waitFor();
    },
  },
  {
    name: "meeting-workflows",
    route: "/meeting/m1",
    ready: "role=tab[name='Workflows']",
    async prepare(page) {
      await page.getByRole("tab", { name: "Workflows" }).click();
    },
  },
  {
    name: "meeting-workflows-no-runs",
    route: "/meeting/m2",
    ready: "role=tab[name='Workflows']",
    async prepare(page) {
      await page.getByRole("tab", { name: "Workflows" }).click();
    },
  },
  {
    name: "meeting-ask",
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      await page.getByRole("button", { name: "Ask Nootle" }).click();
    },
  },
  {
    name: "meeting-note-suggestion",
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      await page.getByRole("tab", { name: "Notes" }).click();
      await page.locator(".tiptap").click();
      await page.keyboard.type("Calendar access");
      await page.locator(".note-ghost").waitFor();
    },
  },
  {
    name: "library-chat",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      const open = page.getByRole("button", { name: "Ask anything" });
      if (await open.isVisible()) await open.click();
    },
  },
  {
    name: "meeting-chat-linear",
    route: "/meeting/m1",
    ready: "role=tab[name='Summaries']",
    async prepare(page) {
      const open = page.getByRole("button", { name: "Ask Nootle" });
      if (!(await open.isVisible())) return;
      await open.click();
      const input = page.getByPlaceholder("Ask about this meeting…");
      await input.fill("File a Linear issue for Karen to write the explainer copy");
      await input.press("Enter");
      await page.getByRole("list", { name: "Ready to send" }).waitFor();
    },
  },
  { route: "/insights", ready: "text=Draft two copy variants for the permissions explainer" },
  { route: "/people", ready: "h1" },
  { route: "/chat", ready: "text=Onboarding drop-off" },
  { route: "/knowledge", ready: "h1" },
  {
    route: "/recording",
    ready: "text=Live transcript",
    prepare: emitLiveTranscript,
  },
  {
    name: "recording-note-suggestion",
    route: "/recording",
    ready: "text=Live transcript",
    async prepare(page) {
      await emitLiveTranscript(page);
      const notes = page.getByLabel("Meeting notes");
      await notes.fill("Permissions screen\nOpen questions: who owns the copy?");
      await notes.evaluate((el) => el.setSelectionRange(18, 18));
      await page.keyboard.type(" ");
      await page.keyboard.press("Backspace");
      await page.locator(".note-ghost").waitFor();
    },
  },
  {
    name: "recording-snapshots",
    route: "/recording",
    ready: "text=Live transcript",
    async prepare(page) {
      await emitLiveTranscript(page);
      await emitLiveSnapshots(page);
      await page.getByRole("list", { name: "Snapshots so far" }).waitFor();
    },
  },
  {
    name: "recording-live-assist-wide",
    route: "/recording",
    ready: "text=Live transcript",
    async prepare(page) {
      await emitLiveTranscript(page);
      const handle = page.getByRole("separator", { name: "Resize Live Assist" });
      if (await handle.isVisible()) {
        await handle.focus();
        for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowLeft");
      }
    },
  },
  {
    name: "recording-live-assist-playbook",
    route: "/recording",
    ready: "text=Live transcript",
    async prepare(page) {
      await emitLiveTranscript(page);
      const tab = page.getByRole("radio", { name: /Playbook/ });
      if (!(await tab.isVisible())) return;
      await tab.click();
      await page.getByText("3 of 5 covered").waitFor();
    },
  },
  { name: "live-assist-window", route: "/liveassist.html", ready: "text=Live Assist" },
  { route: "/templates", ready: "text=Standard Summary" },
  { route: "/settings", ready: "h1" },
  { route: "/whats-new", ready: "h1" },
  { name: "settings-api-keys", route: "/settings?tab=api-keys", ready: "text=Custom endpoint" },
  { name: "settings-models", route: "/settings?tab=models", ready: "text=Cloud transcription" },
  {
    name: "meeting-share-all",
    route: "/meeting/m1?mockConnector=1&mockShareAll=1",
    ready: "text=Design Review",
    async prepare(page) {
      await page.getByRole("button", { name: "Shared" }).click();
      await page.getByText("Shared with AI", { exact: true }).waitFor();
    },
  },
  {
    name: "settings-ai-connector-share-all",
    route: "/settings?tab=integrations&mockConnector=1",
    ready: "text=Share all meetings",
    async prepare(page) {
      await page.getByRole("switch", { name: "Share all meetings" }).click();
      await page.getByText("Include transcripts").waitFor();
    },
  },
  { name: "settings-plan", route: "/settings?tab=plan", ready: "text=Invite friends" },
  { name: "settings-plan-ended", route: "/settings?tab=plan&mockPlan=trial-ended", ready: "text=Your Pro trial ended" },
  { name: "settings-plan-pro", route: "/settings?tab=plan&mockPlan=pro-yearly", ready: "text=Months earned" },
  {
    name: "upgrade-dialog",
    route: "/settings?tab=plan&mockPlan=trial-ended",
    ready: "text=Your Pro trial ended",
    async prepare(page) {
      await page.getByRole("button", { name: "Upgrade", exact: true }).click();
      await page.getByRole("button", { name: "Continue to checkout" }).waitFor();
    },
  },
  {
    name: "recording-live-assist-locked",
    route: "/recording?mockPlan=trial-ended",
    ready: "text=Live transcript",
    prepare: emitLiveTranscript,
  },
  { route: "/help", ready: "h1" },
  {
    name: "help-mcp",
    route: "/help",
    ready: "h1",
    async prepare(page) {
      await page.getByRole("tab", { name: "MCP server" }).click();
    },
  },
  {
    name: "help-cli",
    route: "/help",
    ready: "h1",
    async prepare(page) {
      await page.getByRole("tab", { name: "CLI tool" }).click();
      await page.locator("#all-commands").scrollIntoViewIfNeeded();
    },
  },
  {
    name: "help-llm-providers",
    route: "/help",
    ready: "h1",
    async prepare(page) {
      await page.getByRole("tab", { name: "LLM providers" }).click();
    },
  },
];

const NOTES_MEETING_READY = "main >> text=Design Review — Onboarding Flow";

/**
 * The Notes layout (Settings → Layout): its own home, meeting and recording
 * documents, and the other pages as they render in its document pane.
 */
const NOTES_PAGES = [
  { name: "notes-home", route: "/", ready: "text=Design Review — Onboarding Flow" },
  {
    name: "notes-search",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("searchbox", { name: "Search meetings" }).fill("sprint");
    },
  },
  {
    name: "notes-menu",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("button", { name: "More" }).first().click();
      await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).waitFor();
    },
  },
  {
    name: "notes-home-digest-yesterday",
    route: "/today",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("tab", { name: "Yesterday" }).click();
      await page.getByText("Split the transcription worker refactor into two tickets").waitFor();
    },
  },
  {
    name: "notes-year-in-review",
    route: "/today",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await reloadAt(page, "2026-12-10T17:00:00Z", "role=button[name='Your 2026 in meetings']");
      await page.getByRole("button", { name: "Your 2026 in meetings" }).click();
      await page.getByText("Busiest:").waitFor();
    },
  },
  {
    name: "notes-context-menu",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      const row = page.locator("nav[aria-label='Meetings'] a", { hasText: "Sprint Planning" });
      await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await row.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Pin to top" }).waitFor();
    },
  },
  {
    name: "notes-row-labels",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      const row = page.locator("nav[aria-label='Meetings'] a", { hasText: "Sprint Planning" });
      await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await row.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Labels…" }).click();
      await page.getByRole("dialog").waitFor();
    },
  },
  {
    name: "notes-menu-model",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("button", { name: "More" }).first().click();
      await page.getByRole("menuitem", { name: /^Model/ }).click();
      await page.getByRole("menuitem", { name: "Manage models…" }).waitFor();
    },
  },
  {
    name: "notes-label-filter",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("button", { name: "More" }).first().click();
      await page.getByRole("menuitem", { name: "Filter by label" }).click();
      await page.locator("[role='menu'] [role='menu'] [role='menuitem']").first().click();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Clear label filter" }).waitFor();
    },
  },
  {
    name: "notes-archived",
    route: "/",
    ready: "text=Design Review — Onboarding Flow",
    async prepare(page) {
      await page.getByRole("button", { name: "More" }).first().click();
      await page.getByRole("menuitem", { name: "Show archived" }).click();
      await page.getByRole("button", { name: "Archived" }).waitFor();
    },
  },
  {
    name: "notes-upcoming-brief",
    route: "/upcoming/ev-sync",
    ready: "main >> text=Weekly Product Sync",
    async prepare(page) {
      await page.getByText("What to cover").waitFor();
    },
  },
  { name: "notes-meeting", route: "/meeting/m1", ready: NOTES_MEETING_READY },
  {
    name: "notes-recording",
    route: "/recording",
    ready: "main [aria-label='Meeting title']",
    prepare: emitLiveTranscript,
  },
  { name: "notes-insights", route: "/insights", ready: "text=Draft two copy variants for the permissions explainer" },
  { name: "notes-people", route: "/people", ready: "h1" },
  { name: "notes-chat", route: "/chat", ready: "text=Onboarding drop-off" },
  { name: "notes-knowledge", route: "/knowledge", ready: "h1" },
  { name: "notes-templates", route: "/templates", ready: "text=Standard Summary" },
  { name: "notes-settings", route: "/settings", ready: "text=Layout" },
  { name: "notes-help", route: "/help", ready: "h1" },
  { name: "notes-whats-new", route: "/whats-new", ready: "h1" },
  { name: "notes-grid", route: "/grid", ready: "main >> text=Design Review — Onboarding Flow" },
  {
    name: "notes-inspector-insights",
    route: "/meeting/m1",
    ready: NOTES_MEETING_READY,
    async prepare(page) {
      const tab = page.getByRole("tab", { name: "Insights" });
      if (await tab.count()) {
        await tab.click();
      } else {
        await page.getByRole("button", { name: "Meeting view" }).click();
        await page.getByRole("menuitem", { name: "Insights" }).click();
      }
      await page.waitForTimeout(400);
    },
  },
  {
    name: "notes-inspector-hidden",
    route: "/meeting/m1",
    ready: NOTES_MEETING_READY,
    async prepare(page) {
      const hide = page.getByRole("button", { name: "Hide inspector" });
      if (await hide.count()) await hide.click();
    },
  },
  // Last: hiding the list is remembered for the rest of the run.
  {
    name: "notes-list-hidden",
    route: "/meeting/m1",
    ready: NOTES_MEETING_READY,
    async prepare(page) {
      const hide = page.getByRole("button", { name: "Hide sidebar" });
      if (await hide.isVisible()) await hide.click();
    },
  },
];

/**
 * Runs in the page. Returns the outermost elements that are cut off: they
 * reach past an ancestor that clips without scrolling (or past the window),
 * so part of them can't be seen or scrolled to.
 */
function findClipped() {
  const TOLERANCE = 1;
  const IGNORED = "[data-layout-ignore], [aria-hidden='true']";
  const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const describe = (el) => {
    const label =
      el.getAttribute("aria-label") ||
      el.getAttribute("title") ||
      (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60);
    const cls = typeof el.className === "string" ? el.className.split(/\s+/).slice(0, 4).join(".") : "";
    return `<${el.tagName.toLowerCase()}${cls ? "." + cls : ""}>${label ? ` "${label}"` : ""}`;
  };
  const isRendered = (el, rect) => {
    if (rect.width < 1 || rect.height < 1) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "contents";
  };

  // For one axis, the box this element has to fit in: its nearest ancestor that
  // clips or scrolls on that axis, or the window. A scroller lets you reach
  // anything inside it, so only clipping ancestors (and the window) count.
  const clipBox = (el, axis) => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      const style = getComputedStyle(a);
      const overflow = axis === "x" ? style.overflowX : style.overflowY;
      if (overflow === "auto" || overflow === "scroll") return null;
      if (overflow === "hidden" || overflow === "clip") {
        if (a === document.body || a === document.documentElement || a.id === "root") return viewport;
        return a.getBoundingClientRect();
      }
      // Fixed elements are positioned against the window, not their parents.
      if (style.position === "fixed") return viewport;
    }
    return viewport;
  };

  const offenders = new Set();
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest(`${IGNORED}, .sr-only, svg *, [data-radix-popper-content-wrapper]`)) continue;
    const rect = el.getBoundingClientRect();
    if (!isRendered(el, rect)) continue;
    // Inside text the component truncates with an ellipsis, clipping is the point.
    if (el.parentElement && getComputedStyle(el.parentElement).textOverflow === "ellipsis") continue;

    const x = clipBox(el, "x");
    const y = clipBox(el, "y");
    const overX = x && (rect.right > x.right + TOLERANCE || rect.left < x.left - TOLERANCE);
    const overY = y && (rect.bottom > y.bottom + TOLERANCE || rect.top < y.top - TOLERANCE);
    // Entirely outside its box means it's parked off-screen (a closed drawer),
    // not cut off.
    const outsideX = x && (rect.left >= x.right || rect.right <= x.left);
    const outsideY = y && (rect.top >= y.bottom || rect.bottom <= y.top);
    if (outsideX || outsideY) continue;
    if (overX || overY) offenders.add(el);
  }
  // A pane that scrolls sideways only because something in it is too wide
  // counts too: nobody expects to scroll a page of text sideways. Tab strips,
  // code blocks and anything marked data-layout-scroll-x scroll sideways on
  // purpose.
  for (const el of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    if (style.overflowX !== "auto" && style.overflowX !== "scroll") continue;
    if (el.closest(`${IGNORED}, [data-layout-scroll-x], [role='tablist'], pre`)) continue;
    if (el.scrollWidth <= el.clientWidth + TOLERANCE) continue;
    // Blame the elements that stick out of the pane while their parent doesn't.
    const box = el.getBoundingClientRect();
    const sticksOut = (n) => {
      const r = n.getBoundingClientRect();
      return r.width >= 1 && (r.right > box.right + TOLERANCE || r.left < box.left - TOLERANCE);
    };
    for (const child of el.querySelectorAll("*")) {
      if (sticksOut(child) && (child.parentElement === el || !sticksOut(child.parentElement))) offenders.add(child);
    }
  }

  // Content spilling out of a bordered box (a card, a button, a field) reads
  // as broken even where nothing clips it.
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest(IGNORED)) continue;
    const style = getComputedStyle(el);
    if (style.overflowX !== "visible" || parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) === 0) continue;
    const box = el.getBoundingClientRect();
    if (!isRendered(el, box)) continue;
    for (const child of el.children) {
      const r = child.getBoundingClientRect();
      if (!isRendered(child, r) || getComputedStyle(child).position === "absolute") continue;
      if (r.right > box.right + TOLERANCE || r.left < box.left - TOLERANCE) offenders.add(child);
    }
  }

  // A table column squeezed to a sliver stacks its text a letter per line.
  for (const cell of document.body.querySelectorAll("th, td")) {
    if (cell.closest(IGNORED) || !cell.textContent.trim()) continue;
    const r = cell.getBoundingClientRect();
    if (isRendered(cell, r) && r.width < 64) offenders.add(cell);
  }

  // Report only the outermost offender of each subtree.
  return [...offenders]
    .filter((el) => {
      for (let a = el.parentElement; a; a = a.parentElement) if (offenders.has(a)) return false;
      return true;
    })
    .map((el) => {
      const r = el.getBoundingClientRect();
      return `${describe(el)} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`;
    });
}

function shotPath(dir, pageSpec, viewport) {
  const slug = pageSpec.name ?? (pageSpec.route === "/" ? "library" : pageSpec.route.split("/").filter(Boolean).join("-"));
  return path.join(dir, `${slug}-${viewport.name}.png`);
}

/** Opens every page at one window size and returns what it found, in page order. */
async function checkViewport(browser, viewport, pages, shotsDir, { theme = "light", scale = 1, layout = "classic" } = {}) {
  const context = await newDemoContext(browser, { theme, viewport, scale, layout });
  if (viewport.longNames) await context.addInitScript(addLongNames);
  const results = [];
  for (const pageSpec of pages) {
    let problems;
    try {
      const page = await openPage(context, pageSpec.route, pageSpec.ready);
      if (pageSpec.prepare) {
        await pageSpec.prepare(page);
        await page.waitForTimeout(800);
      }
      problems = await page.evaluate(findClipped);
    } catch {
      // Its content never became visible: squeezed to nothing, or hidden.
      problems = [`page content never became visible (${pageSpec.ready})`];
    }
    const page = context.pages().at(-1);
    if (shotsDir) await writeFile(shotPath(shotsDir, pageSpec, viewport), await page.screenshot());
    await page.close();
    results.push({ label: `${pageSpec.name ?? pageSpec.route} (${layout}) @ ${viewport.width}×${viewport.height}`, problems });
  }
  await context.close();
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const shotsDir = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
  const theme = args.includes("--theme") ? args[args.indexOf("--theme") + 1] : "light";
  const scale = args.includes("--scale") ? Number(args[args.indexOf("--scale") + 1]) : 1;
  const sizes = args.includes("--sizes") ? args[args.indexOf("--sizes") + 1].split(",") : null;
  const layoutArg = args.includes("--layout") ? args[args.indexOf("--layout") + 1] : "both";
  if (!["notes", "classic", "both"].includes(layoutArg)) throw new Error(`--layout must be notes, classic or both`);
  if (shotsDir) await mkdir(shotsDir, { recursive: true });
  const matches = (p) => !only || (p.name ?? p.route).includes(only);
  const runs = [
    layoutArg !== "notes" && { layout: "classic", pages: PAGES.filter(matches) },
    layoutArg !== "classic" && { layout: "notes", pages: NOTES_PAGES.filter(matches) },
  ].filter((run) => run && run.pages.length);

  const [server, browser] = await Promise.all([startDevServer(), launchBrowser()]);
  let results;
  try {
    // Each size gets its own browser context, so they run side by side.
    const viewports = (process.env.CI ? VIEWPORTS : [...VIEWPORTS, LONG_NAMES_VIEWPORT]).filter(
      (v) => !sizes || sizes.includes(v.name),
    );
    results = (
      await Promise.all(
        runs.flatMap(({ layout, pages }) =>
          viewports.map((v) => checkViewport(browser, v, pages, shotsDir, { theme, scale, layout })),
        ),
      )
    ).flat();
  } finally {
    await browser.close();
    server?.kill();
  }

  for (const { label, problems } of results) {
    console.log(`${problems.length ? "✗" : "✓"} ${label}`);
    for (const line of problems) console.log(`    ${line}`);
  }
  const failures = results.filter((r) => r.problems.length).length;
  if (failures) {
    console.log(`\n${failures} page/size combination(s) cut content off.`);
    process.exit(1);
  }
  console.log("\nEvery page fits at every size.");
}

await main();
