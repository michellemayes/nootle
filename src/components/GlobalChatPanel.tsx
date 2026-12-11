import { useState, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { ChatComposer, ChatMessage, ChatThinking } from "@/components/ChatMessage";
import { Select } from "@/components/ui/select";
import { SuggestedPrompts, LIBRARY_PROMPTS } from "@/components/SuggestedPrompts";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useGlobalChat } from "@/hooks/useGlobalChat";
import { useLabels } from "@/hooks/useLabels";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { X, GripHorizontal, RotateCcw } from "lucide-react";
import { SourceCitation } from "@/components/SourceCitation";
import { useCompactMode } from "@/contexts/CompactModeContext";
import { SectionHeading } from "@/components/SectionHeading";

const DATE_PRESETS = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "All time", days: null },
] as const;

const TOGGLE_EVENT = "nootle:toggle-global-chat";

/** Opens (or closes) the Ask across meetings panel from anywhere: the sidebar, ⌘J. */
export function toggleGlobalChat() {
  window.dispatchEvent(new Event(TOGGLE_EVENT));
}

export function GlobalChatPanel() {
  const [open, setOpen] = useState(false);
  const {
    messages,
    loading,
    error,
    sendMessage,
    clearMessages,
    setFilters,
    embeddingStatus,
    refreshEmbeddingStatus,
    embedAllMeetings,
  } = useGlobalChat();
  const { labels } = useLabels();
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  const navigate = useNavigate();
  const location = useLocation();
  const onChatPage = location.pathname === "/chat";
  const { isCompact } = useCompactMode();

  const [input, setInput] = useState("");
  const [selectedLabel, setSelectedLabel] = useState(""); // "" = all
  const [selectedDatePreset, setSelectedDatePreset] = useState(3); // "All time"
  const [embedding, setEmbedding] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { sentinelRef } = useStickToBottom(scrollRef, messages);

  // The panel stays mounted, so re-check on open in case the search model
  // was downloaded (or meetings were added) since it last looked.
  useEffect(() => {
    if (open) refreshEmbeddingStatus();
  }, [open, refreshEmbeddingStatus]);

  // The floating panel needs room beside the page; in a narrow window, and on
  // the Chat page itself, the full Chat page is the place to ask.
  useEffect(() => {
    const toggle = () => {
      if (onChatPage || isCompact) navigate("/chat");
      else setOpen((v) => !v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey || e.key.toLowerCase() !== "j") return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener(TOGGLE_EVENT, toggle);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(TOGGLE_EVENT, toggle);
      window.removeEventListener("keydown", onKey);
    };
  }, [onChatPage, isCompact, navigate]);

  // Dragging state – use right/bottom offsets so framer-motion's transform doesn't conflict
  const [offset, setOffset] = useState({ right: 24, bottom: 24 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, right: 0, bottom: 0 });


  const handleSend = async (msg = input) => {
    if (!msg.trim() || !selectedProvider || !selectedModel) return;
    setInput("");
    await sendMessage(msg, selectedProvider, selectedModel);
  };

  const currentDateFrom = () => {
    const preset = DATE_PRESETS[selectedDatePreset];
    return preset.days
      ? new Date(Date.now() - preset.days * 86400000).toISOString()
      : null;
  };

  const handleDatePresetChange = (idx: number) => {
    setSelectedDatePreset(idx);
    const preset = DATE_PRESETS[idx];
    const dateFrom = preset.days
      ? new Date(Date.now() - preset.days * 86400000).toISOString()
      : null;
    setFilters(selectedLabel ? [selectedLabel] : [], dateFrom, null);
  };

  const handleLabelChange = (labelId: string) => {
    setSelectedLabel(labelId);
    setFilters(labelId ? [labelId] : [], currentDateFrom(), null);
  };

  const handleEmbedAll = async () => {
    setEmbedding(true);
    await embedAllMeetings();
    setEmbedding(false);
  };

  const handleDragStart = (e: React.MouseEvent) => {
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      right: offset.right,
      bottom: offset.bottom,
    };
  };

  useEffect(() => {
    if (!isDragging) return;
    const PANEL_WIDTH = 400;
    const PANEL_HEIGHT = 600;
    const MARGIN = 8;
    const handleMove = (e: MouseEvent) => {
      const rawRight =
        dragStartRef.current.right - (e.clientX - dragStartRef.current.x);
      const rawBottom =
        dragStartRef.current.bottom - (e.clientY - dragStartRef.current.y);
      // Clamp so the panel stays on-screen.
      const maxRight = Math.max(MARGIN, window.innerWidth - PANEL_WIDTH - MARGIN);
      const maxBottom = Math.max(MARGIN, window.innerHeight - PANEL_HEIGHT - MARGIN);
      setOffset({
        right: Math.min(Math.max(rawRight, MARGIN), maxRight),
        bottom: Math.min(Math.max(rawBottom, MARGIN), maxBottom),
      });
    };
    const handleUp = () => setIsDragging(false);
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [isDragging]);

  const modelNotReady =
    embeddingStatus && !embeddingStatus.model_available;
  const needsBackfill =
    embeddingStatus &&
    embeddingStatus.model_available &&
    embeddingStatus.embedded < embeddingStatus.total;

  if (onChatPage || isCompact) return null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          style={{
            right: offset.right,
            bottom: offset.bottom,
          }}
          className="fixed z-50 flex h-[600px] max-h-[calc(100vh-3rem)] w-[400px] max-w-[calc(100vw-3rem)] flex-col rounded-xl border bg-background shadow-2xl"
        >
          {/* Header */}
          <div
            onMouseDown={handleDragStart}
            className="flex items-center justify-between px-4 py-3 border-b cursor-grab active:cursor-grabbing select-none"
          >
            <div className="flex items-center gap-2">
              <GripHorizontal className="h-4 w-4 text-muted-foreground" />
              <SectionHeading>
                Ask across meetings
              </SectionHeading>
            </div>
            <div className="flex items-center gap-1" onMouseDown={(e) => e.stopPropagation()}>
              {messages.length > 0 && (
                <Button variant="ghost" size="icon-sm" onClick={clearMessages} title="Clear conversation">
                  <RotateCcw />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" onClick={() => setOpen(false)} title="Close (⌘J)">
                <X />
              </Button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-col gap-2 px-4 py-2 border-b">
            <div className="flex items-center gap-2">
              <Select
                size="xs"
                containerClassName="flex-1"
                value={selectedLabel}
                onChange={(e) => handleLabelChange(e.target.value)}
                aria-label="Filter by label"
              >
                <option value="">All labels</option>
                {labels.map((label) => (
                  <option key={label.id} value={label.id}>
                    {label.name}
                  </option>
                ))}
              </Select>
              <Select
                size="xs"
                value={selectedDatePreset}
                onChange={(e) =>
                  handleDatePresetChange(Number(e.target.value))
                }
                aria-label="Filter by date range"
              >
                {DATE_PRESETS.map((preset, i) => (
                  <option key={i} value={i}>
                    {preset.label}
                  </option>
                ))}
              </Select>
            </div>

            {needsBackfill && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {embeddingStatus.embedded} of {embeddingStatus.total} meetings indexed
                </p>
                <Button variant="outline" size="xs" onClick={handleEmbedAll} disabled={embedding}>
                  {embedding ? "Indexing…" : `Index ${embeddingStatus.total - embeddingStatus.embedded} meetings`}
                </Button>
              </div>
            )}
          </div>

          {/* Messages */}
          <ScrollArea className="flex-1" viewportRef={scrollRef}>
            <div className="flex flex-col gap-3 p-4">
              {modelNotReady && (
                <p className="rounded-lg bg-muted p-4 text-center text-sm text-muted-foreground">
                  Download the search model in Settings → Models to search
                  across meetings.
                </p>
              )}

              {messages.length === 0 && !modelNotReady && (
                <SuggestedPrompts
                  intro="Ask a question across all of your meetings."
                  prompts={LIBRARY_PROMPTS}
                  onPick={(prompt) => handleSend(prompt)}
                  disabled={loading}
                />
              )}

              {messages.map((msg, i) => (
                <ChatMessage
                  key={i}
                  role={msg.role}
                  content={msg.content}
                  actions={msg.actions}
                  footer={
                    msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.sources.map((source, j) => (
                          <SourceCitation
                            key={j}
                            source={source}
                            onOpenMeeting={(path) => {
                              setOpen(false);
                              navigate(path);
                            }}
                          />
                        ))}
                      </div>
                    )
                  }
                />
              ))}

              {loading && <ChatThinking />}

              {error && (
                <p className="text-xs text-destructive text-center">
                  {error}
                </p>
              )}
              <div ref={sentinelRef} />
            </div>
          </ScrollArea>

          <Separator />

          {/* Input */}
          <ChatComposer
            className="p-3"
            placeholder="Ask about your meetings and documents…"
            value={input}
            onChange={setInput}
            onSend={() => handleSend()}
            disabled={loading || !!modelNotReady}
          />

        </motion.div>
      )}
    </AnimatePresence>
  );
}
