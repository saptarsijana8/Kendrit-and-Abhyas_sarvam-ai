"use client";

import { ErrorState } from "@/components/ui/error-state";

/** Last-resort boundary: replaces the root layout, so it renders <html> itself. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f7f6f2] text-[#172b3a] antialiased">
        <ErrorState error={error} reset={reset} homeHref="/" homeLabel="Back to the start" />
      </body>
    </html>
  );
}
