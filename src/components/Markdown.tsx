import { memo, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import type { Components, ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { Link, useInRouterContext } from "react-router-dom";
import { mentionName } from "@/lib/mentions";

interface MarkdownProps {
  content: string;
  /** Overrides for how elements render; keep it stable (memoized) so the memo holds. */
  components?: Components;
}

export const remarkPlugins = [remarkGfm];
export const rehypePlugins = [rehypeSanitize];

const SAFE_PROTOCOLS = ["http:", "https:", "mailto:"];

/** Renders links only for web and mail URLs and @mentions, which open the
 * person in the app; anything else becomes plain text. */
export function SafeLink({ href, children, node: _node, ...props }: ComponentProps<"a"> & ExtraProps) {
  const inRouter = useInRouterContext();
  if (href && mentionName(href) !== null) {
    if (!inRouter) return <span {...props}>{children}</span>;
    return (
      <Link to={href} {...props}>
        {children}
      </Link>
    );
  }
  let safe = false;
  if (href) {
    try {
      // No base: a relative or //host link would resolve against the app itself.
      safe = SAFE_PROTOCOLS.includes(new URL(href).protocol);
    } catch {
      safe = false;
    }
  }
  if (!safe) {
    return <span {...props}>{children}</span>;
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  );
}

const components: Components = { a: SafeLink };

// Memoized: parsing markdown is the costliest part of rendering a summary, so
// unrelated parent re-renders shouldn't redo it.
export const Markdown = memo(function Markdown({ content, components: overrides }: MarkdownProps) {
  return (
    <div className="prose dark:prose-invert prose-sm max-w-none wrap-break-word [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-4 [&_h1]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mb-3 [&_h2]:mt-5 [&_h3]:text-base [&_h3]:font-medium [&_h3]:mb-2 [&_h3]:mt-4 [&_p]:mb-3 [&_p]:text-sm [&_p]:text-muted-foreground [&_p]:leading-relaxed [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:text-sm [&_li]:text-muted-foreground [&_li]:mb-1 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-xs [&_code]:font-mono [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4 [&_pre]:overflow-x-auto [&_pre]:mb-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:text-foreground [&_a]:text-primary [&_a]:underline [&_hr]:my-4 [&_hr]:border-border [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-muted-foreground [&_table]:w-full [&_table]:mb-3 [&_table]:border-collapse [&_table]:text-sm [&_th]:border [&_th]:border-border [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-foreground [&_th]:bg-muted [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-2 [&_td]:text-muted-foreground">
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={overrides ? { ...components, ...overrides } : components}>{content}</ReactMarkdown>
    </div>
  );
});
