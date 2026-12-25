import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { mistakeConfidence, mistakeStatusFor } from "@/lib/learning/mistakes";
import { adminClient, createUser, expectError, serviceClient, userClient, type TestUser } from "./connection";

/**
 * Tests for the two atomic write functions added in migration 0004.
 *
 * These exercise the real SQL: ownership, idempotency, the confidence rule and
 * — with a deliberately failing trigger — that a mid-function error rolls the
 * whole write back.
 */

let admin: Client;
let service: Client;
let student: TestUser;
let otherStudent: TestUser;

const TOPIC = "11111111-1111-4111-8111-111111111112"; // Linear equations (seed)
const QUESTION_1 = "bbbbbbbb-0000-4000-8000-000000000001";
const QUESTION_2 = "bbbbbbbb-0000-4000-8000-000000000002";

beforeAll(async () => {
  admin = await adminClient();
  service = await serviceClient();
  student = await createUser(admin, { displayName: "Atomic Learner" });
  otherStudent = await createUser(admin, { displayName: "Other Learner" });
});

afterAll(async () => {
  await service.end();
  await admin.end();
});

async function makeCard(userId: string): Promise<string> {
  const res = await service.query<{ id: string }>(
    "insert into public.flashcards (user_id, front, back, source_type, fsrs_state, due_at) values ($1, 'f', 'b', 'personal', '{}'::jsonb, now()) returning id",
    [userId],
  );
  return res.rows[0]!.id;
}

async function makeAttempt(userId: string, questionIds: string[]): Promise<string> {
  const res = await service.query<{ id: string }>(
    "insert into public.quiz_attempts (user_id, topic_id, question_ids, idempotency_key) values ($1, $2, $3::uuid[], $4) returning id",
    [userId, TOPIC, questionIds, `atomic-${Date.now()}-${Math.random()}`],
  );
  return res.rows[0]!.id;
}

/** Call the review RPC with the compare-and-swap arguments. */
function reviewCall(
  client: Client,
  opts: {
    userId: string;
    cardId: string;
    rating: number;
    expectedRevision: number;
    expectedState?: unknown;
    nextState?: unknown;
    dueAt?: string;
  },
) {
  return client.query<{ result: { status: string; revision?: number } }>(
    "select public.record_card_review($1, $2, $3::smallint, $4::integer, $5::jsonb, $6::jsonb, $7::timestamptz, '{}'::jsonb, '{}'::jsonb) as result",
    [
      opts.userId,
      opts.cardId,
      opts.rating,
      opts.expectedRevision,
      JSON.stringify(opts.expectedState ?? {}),
      JSON.stringify(opts.nextState ?? { due: "2026-02-01T00:00:00.000Z", reps: 1 }),
      opts.dueAt ?? "2026-02-01T00:00:00.000Z",
    ],
  );
}

