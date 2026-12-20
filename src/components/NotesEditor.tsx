import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { markdownToHtml } from "@/lib/markdown";
import { DOMParser as ProseMirrorDOMParser } from "@tiptap/pm/model";
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { NoteSuggestion, type FetchSuggestion } from "@/lib/noteSuggestion";
import { DISMISS_MENTION, MentionSuggest, type MentionBridge, type MentionDraft } from "@/lib/mentionSuggest";
import { matchPeople, mentionHref, mentionName } from "@/lib/mentions";
import { MentionMenu, type MentionCandidate } from "@/components/MentionMenu";

interface NotesEditorProps {
  content: string;
  hasHighlights: boolean;
  onChange: (markdown: string) => void;
  /** Inline suggestions as you type, accepted with Tab. */
  onSuggest?: FetchSuggestion | null;
}

// Set TipTap content from HTML via ProseMirror's DOM parser, so <mark> maps to Highlight
function setHtmlContent(editor: ReturnType<typeof useEditor>, html: string) {
  if (!editor) return;
  const el = document.createElement("div");
  el.innerHTML = html;
  const doc = ProseMirrorDOMParser.fromSchema(editor.schema).parse(el);
  editor.commands.setContent(doc.toJSON());
}

// Convert ==...== (the Highlight mark's markdown output) back to [[highlight]] for DB
function fromEditorMarkdown(text: string): string {
  return text.replace(/==(.*?)==/gs, "[[highlight]]$1[[/highlight]]");
}

export function NotesEditor({ content, hasHighlights, onChange, onSuggest }: NotesEditorProps) {
  const suggestRef = useRef<FetchSuggestion | null>(onSuggest ?? null);
  suggestRef.current = onSuggest ?? null;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isExternalUpdate = useRef(false);
  const lastContentRef = useRef(content);
  const initialHtml = useRef(markdownToHtml(content, hasHighlights));
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const navigate = useNavigate();
  const [people, setPeople] = useState<MentionCandidate[]>([]);
  const [draft, setDraft] = useState<MentionDraft | null>(null);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => {
    if (!draft) return [];
    const names = matchPeople(people.map((p) => p.name), draft.query);
    return names.map((n) => people.find((p) => p.name === n)!);
  }, [draft, people]);
  const bridge = useRef<MentionBridge | null>(null);

  useEffect(() => {
    invoke<MentionCandidate[]>("list_people").then(setPeople).catch(() => {});
  }, []);

  const pickMention = (name: string) => {
    if (!editor || !draft) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: draft.from, to: draft.to }, [
        { type: "text", text: `@${name}`, marks: [{ type: "link", attrs: { href: mentionHref(name) } }] },
        { type: "text", text: " " },
      ])
      .run();
  };

  bridge.current = {
    onChange: (next) => {
      setDraft(next);
      setActive(0);
    },
    onKey: (event) => {
      if (matches.length === 0) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + step + matches.length) % matches.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        pickMention(matches[Math.min(active, matches.length - 1)].name);
        return true;
      }
      if (event.key === "Escape") {
        editor?.view.dispatch(editor.state.tr.setMeta(DISMISS_MENTION, true));
        return true;
      }
      return false;
    },
  };

  const editor = useEditor({
    extensions: [
      StarterKit,
      MentionSuggest.configure({ bridge: () => bridge.current }),
      Highlight.configure({ multicolor: false }),
      Placeholder.configure({
        placeholder: "Start typing…",
      }),
      Markdown,
      NoteSuggestion.configure({ fetch: () => suggestRef.current }),
    ],
    content: "", // set via onCreate
    editorProps: {
      attributes: {
        class: "focus:outline-none min-h-[200px]",
      },
      // Plain-text pastes are treated as markdown, so pasted notes keep their
      // headings and lists; rich (HTML) pastes use the default handling.
      // An @mention opens its person's page in the app.
      handleClick: (_view, _pos, event) => {
        const href = (event.target as HTMLElement).closest("a")?.getAttribute("href");
        if (!href || mentionName(href) === null) return false;
        event.preventDefault();
        navigate(href);
        return true;
      },
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        const text = data?.getData("text/plain");
        if (!text || data?.getData("text/html") || !editorRef.current) return false;
        editorRef.current.commands.insertContent(text, { contentType: "markdown" });
        return true;
      },
    },
    onCreate: ({ editor: ed }) => {
      // Use ProseMirror DOM parser so <mark> maps to Highlight marks
      const el = document.createElement("div");
      el.innerHTML = initialHtml.current;
      const doc = ProseMirrorDOMParser.fromSchema(ed.schema).parse(el);
      ed.commands.setContent(doc.toJSON());
    },
    onUpdate: ({ editor: ed }) => {
      if (isExternalUpdate.current) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const md = ed.getMarkdown();
        const output = hasHighlights ? fromEditorMarkdown(md) : md;
        lastContentRef.current = output;
        onChange(output);
      }, 600);
    },
  });
  editorRef.current = editor;

  // Sync when content changes externally (e.g. after AI enrichment)
  useEffect(() => {
    if (!editor) return;
    // Skip if this is content we just saved ourselves
    if (content === lastContentRef.current) return;
    lastContentRef.current = content;
    isExternalUpdate.current = true;
    const html = markdownToHtml(content, hasHighlights);
    setHtmlContent(editor, html);
    requestAnimationFrame(() => {
      isExternalUpdate.current = false;
    });
  }, [content, hasHighlights, editor]);

  return (
    <div className="notes-editor prose dark:prose-invert prose-sm max-w-none [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-4 [&_h1]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mb-3 [&_h2]:mt-5 [&_h3]:text-base [&_h3]:font-medium [&_h3]:mb-2 [&_h3]:mt-4 [&_p]:mb-3 [&_p]:text-sm [&_p]:leading-relaxed [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:text-sm [&_li]:mb-1 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-xs [&_code]:font-mono [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4 [&_pre]:overflow-x-auto [&_pre]:mb-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:text-foreground [&_a]:text-primary [&_a]:underline [&_hr]:my-4 [&_hr]:border-border [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:italic [&_mark]:bg-primary/15 [&_mark]:text-primary [&_mark]:rounded [&_mark]:px-0.5">
      <EditorContent editor={editor} />
      {draft && (
        <MentionMenu draft={draft} people={matches} active={active} onPick={pickMention} onHover={setActive} />
      )}
    </div>
  );
}
