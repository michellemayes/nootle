/**
 * Renders og-image.html to site/app/opengraph-image.png (1200x630, the Open
 * Graph card shown when nootle.ai is shared). Next serves it with a
 * content-hashed URL, so social sites pick up a new render on their own.
 *
 *   pnpm og-image
 *
 * Needs network access for the Google Fonts the template loads.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "../screenshots/app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../site/app/opengraph-image.png");

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(path.join(here, "og-image.html")).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: out });
await browser.close();
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
