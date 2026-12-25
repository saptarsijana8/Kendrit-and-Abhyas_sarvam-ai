"use client";

import { useActionState, useState } from "react";
import { reportAnswerAction, saveForRevisionAction, type ReportState, type SaveState } from "@/app/(app)/ask/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export interface MessageActionStrings {
  saveForRevision: string;
  saved: string;
  report: string;
  reportSent: string;
}

const saveInitial: SaveState = {};
const reportInitial: ReportState = {};

/** "Save for revision" and "Report this answer" under a tutor reply. */
export function MessageActions({ messageId, strings }: { messageId: string; strings: MessageActionStrings }) {
  const [saveState, saveAction] = useActionState(saveForRevisionAction, saveInitial);
  const [reportState, reportAction] = useActionState(reportAnswerAction, reportInitial);
  const [showReport, setShowReport] = useState(false);

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {saveState.saved ? (
        <span className="text-xs text-teal-ink">{strings.saved}</span>
      ) : (
        <form action={saveAction}>
          <input type="hidden" name="messageId" value={messageId} />
          <SubmitButton variant="ghost" size="sm" className="text-xs">
            {strings.saveForRevision}
          </SubmitButton>
        </form>
      )}

      {reportState.done ? (
        <span className="text-xs text-slate">{strings.reportSent}</span>
      ) : (
        <button
          type="button"
          onClick={() => setShowReport((v) => !v)}
          aria-expanded={showReport}
          className="rounded-full px-3.5 py-1.5 text-xs text-slate transition-colors hover:bg-ivory hover:text-ink"
        >
          {strings.report}
        </button>
      )}

      {showReport && !reportState.done ? (
        <form action={reportAction} className="mt-1 w-full space-y-2 rounded-2xl border border-line bg-ivory/60 p-3">
          <input type="hidden" name="messageId" value={messageId} />
          <label className="block text-xs font-medium text-slate" htmlFor={`report-category-${messageId}`}>
            What went wrong?
          </label>
          <select
            id={`report-category-${messageId}`}
            name="category"
            defaultValue="incorrect"
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
          >
            <option value="incorrect">The answer seems incorrect</option>
            <option value="unsafe">It felt unsafe or unkind</option>
            <option value="unclear">It was unclear</option>
            <option value="other">Something else</option>
          </select>
          <textarea
            name="details"
            maxLength={500}
            rows={2}
            placeholder="Optional: what did you expect?"
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-slate/60 focus:border-teal focus:outline-none"
          />
          {reportState.error ? <p className="text-xs text-[#9a4b3a]">{reportState.error}</p> : null}
          <SubmitButton size="sm" variant="secondary" pendingLabel="Sending…">
            Send report
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
