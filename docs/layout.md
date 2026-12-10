# Layout rules

Nootle's window goes from 300 × 600 (the minimum in `src-tauri/tauri.conf.json`) up to a full display. `pnpm check:layout` opens every page at six widths and fails on content that is clipped or pushes a pane sideways. CI runs it on every pull request, and `pnpm verify` fails when a route has no entry in its `PAGES` or a large fixed size has no cap.

1. Lay pages out with container queries on the `main` container (`@3xl/main:flex-row`), not viewport breakpoints. The sidebar and the chat panel change a page's room without the window changing.
2. Put a row of filters or actions in `Toolbar` and a page's title, actions and tabs in `PageHeader`. Both wrap.
3. Give flex children that hold text `min-w-0`.
4. Side-by-side panes stack or take turns when narrow. A pane with a fixed width needs a plan for below it.

Add a page state that matters (a panel open, a tab selected) to `PAGES` in `scripts/screenshots/layout-check.mjs`. Mark an element `data-layout-scroll-x` when it scrolls sideways on purpose and `data-layout-ignore` when clipping it is the point.
