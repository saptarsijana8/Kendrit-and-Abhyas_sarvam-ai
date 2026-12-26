"use client";

import { ErrorState } from "@/components/ui/error-state";

/**
 * Root error boundary. Reached when a session check cannot complete because
 * Supabase did not answer — the retry button re-runs the server render rather
 * than sending the visitor to /login.
 */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState error={error} reset={reset} homeHref="/" homeLabel="Back to start" />;
}
