"use client";

import { useActionState } from "react";
import { updateReportStatusAction, type TeacherState } from "@/app/(teacher)/teacher/actions";
import { SubmitButton } from "@/components/ui/submit-button";

const initialState: TeacherState = {};

const STATUSES = ["open", "reviewing", "resolved", "dismissed"] as const;

export function ReportStatusForm({ reportId, status }: { reportId: string; status: string }) {
  const [state, action] = useActionState(updateReportStatusAction, initialState);

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <label htmlFor={`status-${reportId}`} className="sr-only">
        Review status
      </label>
      <select
        id={`status-${reportId}`}
        name="status"
        defaultValue={status}
        className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-teal focus:outline-none"
      >
        {STATUSES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">
        Update
      </SubmitButton>
      {state.error ? <span className="text-xs text-[#9a4b3a]">{state.error}</span> : null}
    </form>
  );
}
