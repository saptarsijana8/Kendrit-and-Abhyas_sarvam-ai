import { NextResponse } from "next/server";
import { isSarvamKeyConfigured, type DocAiOperation } from "@/lib/sarvam/config";
import { getDocumentJobResults, getDocumentJobStatus } from "@/lib/sarvam/document-ai";
import { SarvamError } from "@/lib/sarvam/errors";
import { guardPlayground, jsonError, mapSarvamError, readJsonBody } from "@/lib/sarvam/playground/route-kit";
import { getTemp } from "@/lib/sarvam/playground/temporary-storage";
import { firstSarvamIssue, sarvamDocAiJobSchema } from "@/lib/validation/sarvam-schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DemoJob {
  operation: DocAiOperation;
  results: unknown;
  pages: number;
}

/**
 * POST /api/sarvam/document-ai/job — poll a job's status or fetch its results.
 * Body: { jobId, action: "status" | "results", operation?, format?, demo? }.
 * Polling has no extra cost; the cost is charged at submission.
 */
export async function POST(request: Request) {
  const guarded = guardPlayground(request);
  if (guarded) return guarded;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = sarvamDocAiJobSchema.safeParse(body.data);
  if (!parsed.success) return jsonError("INVALID_INPUT", 400, firstSarvamIssue(parsed.error));
  const input = parsed.data;

  const demoJob = input.jobId.startsWith("demo-") ? getTemp<DemoJob>("docai-demo", input.jobId) : null;

  if (input.jobId.startsWith("demo-")) {
    if (!demoJob) return jsonError("JOB_NOT_FOUND", 404, "This demo job has expired. Submit the file again.");
    if (input.action === "status") {
      return NextResponse.json({
        mode: "demo",
        jobId: input.jobId,
        status: "completed",
        operation: demoJob.operation,
        usage: { pages_total: demoJob.pages, pages_succeeded: demoJob.pages },
        latencyMs: 0,
      });
    }
    return NextResponse.json({ mode: "demo", jobId: input.jobId, status: "completed", results: demoJob.results, latencyMs: 0 });
  }

  if (!isSarvamKeyConfigured()) {
    return mapSarvamError(new SarvamError("not_configured", "SARVAM_API_KEY is not set on the server."));
  }

  try {
    if (input.action === "status") {
      const status = await getDocumentJobStatus(input.jobId);
      return NextResponse.json({ mode: "real", ...status });
    }
    const results = await getDocumentJobResults(input.jobId, input.format);
    return NextResponse.json({ mode: "real", jobId: input.jobId, results: results.results, latencyMs: results.latencyMs });
  } catch (error) {
    return mapSarvamError(error);
  }
}
