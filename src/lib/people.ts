import { invoke } from "@tauri-apps/api/core";
import { toast } from "@/components/Toaster";

/** Every list of people refreshes on this, so a removal shows everywhere. */
export const PEOPLE_CHANGED = "people-changed";

/** Takes someone off every people list and forgets their voice. Undo brings
 * them back to the lists; their voice is relearned the next time they're named. */
export async function removePerson(name: string) {
  try {
    await invoke("remove_person", { name });
  } catch (err) {
    toast(String(err));
    return;
  }
  toast(`Removed ${name}`, {
    action: {
      label: "Undo",
      onClick: () => void invoke("restore_person", { name }).catch((err) => toast(String(err))),
    },
  });
}
