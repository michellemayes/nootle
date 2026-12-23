import { useSyncExternalStore } from "react";

export type LayoutStyle = "notes" | "classic";

const STORAGE_KEY = "layout_style";
const CHANGE_EVENT = "nootle:layout-style";

export function getLayoutStyle(): LayoutStyle {
  try {
    return localStorage.getItem(STORAGE_KEY) === "classic" ? "classic" : "notes";
  } catch {
    return "notes";
  }
}

function apply(style: LayoutStyle) {
  document.documentElement.dataset.layout = style;
}

export function setLayoutStyle(style: LayoutStyle) {
  try {
    localStorage.setItem(STORAGE_KEY, style);
  } catch {}
  apply(style);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

apply(getLayoutStyle());

/** The app layout picked in Settings: Notes (two panes, the default) or Classic (sidebar). */
export function useLayoutStyle(): [LayoutStyle, (style: LayoutStyle) => void] {
  const style = useSyncExternalStore(subscribe, getLayoutStyle);
  return [style, setLayoutStyle];
}
