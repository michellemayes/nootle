import type { Metadata } from "next";
import { ConnectForm } from "./ConnectForm";

export const metadata: Metadata = {
  title: "Connecting to Nootle",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Where the Nootle app sends the browser to finish an AI app's sign-in. */
export default function ConnectPage() {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8 space-y-6">
        <h1 className="font-[family-name:var(--font-outfit)] text-2xl font-bold text-[var(--color-text)]">
          Connect to Nootle
        </h1>
        <ConnectForm />
      </div>
    </main>
  );
}
