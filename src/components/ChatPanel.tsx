import { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { ChatComposer, ChatMessage, ChatThinking } from "@/components/ChatMessage";
import { SuggestedPrompts, MEETING_PROMPTS } from "@/components/SuggestedPrompts";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { ResizeHandle } from "@/components/ResizeHandle";
import { useChat } from "@/hooks/useChat";
import { toast } from "@/components/Toaster";
import { useGlobalLLMSelection } from "@/contexts/LLMSelectionContext";
import { useRecipes } from "@/hooks/useRecipes";
import { useHideChatButton } from "@/hooks/useChatButton";
import { SquarePen, X, Zap } from "lucide-react";

interface ChatPanelProps {
  meetingId: string;
  open: boolean;
  onClose: () => void;
}

export function ChatPanel({ meetingId, open, onClose }: ChatPanelProps) {
  const { messages, loading, error, sendMessage, addMessages, clearMessages } =
    useChat(meetingId);
  const { selectedProvider, selectedModel } = useGlobalLLMSelection();
  const { recipes, runRecipe } = useRecipes();
  const [input, setInput] = useState("");
  const [recipeLoading, setRecipeLoading] = useState(false);
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Resize state
  const [width, setWidth] = useState(320);


  // Reset transient chat UI state when switching to a different meeting.
  useEffect(() => {
    setInput("");
    setShowSlashMenu(false);
  }, [meetingId]);

  const filteredRecipes = useMemo(() => {
    if (!input.startsWith("/")) return [];
    const query = input.slice(1).toLowerCase();
    if (!query) return recipes;
    return recipes.filter((r) =>
      r.slash_command.toLowerCase().startsWith(query),
    );
  }, [input, recipes]);

  useEffect(() => {
    if (input.startsWith("/") && filteredRecipes.length > 0) {
      setShowSlashMenu(true);
      setSelectedSlashIndex(0);
    } else {
      setShowSlashMenu(false);
    }
  }, [input, filteredRecipes.length]);

  const { sentinelRef } = useStickToBottom(scrollRef, messages.length);

  const handleRunRecipe = async (recipeId: string, recipeName: string) => {
    if (!selectedProvider || !selectedModel) return;
    setShowSlashMenu(false);
    setInput("");
    setRecipeLoading(true);

    const command = `/${recipes.find((r) => r.id === recipeId)?.slash_command ?? recipeName}`;
    addMessages([{ role: "user", content: command }]);

    try {
      const result = await runRecipe(
        meetingId,
        recipeId,
        selectedProvider,
        selectedModel,
      );
      addMessages([{ role: "assistant", content: result }]);
    } catch (err) {
      addMessages([{ role: "assistant", content: `Couldn't run ${command}: ${String(err)}` }]);
    } finally {
      setRecipeLoading(false);
    }
  };

  const handleSend = async (msg = input) => {
    if (!msg.trim() || !selectedProvider || !selectedModel) return;
    setInput("");
    await sendMessage(msg, selectedProvider, selectedModel);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showSlashMenu) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedSlashIndex((prev) =>
          prev < filteredRecipes.length - 1 ? prev + 1 : 0,
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedSlashIndex((prev) =>
          prev > 0 ? prev - 1 : filteredRecipes.length - 1,
        );
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const recipe = filteredRecipes[selectedSlashIndex];
        if (recipe) {
          handleRunRecipe(recipe.id, recipe.name);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setShowSlashMenu(false);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const recipe = filteredRecipes[selectedSlashIndex];
        if (recipe) {
          setInput(`/${recipe.slash_command}`);
        }
        return;
      }
    } else {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    }
  };

  const handleClear = async () => {
    try {
      const undo = await clearMessages();
      toast("Conversation cleared", { action: { label: "Undo", onClick: () => void undo() } });
    } catch (err) {
      toast(`Couldn't clear the conversation: ${String(err)}`);
    }
  };


  const isLoading = loading || recipeLoading;

  // The floating chat button sits over this panel's messages and input.
  useHideChatButton(open);

  if (!open) return null;

  return (
        <div
          style={{ width }}
          // In a narrow window it covers the meeting instead of squeezing it.
          className="relative flex shrink-0 flex-col border-l bg-background @max-2xl/main:absolute @max-2xl/main:inset-0 @max-2xl/main:z-20 @max-2xl/main:w-full! @max-2xl/main:border-l-0"
        >
          <ResizeHandle
            width={width}
            onWidthChange={setWidth}
            min={256}
            max={640}
            side="left"
            label="Resize chat panel"
          />
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <h3 className="text-sm font-semibold">Ask Nootle</h3>
            <div className="flex items-center gap-0.5">
              {messages.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleClear}
                  disabled={isLoading}
                  aria-label="New conversation"
                  title="New conversation"
                >
                  <SquarePen className="h-4 w-4" />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close chat">
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Messages */}
          <ScrollArea className="flex-1" viewportRef={scrollRef}>
            <div className="flex flex-col gap-3 p-4">
              {messages.length === 0 && !isLoading && (
                <SuggestedPrompts
                  intro="Ask anything about this meeting, ask me to change it (add to your notes, tag it, add action items), or type / for a slash command."
                  prompts={MEETING_PROMPTS}
                  onPick={(prompt) => handleSend(prompt)}
                  disabled={!selectedProvider || !selectedModel || isLoading}
                />
              )}
              {messages.map((msg, i) => (
                <ChatMessage key={i} role={msg.role} content={msg.content} actions={msg.actions} />
              ))}
              {isLoading && <ChatThinking />}
              {error && (
                <p className="text-xs text-destructive text-center">{error}</p>
              )}
              <div ref={sentinelRef} />
            </div>
          </ScrollArea>

          <Separator />

          <div className="relative">
            <AnimatePresence>
              {showSlashMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-full left-3 right-3 mb-1 max-h-52 overflow-y-auto rounded-lg border bg-popover shadow-lg"
                >
                  {filteredRecipes.map((recipe, i) => (
                    <button
                      key={recipe.id}
                      className={`flex w-full items-start gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-accent ${
                        i === selectedSlashIndex ? "bg-accent" : ""
                      }`}
                      onMouseEnter={() => setSelectedSlashIndex(i)}
                      onClick={() => handleRunRecipe(recipe.id, recipe.name)}
                    >
                      <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">/{recipe.slash_command}</span>
                          <span className="text-xs text-muted-foreground truncate">
                            {recipe.name}
                          </span>
                        </div>
                        {recipe.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                            {recipe.description}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>

            <ChatComposer
              className="p-3"
              inputRef={inputRef}
              placeholder="Ask about this meeting…"
              value={input}
              onChange={setInput}
              onSend={() => handleSend()}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
            />
          </div>
        </div>
  );
}
