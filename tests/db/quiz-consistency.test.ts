import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client, QueryResult } from "pg";
import { adminClient, createUser, serviceClient, type TestUser } from "./connection";

/**
 * Migration compatibility: an attempt written by the pre-0004 submission code
 * could have question_responses rows with submitted_at still NULL.
 *
 * These tests create that exact state, then check that
 *   - scripts/check-quiz-attempt-consistency.sql reports it (read only), and
 *   - scripts/recover-quiz-attempts.sql repairs it without deleting anything.
 */

const SCRIPTS = path.resolve(__dirname, "../../scripts");
const CHECK_SQL = readFileSync(path.join(SCRIPTS, "check-quiz-attempt-consistency.sql"), "utf8");
const RECOVER_SQL = readFileSync(path.join(SCRIPTS, "recover-quiz-attempts.sql"), "utf8");

const TOPIC = "11111111-1111-4111-8111-111111111112";
const QUESTION_1 = "bbbbbbbb-0000-4000-8000-000000000001";
const QUESTION_2 = "bbbbbbbb-0000-4000-8000-000000000002";

let admin: Client;
let service: Client;
let student: TestUser;

beforeAll(async () => {
  admin = await adminClient();
  service = await serviceClient();
  student = await createUser(admin, { displayName: "Recovery Learner" });
});

afterAll(async () => {
  await service.end();
  await admin.end();
});

/** Run a multi-statement script; returns one result per SELECT in the file. */
async function runScript(client: Client, sql: string): Promise<QueryResult[]> {
  const result = await client.query(sql);
  return Array.isArray(result) ? (result as unknown as QueryResult[]) : [result as QueryResult];
}

async function makeAttempt(questionIds: string[]): Promise<string> {
  const res = await service.query<{ id: string }>(
    "insert into public.quiz_attempts (user_id, topic_id, question_ids, idempotency_key) values ($1, $2, $3::uuid[], $4) returning id",
    [student.id, TOPIC, questionIds, `recover-${Date.now()}-${Math.random()}`],
  );
  return res.rows[0]!.id;
}

describe("pre-0004 partial quiz attempts", () => {
  it("are detected by the read-only check and repaired by the recovery script", async () => {
    const attemptId = await makeAttempt([QUESTION_1, QUESTION_2]);

    // The state the old code could leave: responses written, attempt not submitted.
    await service.query(
      "insert into public.question_responses (attempt_id, question_id, user_id, answer, is_correct) values ($1, $2, $3, '{\"index\":1}'::jsonb, true)",
      [attemptId, QUESTION_1, student.id],
    );

    // 1. Detection — first result set (unsubmitted attempt with responses).
    const detected = await runScript(admin, CHECK_SQL);
    const unsubmitted = detected[0]!.rows as Array<{ attempt_id: string; saved_responses: string }>;
    const found = unsubmitted.find((row) => row.attempt_id === attemptId);
    expect(found).toBeTruthy();
    expect(Number(found!.saved_responses)).toBe(1);

    // 2. Recovery — fills in submitted_at and the summary, adds the event.
    await runScript(admin, RECOVER_SQL);

    const attempt = await admin.query("select submitted_at, result_summary from public.quiz_attempts where id = $1", [attemptId]);
    expect(attempt.rows[0].submitted_at).not.toBeNull();
    expect(attempt.rows[0].result_summary.total).toBe(1);
    expect(attempt.rows[0].result_summary.correct).toBe(1);
    expect(attempt.rows[0].result_summary.recovered).toBe(true);

    const events = await admin.query("select id from public.learning_events where source_id = $1 and event_type = 'quiz_answer'", [attemptId]);
    expect(events.rows).toHaveLength(1);

    // The response row was not deleted or duplicated.
    const responses = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(responses.rows).toHaveLength(1);

    // 3. The check is clean afterwards.
    const after = await runScript(admin, CHECK_SQL);
    expect(after[0]!.rows.some((row) => (row as { attempt_id: string }).attempt_id === attemptId)).toBe(false);
    expect(after[1]!.rows.some((row) => (row as { attempt_id: string }).attempt_id === attemptId)).toBe(false);
    expect(after[2]!.rows.some((row) => (row as { attempt_id: string }).attempt_id === attemptId)).toBe(false);
  });

  it("recovery is idempotent — a second run changes nothing", async () => {
    const attemptId = await makeAttempt([QUESTION_1]);
    await service.query(
      "insert into public.question_responses (attempt_id, question_id, user_id, answer, is_correct) values ($1, $2, $3, '{\"index\":0}'::jsonb, false)",
      [attemptId, QUESTION_1, student.id],
    );

    await runScript(admin, RECOVER_SQL);
    const first = await admin.query("select submitted_at, result_summary from public.quiz_attempts where id = $1", [attemptId]);

    await runScript(admin, RECOVER_SQL);
    const second = await admin.query("select submitted_at, result_summary from public.quiz_attempts where id = $1", [attemptId]);

    expect(second.rows[0].submitted_at).toEqual(first.rows[0].submitted_at);
    expect(second.rows[0].result_summary).toEqual(first.rows[0].result_summary);

    const events = await admin.query("select id from public.learning_events where source_id = $1 and event_type = 'quiz_answer'", [attemptId]);
    expect(events.rows).toHaveLength(1);
  });

  it("a learner re-submitting a partial attempt completes it through the RPC (no script needed)", async () => {
    const attemptId = await makeAttempt([QUESTION_1, QUESTION_2]);
    await service.query(
      "insert into public.question_responses (attempt_id, question_id, user_id, answer, is_correct) values ($1, $2, $3, '{\"index\":3}'::jsonb, false)",
      [attemptId, QUESTION_1, student.id],
    );

    const res = await service.query<{ result: { status: string; total: number; correct: number } }>(
      "select public.submit_quiz_attempt($1, $2, $3::jsonb, '[]', '[]') as result",
      [
        student.id,
        attemptId,
        JSON.stringify([
          { question_id: QUESTION_1, answer_index: 1, is_correct: true, confidence: 4, hints_used: 0, mistake_category: null },
          { question_id: QUESTION_2, answer_index: 0, is_correct: false, confidence: 2, hints_used: 0, mistake_category: "uncertain_guess" },
        ]),
      ],
    );

    expect(res.rows[0]!.result.status).toBe("submitted");
    expect(res.rows[0]!.result.total).toBe(2);

    const responses = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(responses.rows).toHaveLength(2);
  });
});