describe("record_card_review", () => {
  it("writes card state, review log and learning event together", async () => {
    const cardId = await makeCard(student.id);

    const res = await reviewCall(service, {
      userId: student.id,
      cardId,
      rating: 3,
      expectedRevision: 0,
      nextState: { due: "2026-02-01T00:00:00.000Z", reps: 1 },
    });
    expect(res.rows[0]!.result.status).toBe("ok");

    const card = await admin.query("select due_at, fsrs_state, fsrs_revision from public.flashcards where id = $1", [cardId]);
    expect(new Date(card.rows[0].due_at).toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(card.rows[0].fsrs_state.reps).toBe(1);
    expect(card.rows[0].fsrs_revision).toBe(1);

    const logs = await admin.query("select id from public.review_logs where card_id = $1", [cardId]);
    expect(logs.rows).toHaveLength(1);

    const events = await admin.query("select id from public.learning_events where source_id = $1 and event_type = 'flashcard_review'", [cardId]);
    expect(events.rows).toHaveLength(1);
  });

  it("refuses another learner's card and writes nothing", async () => {
    const cardId = await makeCard(student.id);
    const res = await reviewCall(service, { userId: otherStudent.id, cardId, rating: 3, expectedRevision: 0 });
    expect(res.rows[0]!.result.status).toBe("not_found");

    const logs = await admin.query("select id from public.review_logs where card_id = $1", [cardId]);
    expect(logs.rows).toHaveLength(0);
  });

  it("rejects an out-of-range rating", async () => {
    const cardId = await makeCard(student.id);
    const code = await expectError(
      service,
      "select public.record_card_review($1, $2, 9::smallint, 0::integer, '{}'::jsonb, '{}'::jsonb, now(), '{}'::jsonb, '{}'::jsonb)",
      [student.id, cardId],
    );
    expect(code).toBe("22023");
  });

  it("requires the expected revision and state", async () => {
    const cardId = await makeCard(student.id);
    const code = await expectError(
      service,
      "select public.record_card_review($1, $2, 3::smallint, null::integer, '{}'::jsonb, '{}'::jsonb, now(), '{}'::jsonb, '{}'::jsonb)",
      [student.id, cardId],
    );
    expect(code).toBe("22023");
  });

  it("cannot be executed by a signed-in user", async () => {
    const cardId = await makeCard(student.id);
    const c = await userClient(student.id);
    const code = await expectError(
      c,
      "select public.record_card_review($1, $2, 3::smallint, 0::integer, '{}'::jsonb, '{}'::jsonb, now(), '{}'::jsonb, '{}'::jsonb)",
      [student.id, cardId],
    );
    expect(code).toBe("42501");
    await c.end();
  });

  it("rolls everything back when the review log write fails mid-function", async () => {
    const cardId = await makeCard(student.id);
    const before = await admin.query("select due_at, fsrs_revision from public.flashcards where id = $1", [cardId]);

    await admin.query(`
      create or replace function public.test_fail_review_log() returns trigger language plpgsql as $$
      begin raise exception 'simulated failure'; end; $$;
      create trigger test_fail_review_log before insert on public.review_logs
        for each row execute function public.test_fail_review_log();
    `);

    try {
      const code = await expectError(
        service,
        "select public.record_card_review($1, $2, 3::smallint, 0::integer, '{}'::jsonb, $3::jsonb, $4::timestamptz, '{}'::jsonb, '{}'::jsonb)",
        [student.id, cardId, JSON.stringify({ reps: 5 }), "2030-01-01T00:00:00.000Z"],
      );
      expect(code).toBe("P0001");
    } finally {
      await admin.query("drop trigger if exists test_fail_review_log on public.review_logs; drop function if exists public.test_fail_review_log();");
    }

    // Nothing from the failed call survives — not the card update, not the event.
    const after = await admin.query("select due_at, fsrs_state, fsrs_revision from public.flashcards where id = $1", [cardId]);
    expect(after.rows[0].due_at).toEqual(before.rows[0].due_at);
    expect(after.rows[0].fsrs_state).toEqual({});
    expect(after.rows[0].fsrs_revision).toBe(before.rows[0].fsrs_revision);

    const logs = await admin.query("select id from public.review_logs where card_id = $1", [cardId]);
    expect(logs.rows).toHaveLength(0);
  });
});

describe("record_card_review concurrency (C-3)", () => {
  it("bumps the revision on success and returns the new one", async () => {
    const cardId = await makeCard(student.id);
    const res = await reviewCall(service, { userId: student.id, cardId, rating: 3, expectedRevision: 0 });
    expect(res.rows[0]!.result.status).toBe("ok");
    expect(res.rows[0]!.result.revision).toBe(1);

    const card = await admin.query("select fsrs_revision from public.flashcards where id = $1", [cardId]);
    expect(card.rows[0].fsrs_revision).toBe(1);
  });

  it("rejects a stale revision and writes nothing at all", async () => {
    const cardId = await makeCard(student.id);
    const first = await reviewCall(service, { userId: student.id, cardId, rating: 3, expectedRevision: 0 });
    expect(first.rows[0]!.result.status).toBe("ok");

    // A second caller still holding the pre-review snapshot (revision 0).
    const stale = await reviewCall(service, {
      userId: student.id,
      cardId,
      rating: 4,
      expectedRevision: 0,
      nextState: { due: "2030-01-01T00:00:00.000Z", reps: 99 },
      dueAt: "2030-01-01T00:00:00.000Z",
    });
    expect(stale.rows[0]!.result.status).toBe("conflict");

    const card = await admin.query("select fsrs_state, fsrs_revision, due_at from public.flashcards where id = $1", [cardId]);
    expect(card.rows[0].fsrs_revision).toBe(1);
    expect(card.rows[0].fsrs_state.reps).toBe(1); // the stale 99 was not written
    expect(new Date(card.rows[0].due_at).toISOString()).toBe("2026-02-01T00:00:00.000Z");

    const logs = await admin.query("select id from public.review_logs where card_id = $1", [cardId]);
    expect(logs.rows).toHaveLength(1); // only the winning review
    const events = await admin.query("select id from public.learning_events where source_id = $1", [cardId]);
    expect(events.rows).toHaveLength(1);
  });

  it("rejects a matching revision whose state does not match (defence in depth)", async () => {
    const cardId = await makeCard(student.id);
    const res = await reviewCall(service, {
      userId: student.id,
      cardId,
      rating: 3,
      expectedRevision: 0,
      expectedState: { reps: 7 }, // revision is right, the state it came from is not
    });
    expect(res.rows[0]!.result.status).toBe("conflict");

    const card = await admin.query("select fsrs_revision, fsrs_state from public.flashcards where id = $1", [cardId]);
    expect(card.rows[0].fsrs_revision).toBe(0);
    expect(card.rows[0].fsrs_state).toEqual({});
    const logs = await admin.query("select id from public.review_logs where card_id = $1", [cardId]);
    expect(logs.rows).toHaveLength(0);
  });

  it("two concurrent reviews from the same snapshot: exactly one wins", async () => {
    const cardId = await makeCard(student.id);
    const [clientA, clientB] = await Promise.all([serviceClient(), serviceClient()]);

    try {
      // Both read revision 0 and both calculate from it, as two tabs would.
      const [resA, resB] = await Promise.all([
        reviewCall(clientA, { userId: student.id, cardId, rating: 3, expectedRevision: 0 }),
        reviewCall(clientB, { userId: student.id, cardId, rating: 4, expectedRevision: 0 }),
      ]);

      const statuses = [resA.rows[0]!.result.status, resB.rows[0]!.result.status].sort();
      expect(statuses).toEqual(["conflict", "ok"]);

      const card = await admin.query("select fsrs_revision from public.flashcards where id = $1", [cardId]);
      expect(card.rows[0].fsrs_revision).toBe(1);

      const logs = await admin.query("select rating from public.review_logs where card_id = $1", [cardId]);
      expect(logs.rows).toHaveLength(1);
      const winnerRating = resA.rows[0]!.result.status === "ok" ? 3 : 4;
      expect(logs.rows[0].rating).toBe(winnerRating);
    } finally {
      await clientA.end();
      await clientB.end();
    }
  });

  it("accepts the next review when it is calculated from the fresh state", async () => {
    const cardId = await makeCard(student.id);
    const stateAfterFirst = { due: "2026-02-01T00:00:00.000Z", reps: 1, stability: 2.3 };

    const first = await reviewCall(service, {
      userId: student.id,
      cardId,
      rating: 3,
      expectedRevision: 0,
      nextState: stateAfterFirst,
      dueAt: "2026-02-01T00:00:00.000Z",
    });
    expect(first.rows[0]!.result.status).toBe("ok");

    // Re-read the card, as the action does before the next review.
    const fresh = await admin.query("select fsrs_revision, fsrs_state from public.flashcards where id = $1", [cardId]);
    const second = await reviewCall(service, {
      userId: student.id,
      cardId,
      rating: 3,
      expectedRevision: fresh.rows[0].fsrs_revision,
      expectedState: fresh.rows[0].fsrs_state,
      nextState: { due: "2026-02-05T00:00:00.000Z", reps: 2 },
      dueAt: "2026-02-05T00:00:00.000Z",
    });

    expect(second.rows[0]!.result.status).toBe("ok");
    expect(second.rows[0]!.result.revision).toBe(2);
  });
});

describe("submit_quiz_attempt", () => {
  const responses = [
    { question_id: QUESTION_1, answer_index: 1, is_correct: true, confidence: 4, hints_used: 0, mistake_category: null },
    { question_id: QUESTION_2, answer_index: 0, is_correct: false, confidence: 2, hints_used: 0, mistake_category: "uncertain_guess" },
  ];

  it("grades an attempt atomically and counts the totals itself", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1, QUESTION_2]);

    const res = await service.query<{ result: { status: string; total: number; correct: number } }>(
      "select public.submit_quiz_attempt($1, $2, $3::jsonb, $4::jsonb, $5::jsonb) as result",
      [
        student.id,
        attemptId,
        JSON.stringify(responses),
        JSON.stringify([{ topic_id: TOPIC, evidence_count: 2, mastery_band: "building", evidence_summary: { score: 0, correct: 1, incorrect: 1 } }]),
        JSON.stringify([{ topic_id: TOPIC, category: "uncertain_guess", description: "An uncertain guess showed up." }]),
      ],
    );

    expect(res.rows[0]!.result.status).toBe("submitted");
    expect(res.rows[0]!.result.total).toBe(2);
    expect(res.rows[0]!.result.correct).toBe(1);

    const attempt = await admin.query("select submitted_at, result_summary from public.quiz_attempts where id = $1", [attemptId]);
    expect(attempt.rows[0].submitted_at).not.toBeNull();
    expect(attempt.rows[0].result_summary.total).toBe(2);
    expect(attempt.rows[0].result_summary.correct).toBe(1);

    const stored = await admin.query("select is_correct, mistake_category from public.question_responses where attempt_id = $1 order by question_id", [attemptId]);
    expect(stored.rows).toHaveLength(2);

    const events = await admin.query("select id from public.learning_events where source_id = $1 and event_type = 'quiz_answer'", [attemptId]);
    expect(events.rows).toHaveLength(1);

    const mastery = await admin.query("select evidence_count, mastery_band from public.topic_mastery where user_id = $1 and topic_id = $2", [student.id, TOPIC]);
    expect(mastery.rows[0].evidence_count).toBe(2);
    expect(mastery.rows[0].mastery_band).toBe("building");

    const pattern = await admin.query(
      "select confidence, status, evidence_event_ids from public.mistake_patterns where user_id = $1 and topic_id = $2 and category = 'uncertain_guess'",
      [student.id, TOPIC],
    );
    expect(pattern.rows).toHaveLength(1);
    expect(Number(pattern.rows[0].confidence)).toBe(0.4);
    expect(pattern.rows[0].status).toBe("tentative");
    expect(pattern.rows[0].evidence_event_ids).toHaveLength(1);
  });

  it("returns already_submitted on a second call and writes nothing more", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1, QUESTION_2]);
    const params = [student.id, attemptId, JSON.stringify(responses), "[]", "[]"];

    await service.query("select public.submit_quiz_attempt($1, $2, $3::jsonb, $4::jsonb, $5::jsonb)", params);
    const second = await service.query<{ result: { status: string } }>(
      "select public.submit_quiz_attempt($1, $2, $3::jsonb, $4::jsonb, $5::jsonb) as result",
      params,
    );

    expect(second.rows[0]!.result.status).toBe("already_submitted");
    const rows = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(rows.rows).toHaveLength(2);
  });

  it("refuses another learner's attempt", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1]);
    const res = await service.query<{ result: { status: string } }>(
      "select public.submit_quiz_attempt($1, $2, $3::jsonb, '[]', '[]') as result",
      [otherStudent.id, attemptId, JSON.stringify([responses[0]])],
    );
    expect(res.rows[0]!.result.status).toBe("not_found");
    const rows = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(rows.rows).toHaveLength(0);
  });

  it("rejects a response for a question that is not in the attempt, and writes nothing", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1]);
    const code = await expectError(
      service,
      "select public.submit_quiz_attempt($1, $2, $3::jsonb, '[]', '[]')",
      [student.id, attemptId, JSON.stringify(responses)], // includes QUESTION_2
    );
    expect(code).toBe("22023");

    const rows = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(rows.rows).toHaveLength(0);
    const attempt = await admin.query("select submitted_at from public.quiz_attempts where id = $1", [attemptId]);
    expect(attempt.rows[0].submitted_at).toBeNull();
  });

  it("cannot be executed by a signed-in user", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1]);
    const c = await userClient(student.id);
    const code = await expectError(c, "select public.submit_quiz_attempt($1, $2, $3::jsonb, '[]', '[]')", [
      student.id,
      attemptId,
      JSON.stringify([responses[0]]),
    ]);
    expect(code).toBe("42501");
    await c.end();
  });

  it("rolls everything back when a later step fails mid-function", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1, QUESTION_2]);

    await admin.query(`
      create or replace function public.test_fail_mastery() returns trigger language plpgsql as $$
      begin raise exception 'simulated failure'; end; $$;
      create trigger test_fail_mastery before insert on public.topic_mastery
        for each row execute function public.test_fail_mastery();
    `);

    try {
      const code = await expectError(
        service,
        "select public.submit_quiz_attempt($1, $2, $3::jsonb, $4::jsonb, $5::jsonb)",
        [
          student.id,
          attemptId,
          JSON.stringify(responses),
          JSON.stringify([{ topic_id: TOPIC, evidence_count: 1, mastery_band: "building", evidence_summary: {} }]),
          "[]",
        ],
      );
      expect(code).toBe("P0001");
    } finally {
      await admin.query("drop trigger if exists test_fail_mastery on public.topic_mastery; drop function if exists public.test_fail_mastery();");
    }

    const rows = await admin.query("select id from public.question_responses where attempt_id = $1", [attemptId]);
    expect(rows.rows).toHaveLength(0);
    const attempt = await admin.query("select submitted_at from public.quiz_attempts where id = $1", [attemptId]);
    expect(attempt.rows[0].submitted_at).toBeNull();
    const events = await admin.query("select id from public.learning_events where source_id = $1", [attemptId]);
    expect(events.rows).toHaveLength(0);
  });

  it("grows a mistake pattern across three attempts and confirms it", async () => {
    const wrong = [
      { question_id: QUESTION_1, answer_index: 3, is_correct: false, confidence: 1, hints_used: 0, mistake_category: "uncertain_guess" },
    ];
    const confidences: number[] = [];
    const statuses: string[] = [];
    const evidenceCounts: number[] = [];

    for (let i = 0; i < 3; i += 1) {
      const attemptId = await makeAttempt(student.id, [QUESTION_1]);
      await service.query("select public.submit_quiz_attempt($1, $2, $3::jsonb, '[]', $4::jsonb)", [
        student.id,
        attemptId,
        JSON.stringify(wrong),
        JSON.stringify([{ topic_id: TOPIC, category: "uncertain_guess", description: "An uncertain guess showed up." }]),
      ]);
      const row = await admin.query(
        "select confidence, status, evidence_event_ids from public.mistake_patterns where user_id = $1 and topic_id = $2 and category = 'uncertain_guess'",
        [student.id, TOPIC],
      );
      confidences.push(Number(row.rows[0].confidence));
      statuses.push(row.rows[0].status);
      evidenceCounts.push(row.rows[0].evidence_event_ids.length);
    }

    // The three attempts add on top of the pattern the first test created.
    expect(confidences.at(-1)).toBeGreaterThan(confidences[0]!);
    expect(statuses.at(-1)).toBe("confirmed");
    expect(evidenceCounts.at(-1)).toBeGreaterThan(evidenceCounts[0]!);
  });
});

