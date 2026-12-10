"use client";

import { useEffect, useRef } from "react";

/** Posts the request and key the Nootle app put in the fragment, then forgets them. */
export function ConnectForm() {
  const form = useRef<HTMLFormElement>(null);
  const missing = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    history.replaceState(null, "", window.location.pathname);
    const request = params.get("request");
    const key = params.get("key");
    if (!form.current || !missing.current) return;
    if (!request || !key) {
      form.current.hidden = true;
      missing.current.hidden = false;
      return;
    }
    form.current.request.value = request;
    form.current.key.value = key;
    form.current.submit();
  }, []);

  return (
    <>
      <form ref={form} method="post" action="/api/oauth/approve" className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="h-4 w-4 rounded-full border-2 border-[var(--color-accent)] border-t-transparent animate-spin"
        />
        <span role="status" className="text-[var(--color-text-secondary)]">
          Connecting…
        </span>
        <input type="hidden" name="request" />
        <input type="hidden" name="key" />
      </form>
      <p ref={missing} hidden className="text-[var(--color-text-secondary)]">
        This link is missing its key. Connect again from your AI app.
      </p>
    </>
  );
}
