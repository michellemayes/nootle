import { AppleLogo } from "@/components/AppleLogo";
import { DOWNLOAD_URL } from "@/components/site-config";

/** `from` names the spot on the page in the Download conversion event. */
export function DownloadButton({ from = "page", label = "Download for Mac" }: { from?: string; label?: string }) {
  return (
    <a
      href={DOWNLOAD_URL}
      data-track="Download"
      data-from={from}
      className="inline-flex items-center justify-center px-8 py-4 text-base font-semibold rounded-full bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] active:scale-[0.96] transition-[background-color,box-shadow,transform,scale] duration-200 hover:shadow-[0_0_30px_-5px_var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg)]"
    >
      <AppleLogo className="w-4 h-4 mr-2" />
      {label}
    </a>
  );
}
