import { memo } from "react";
import { Check, Languages, Loader2 } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import type { MeetingTranslation } from "@/types";

/** Languages offered to translate into; the AI is told the name as written. */
export const TRANSLATION_LANGUAGES = [
  "Arabic",
  "Chinese (Simplified)",
  "Dutch",
  "English",
  "French",
  "German",
  "Hebrew",
  "Hindi",
  "Indonesian",
  "Italian",
  "Japanese",
  "Korean",
  "Polish",
  "Portuguese",
  "Russian",
  "Spanish",
  "Swedish",
  "Turkish",
  "Ukrainian",
  "Vietnamese",
];

/**
 * Shows the meeting in another language: a saved translation, or a new one
 * made with the selected model, or the original. A submenu of the meeting's
 * More menu.
 */
export const TranslateSubmenu = memo(function TranslateSubmenu({
  translations,
  showing,
  translating,
  canTranslate,
  onShow,
  onTranslate,
}: {
  translations: MeetingTranslation[];
  /** The language on screen, or null for the original. */
  showing: string | null;
  /** The language being translated into, while it runs. */
  translating: string | null;
  /** Whether a model is selected to translate with. */
  canTranslate: boolean;
  onShow: (language: string | null) => void;
  onTranslate: (language: string) => void;
}) {
  const saved = new Set(translations.map((t) => t.language));
  const cantTranslate = !canTranslate || translating !== null;

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {translating ? <Loader2 className="animate-spin" /> : <Languages />}
        Translate
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-96 w-60 overflow-y-auto">
        <DropdownMenuItem onClick={() => onShow(null)}>
          <Check className={showing ? "invisible" : ""} />
          Original
        </DropdownMenuItem>
        {translations.map((t) => (
          <DropdownMenuItem key={t.language} onClick={() => onShow(t.language)}>
            <Check className={showing === t.language ? "" : "invisible"} />
            {t.language}
          </DropdownMenuItem>
        ))}
        {showing && (
          <DropdownMenuItem disabled={cantTranslate} onClick={() => onTranslate(showing)}>
            <span className="w-4" />
            Translate into {showing} again
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {canTranslate ? "Translate into" : "Select a model in Settings to translate"}
        </DropdownMenuLabel>
        {TRANSLATION_LANGUAGES.filter((l) => !saved.has(l)).map((language) => (
          <DropdownMenuItem key={language} disabled={cantTranslate} onClick={() => onTranslate(language)}>
            <span className="w-4" />
            {language}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
});