describe("submit_quiz_attempt — compatibility with pre-0004 partial attempts", () => {
  it("finishes an attempt that was left with responses but never submitted", async () => {
    const attemptId = await makeAttempt(student.id, [QUESTION_1, QUESTION_2]);

    // The old code could insert responses and then fail before marking the attempt.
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
    expect(res.rows[0]!.result.correct).toBe(1);

    const rows = await admin.query("select question_id, is_correct from public.question_responses where attempt_id = $1", [attemptId]);
    expect(rows.rows).toHaveLength(2); // replaced in place, not duplicated
    expect(rows.rows.find((r) => r.question_id === QUESTION_1)?.is_correct).toBe(true);

    const attempt = await admin.query("select submitted_at from public.quiz_attempts where id = $1", [attemptId]);
    expect(attempt.rows[0].submitted_at).not.toBeNull();
  });
});

describe("mistake confidence rule parity", () => {
  it("the SQL helper and the TypeScript rule agree for 1..8 observations", async () => {
    for (let count = 1; count <= 8; count += 1) {
      const res = await admin.query<{ c: string; s: string }>(
        "select public.mistake_confidence($1)::text as c, public.mistake_status($1) as s",
        [count],
      );
      expect(Number(res.rows[0]!.c)).toBe(mistakeConfidence(count));
      expect(res.rows[0]!.s).toBe(mistakeStatusFor(count));
    }
  });

  it("the helpers are not executable by a signed-in user", async () => {
    const c = await userClient(student.id);
    expect(await expectError(c, "select public.mistake_confidence(3)")).toBe("42501");
    await c.end();
  });
});
