import { Extension } from "@tiptap/react";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { mentionQuery } from "@/lib/mentions";

/** The @mention being typed: the range it covers and the text after `@`. */
export interface MentionDraft {
  from: number;
  to: number;
  query: string;
  /** Where the `@` sits on screen, for placing the menu under it. */
  left: number;
  bottom: number;
}

export interface MentionBridge {
  /** Called whenever the mention being typed changes, or ends (null). */
  onChange: (draft: MentionDraft | null) => void;
  /** Keys pressed while a mention is being typed; true when the menu used it. */
  onKey: (event: KeyboardEvent) => boolean;
}

const key = new PluginKey<{ dismissedAt: number | null }>("mentionSuggest");

function draftRange(state: EditorState) {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  if ($from.marks().some((m) => m.type.name === "code" || m.type.name === "link")) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const query = mentionQuery(before);
  if (query === null) return null;
  return { from: $from.pos - query.length - 1, to: $from.pos, query };
}

/** Closes the menu for the mention at the caret until a new one starts. */
export const DISMISS_MENTION = "dismissMention";

/** Watches for `@name` as you type and hands it to a menu through `bridge`,
 * a getter rather than a ref because TipTap deep-copies plain-object options. */
export const MentionSuggest = Extension.create<{ bridge: () => MentionBridge | null }>({
  name: "mentionSuggest",
  // Ahead of the editor's own keymaps, so Enter picks a person rather than
  // starting a new line.
  priority: 1000,

  addOptions() {
    return { bridge: () => null };
  },

  addProseMirrorPlugins() {
    const bridge = this.options.bridge;
    let last: string | null = null;
    return [
      new Plugin({
        key,
        state: {
          init: () => ({ dismissedAt: null as number | null }),
          apply(tr, value, _old, state) {
            if (tr.getMeta(DISMISS_MENTION)) return { dismissedAt: draftRange(state)?.from ?? null };
            const range = draftRange(state);
            return range && range.from === value.dismissedAt ? value : { dismissedAt: null };
          },
        },
        view: () => ({
          update(view) {
            const range = draftRange(view.state);
            const dismissed = range && key.getState(view.state)?.dismissedAt === range.from;
            const next = range && !dismissed ? range : null;
            const id = next && `${next.from}:${next.query}`;
            if (id === last) return;
            last = id;
            if (!next) return bridge()?.onChange(null);
            const at = view.coordsAtPos(next.from);
            bridge()?.onChange({ ...next, left: at.left, bottom: at.bottom });
          },
          destroy() {
            bridge()?.onChange(null);
          },
        }),
        props: {
          handleKeyDown: (_view, event) => last !== null && (bridge()?.onKey(event) ?? false),
        },
      }),
    ];
  },
});
