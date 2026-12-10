/**
 * Shared setup for capture.mjs and demo.mjs: boots the real Vite frontend and
 * opens browser contexts where a mocked Tauri IPC layer (mock-tauri.js) serves
 * demo-data.mjs.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  AUDIO_DURATION_SECONDS,
  DEMO_NOW,
  FIXTURES,
  LIVE_SNAPSHOTS,
  LIVE_TRANSCRIPT,
} from "./demo-data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// Demo pages start with What's new read, so its card doesn't cover them.
const newestWhatsNew = JSON.parse(readFileSync(path.join(here, "../../src/whats-new.json"), "utf8")).entries[0].id;
export const repoRoot = path.resolve(here, "../..");

const PORT = Number(process.env.SCREENSHOT_PORT ?? 1420);
export const BASE_URL = process.env.SCREENSHOT_BASE_URL ?? `http://localhost:${PORT}`;

/** macOS window traffic lights, positioned in their parent's top-left corner. */
export const TRAFFIC_LIGHTS = `
  <div style="position: absolute; top: 19px; left: 20px; display: flex; gap: 8px; pointer-events: none;">
    ${["#FF5F57", "#FEBC2E", "#28C840"]
      .map(
        (color) =>
          `<span style="width: 12px; height: 12px; border-radius: 50%; background: ${color}; box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.12);"></span>`,
      )
      .join("")}
  </div>`;

export async function startDevServer() {
  if (process.env.SCREENSHOT_BASE_URL) return null;
  const server = spawn(
    "node",
    [path.join(repoRoot, "node_modules/vite/bin/vite.js"), "--port", String(PORT)],
    { cwd: repoRoot, stdio: "ignore" },
  );
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE_URL);
      if (res.ok) return server;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  server.kill();
  throw new Error(`Vite did not start on ${BASE_URL}`);
}

export function launchBrowser() {
  return chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || installedChromium() });
}

/**
 * When the Chromium build this Playwright expects isn't installed, falls back
 * to another build in the same browsers folder (a preinstalled one, say), so
 * the layout check runs without a download.
 */
function installedChromium() {
  const expected = chromium.executablePath();
  const build = expected.match(/chromium-\d+/)?.[0];
  if (existsSync(expected) || !build) return undefined;
  const root = expected.slice(0, expected.indexOf(build));
  if (!existsSync(root)) return undefined;
  return readdirSync(root)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    .map((d) => expected.replace(build, d))
    .find((candidate) => existsSync(candidate));
}

/** A browser context in which the app renders the demo library. */
export async function newDemoContext(browser, { theme, viewport, scale }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    colorScheme: theme,
    locale: "en-US",
    timezoneId: "America/Los_Angeles",
  });
  await context.addInitScript(
    `window.__NOOTLE_FIXTURES__ = ${JSON.stringify(FIXTURES)};
     localStorage.setItem("onboarding_complete", "true");
     localStorage.setItem("theme", ${JSON.stringify(theme)});
     localStorage.setItem("llm_provider", "anthropic");
     localStorage.setItem("llm_model", "claude-opus-5-5");
     localStorage.setItem("meetingViewMode", "grid");
     localStorage.setItem("nootle-sidebar-collapsed", "false");
     localStorage.setItem("whats_new_seen", ${JSON.stringify(newestWhatsNew)});`,
  );
  // Start "now" just after the demo library's latest meeting so relative
  // dates, the greeting, and the streak render the same on every run.
  // Only Date is shifted: any of Playwright's clock APIs also swap in fake
  // timers and requestAnimationFrame, under which framer-motion entrance
  // animations never finish and pages capture blank.
  await context.addInitScript(
    `(() => {
       const RealDate = Date;
       const offset = ${DEMO_NOW.getTime()} - RealDate.now();
       class DemoDate extends RealDate {
         constructor(...args) {
           super(...(args.length ? args : [DemoDate.now()]));
         }
         static now() {
           return RealDate.now() + offset;
         }
       }
       globalThis.Date = DemoDate;
     })();`,
  );
  await context.addInitScript({ path: path.join(here, "mock-tauri.js") });
  // The demo audio is a one-second placeholder; report the meeting's real
  // length so the player reads like a finished recording.
  await context.addInitScript(
    `Object.defineProperty(HTMLMediaElement.prototype, "duration", {
       get: () => ${AUDIO_DURATION_SECONDS},
     });`,
  );
  return context;
}

/**
 * Opens `route` and waits for `ready` to show and entrance animations to
 * settle, with text carets and spellcheck underlines off.
 */
export async function openPage(context, route, ready) {
  const page = await context.newPage();
  page.on("pageerror", (err) => console.warn(`  ! ${route}: ${err.message}`));
  await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "*, *::after { caret-color: transparent !important; }" });
  // Fields inherit this, so typed demo notes never get a red underline.
  await page.evaluate(() => (document.documentElement.spellcheck = false));
  await page.waitForSelector(ready, { timeout: 15_000 });
  await page.waitForTimeout(1200);
  return page;
}

/** Reloads `page` with "now" moved to `iso`, for views that depend on the date. */
export async function reloadAt(page, iso, ready) {
  await page.addInitScript((target) => {
    const Base = Date;
    const offset = new Base(target).getTime() - Base.now();
    class ShiftedDate extends Base {
      constructor(...args) {
        super(...(args.length ? args : [ShiftedDate.now()]));
      }
      static now() {
        return Base.now() + offset;
      }
    }
    globalThis.Date = ShiftedDate;
  }, iso);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(ready, { timeout: 15_000 });
  await page.waitForTimeout(1200);
}

/** Fires the backend events that fill the recording view's live transcript. */
export async function emitLiveTranscript(page) {
  await page.evaluate((segments) => {
    window.__NOOTLE_EMIT__("transcription-status", { meeting_id: "m-live", available: true });
    window.__NOOTLE_EMIT__("transcript-update", segments);
  }, LIVE_TRANSCRIPT);
}

/** Fires a snapshot-taken event for each slide shared so far in the live recording. */
export async function emitLiveSnapshots(page, count = LIVE_SNAPSHOTS.length) {
  await page.evaluate((snapshots) => {
    for (const snapshot of snapshots) window.__NOOTLE_EMIT__("snapshot-taken", snapshot);
  }, LIVE_SNAPSHOTS.slice(0, count));
}
