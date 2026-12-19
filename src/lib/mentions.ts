/** Where an @mention links to. Matches `mention_link` in src-tauri/src/db.rs:
 * everything but letters, digits, `-`, `_` and `.` is percent-encoded, so the
 * Markdown link never holds a `)` that would end it early. */
export function mentionHref(name: string): string {
  const bytes = new TextEncoder().encode(name);
  let out = "/people?person=";
  for (const b of bytes) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9._-]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/** The person an @mention link points at, or null for any other link. */
export function mentionName(href: string | null | undefined): string | null {
  if (!href?.startsWith("/people?")) return null;
  return new URLSearchParams(href.slice("/people?".length)).get("person");
}

/** The words typed after an `@` that starts a word, up to the caret: the
 * mention being written. Null when the caret isn't in one. */
export function mentionQuery(textBefore: string): string | null {
  const m = /(?:^|[\s(])@([^\s@][^@\n]{0,30})?$/.exec(textBefore);
  const query = m?.[1] ?? "";
  return m && !query.includes("  ") && query.split(" ").length <= 4 ? query : null;
}

/** Names matching `query`, best first: a name or one of its words starting
 * with it, then names containing it, each in the order given. */
export function matchPeople(names: string[], query: string, limit = 6): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return names.slice(0, limit);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    if (lower.startsWith(q) || lower.split(/\s+/).some((w) => w.startsWith(q))) starts.push(name);
    else if (lower.includes(q)) contains.push(name);
  }
  return [...starts, ...contains].slice(0, limit);
}
