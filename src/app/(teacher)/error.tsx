"use client";

import { ErrorState } from "@/components/ui/error-state";

export default function TeacherError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorState error={error} reset={reset} homeHref="/teacher" homeLabel="Back to your classes" />;
}
