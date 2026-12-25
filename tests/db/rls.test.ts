import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import {
  adminClient,
  anonClient,
  createUser,
  expectError,
  serviceClient,
  userClient,
  type TestUser,
} from "./connection";

/**
 * Row Level Security and authorization tests, run against a real PostgreSQL
 * 16 server with the three migrations applied (see tests/db/global-setup.ts).
 *
 * The roles mirror Supabase: `authenticated` (signed-in user), `anon`
 * (visitor), `service_role` (server, bypasses RLS).
 */

let admin: Client;
let service: Client;

let studentA: TestUser;
let studentB: TestUser;
let teacher1: TestUser;
let teacher2: TestUser;
let class1: string;
let class2: string;

const SEED_QUESTION = "bbbbbbbb-0000-4000-8000-000000000001";
const SEED_TOPIC = "11111111-1111-4111-8111-111111111112";

beforeAll(async () => {
  admin = await adminClient();
  service = await serviceClient();

  studentA = await createUser(admin, { displayName: "Asha Learner" });
  studentB = await createUser(admin, { displayName: "Bilal Learner" });
  teacher1 = await createUser(admin, { displayName: "Ms Rao", role: "teacher" });
  teacher2 = await createUser(admin, { displayName: "Mr Sen", role: "teacher" });

  const c1 = await service.query<{ id: string }>(
    "insert into public.classes (name, join_code, teacher_id) values ('Class One', 'AAAA2222', $1) returning id",
    [teacher1.id],
  );
  const c2 = await service.query<{ id: string }>(
    "insert into public.classes (name, join_code, teacher_id) values ('Class Two', 'BBBB3333', $1) returning id",
    [teacher2.id],
  );
  class1 = c1.rows[0]!.id;
  class2 = c2.rows[0]!.id;

  await service.query("insert into public.class_members (class_id, student_id) values ($1, $2)", [class1, studentA.id]);
  await service.query("insert into public.class_members (class_id, student_id) values ($1, $2)", [class2, studentB.id]);
});

afterAll(async () => {
  await service.end();
  await admin.end();
});

describe("profiles and role escalation", () => {
  it("creates a student profile on signup and never lets the signer choose a role", async () => {
    const res = await admin.query("select role from public.profiles where id = $1", [studentA.id]);
    expect(res.rows[0].role).toBe("student");
  });

  it("blocks a student from promoting themselves by UPDATE", async () => {
    const c = await userClient(studentA.id);
    const code = await expectError(c, "update public.profiles set role = 'teacher' where id = $1", [studentA.id]);
    expect(code).toBe("42501");
    await c.end();
    const check = await admin.query("select role from public.profiles where id = $1", [studentA.id]);
    expect(check.rows[0].role).toBe("student");
  });

  it("blocks a student from inserting a new profile row", async () => {
    const c = await userClient(studentA.id);
    const code = await expectError(c, "insert into public.profiles (id, display_name, role) values (gen_random_uuid(), 'x', 'teacher')");
    expect(code).toBe("42501");
    await c.end();
  });

  it("lets a student edit only their own profile", async () => {
    const c = await userClient(studentA.id);
    const own = await c.query("update public.profiles set display_name = 'Asha' where id = $1", [studentA.id]);
    expect(own.rowCount).toBe(1);
    const other = await c.query("update public.profiles set display_name = 'hacked' where id = $1", [studentB.id]);
    expect(other.rowCount).toBe(0);
    await c.end();
  });

  it("rejects an invalid preferred language value", async () => {
    const c = await userClient(studentA.id);
    const code = await expectError(c, "update public.profiles set preferred_language = 'fr' where id = $1", [studentA.id]);
    expect(code).toBe("23514");
    await c.end();
  });
});

describe("question content and answer keys", () => {
  it("lets a signed-in learner read learner-safe question columns", async () => {
    const c = await userClient(studentA.id);
    const res = await c.query("select id, prompt, options from public.questions where id = $1", [SEED_QUESTION]);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].options).toHaveLength(4);
    await c.end();
  });

  it("no longer exposes an explanation column on the learner-readable table (S5)", async () => {
    const c = await userClient(studentA.id);
    const res = await c.query("select * from public.questions where id = $1", [SEED_QUESTION]);
    expect(res.fields.map((f) => f.name)).not.toContain("explanation");
    expect(res.fields.map((f) => f.name)).not.toContain("answer_key");
    await c.end();

    const cols = await admin.query(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'questions'",
    );
    expect(cols.rows.map((r) => r.column_name)).not.toContain("explanation");

    const keyCols = await admin.query(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'question_answer_keys'",
    );
    expect(keyCols.rows.map((r) => r.column_name)).toContain("explanation");
  });

  it("returns no answer keys to a student and none to an unrelated teacher (S7)", async () => {
    const student = await userClient(studentA.id);
    const s = await student.query("select * from public.question_answer_keys");
    expect(s.rows).toHaveLength(0);
    await student.end();

    const otherTeacher = await userClient(teacher2.id);
    const t = await otherTeacher.query("select * from public.question_answer_keys");
    expect(t.rows).toHaveLength(0);
    await otherTeacher.end();
  });

  it("lets a teacher read and author only their own question keys", async () => {
    const t = await userClient(teacher1.id);
    const q = await t.query<{ id: string }>(
      "insert into public.questions (topic_id, prompt, options, status, created_by) values ($1, 'Teacher draft?', '[\"a\",\"b\"]'::jsonb, 'draft', $2) returning id",
      [SEED_TOPIC, teacher1.id],
    );
    const qid = q.rows[0]!.id;
    const key = await t.query(
      "insert into public.question_answer_keys (question_id, answer_key, explanation) values ($1, '{\"correct_index\":0}'::jsonb, 'because')",
      [qid],
    );
    expect(key.rowCount).toBe(1);
    const own = await t.query("select question_id from public.question_answer_keys where question_id = $1", [qid]);
    expect(own.rows).toHaveLength(1);
    await t.end();

    const other = await userClient(teacher2.id);
    const seen = await other.query("select question_id from public.question_answer_keys where question_id = $1", [qid]);
    expect(seen.rows).toHaveLength(0);
    await other.end();
  });

  it("lets a teacher author a draft material, and blocks a student from doing so", async () => {
    const t = await userClient(teacher1.id);
    const ok = await t.query(
      "insert into public.learning_materials (topic_id, title, body, status, created_by) values ($1, 'Draft note', 'Body', 'draft', $2)",
      [SEED_TOPIC, teacher1.id],
    );
    expect(ok.rowCount).toBe(1);
    await t.end();

    const s = await userClient(studentA.id);
    const code = await expectError(
      s,
      "insert into public.learning_materials (topic_id, title, body, status, created_by) values ($1, 'x', 'y', 'draft', $2)",
      [SEED_TOPIC, studentA.id],
    );
    expect(code).toBe("42501");
    await s.end();
  });
});

describe("learning evidence is server-written (S2)", () => {
  it("blocks a student from inserting learning events, mastery, attempts or responses", async () => {
    const c = await userClient(studentA.id);
    expect(
      await expectError(c, "insert into public.learning_events (user_id, event_type) values ($1, 'tutor_question')", [studentA.id]),
    ).toBe("42501");
    expect(
      await expectError(
        c,
        "insert into public.topic_mastery (user_id, topic_id, evidence_count, mastery_band) values ($1, $2, 99, 'strong')",
        [studentA.id, SEED_TOPIC],
      ),
    ).toBe("42501");
    expect(
      await expectError(c, "insert into public.quiz_attempts (user_id, idempotency_key) values ($1, 'k1')", [studentA.id]),
    ).toBe("42501");
    expect(
      await expectError(c, "insert into public.review_logs (card_id, user_id, rating) values (gen_random_uuid(), $1, 4)", [studentA.id]),
    ).toBe("42501");
    await c.end();
  });

  it("blocks a student from updating or deleting their own evidence rows", async () => {
    const attempt = await service.query<{ id: string }>(
      "insert into public.quiz_attempts (user_id, idempotency_key) values ($1, $2) returning id",
      [studentA.id, `idem-${Date.now()}`],
    );
    const id = attempt.rows[0]!.id;

    const c = await userClient(studentA.id);
    expect(await expectError(c, "update public.quiz_attempts set result_summary = '{}'::jsonb where id = $1", [id])).toBe("42501");
    expect(await expectError(c, "delete from public.quiz_attempts where id = $1", [id])).toBe("42501");
    const read = await c.query("select id from public.quiz_attempts where id = $1", [id]);
    expect(read.rows).toHaveLength(1);
    await c.end();
  });

  it("lets the service role write evidence on behalf of a learner", async () => {
    const res = await service.query(
      "insert into public.learning_events (user_id, event_type, topic_id, observed_data) values ($1, 'tutor_question', $2, '{\"source\":\"test\"}'::jsonb)",
      [studentA.id, SEED_TOPIC],
    );
    expect(res.rowCount).toBe(1);
  });

  it("keeps one learner's evidence invisible to another learner", async () => {
    const c = await userClient(studentB.id);
    const res = await c.query("select id from public.learning_events where user_id = $1", [studentA.id]);
    expect(res.rows).toHaveLength(0);
    await c.end();
  });
});

describe("flashcards: content is the learner's, scheduler state is the server's", () => {
  it("allows an own card insert with safe columns only", async () => {
    const c = await userClient(studentA.id);
    const ok = await c.query(
      "insert into public.flashcards (user_id, front, back, source_type) values ($1, '2x+3=11', 'x=4', 'personal') returning id",
      [studentA.id],
    );
    expect(ok.rowCount).toBe(1);
    expect(await expectError(c, "insert into public.flashcards (user_id, front, back, fsrs_state) values ($1, 'f', 'b', '{\"stability\":99}'::jsonb)", [studentA.id])).toBe("42501");
    await c.end();
  });

  it("allows editing front/back but not the FSRS state or due date", async () => {
    const c = await userClient(studentA.id);
    const card = await c.query<{ id: string }>("select id from public.flashcards where user_id = $1 limit 1", [studentA.id]);
    const id = card.rows[0]!.id;
    const edit = await c.query("update public.flashcards set back = 'x = 4 (checked)' where id = $1", [id]);
    expect(edit.rowCount).toBe(1);
    expect(await expectError(c, "update public.flashcards set due_at = now() + interval '365 days' where id = $1", [id])).toBe("42501");
    expect(await expectError(c, "update public.flashcards set fsrs_state = '{}'::jsonb where id = $1", [id])).toBe("42501");
    await c.end();
  });

  it("hides one learner's cards from another", async () => {
    const c = await userClient(studentB.id);
    const res = await c.query("select id from public.flashcards where user_id = $1", [studentA.id]);
    expect(res.rows).toHaveLength(0);
    await c.end();
  });
});

describe("conversations and messages (S3)", () => {
  let convA: string;

  it("lets a learner create a conversation and post a user message", async () => {
    const c = await userClient(studentA.id);
    const conv = await c.query<{ id: string }>(
      "insert into public.conversations (user_id, title, language) values ($1, 'Algebra help', 'en') returning id",
      [studentA.id],
    );
    convA = conv.rows[0]!.id;
    const msg = await c.query(
      "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'user', 'How do I solve 2x+3=11?')",
      [convA, studentA.id],
    );
    expect(msg.rowCount).toBe(1);
    await c.end();
  });

  it("refuses a client-written assistant or system message", async () => {
    const c = await userClient(studentA.id);
    expect(
      await expectError(c, "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'assistant', 'fake')", [convA, studentA.id]),
    ).toBe("42501");
    expect(
      await expectError(c, "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'system', 'fake')", [convA, studentA.id]),
    ).toBe("42501");
    await c.end();
  });

  it("refuses a message written into another learner's conversation", async () => {
    const c = await userClient(studentB.id);
    expect(
      await expectError(c, "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'user', 'intrusion')", [convA, studentB.id]),
    ).toBe("42501");
    await c.end();
  });

  it("makes messages immutable to the client", async () => {
    const c = await userClient(studentA.id);
    const msg = await c.query<{ id: string }>("select id from public.messages where conversation_id = $1 limit 1", [convA]);
    expect(await expectError(c, "update public.messages set content = 'edited' where id = $1", [msg.rows[0]!.id])).toBe("42501");
    await c.end();
  });

  it("hides another learner's conversation and messages", async () => {
    const c = await userClient(studentB.id);
    expect((await c.query("select id from public.conversations where id = $1", [convA])).rows).toHaveLength(0);
    expect((await c.query("select id from public.messages where conversation_id = $1", [convA])).rows).toHaveLength(0);
    await c.end();
  });
});

describe("classes, membership and teacher access (S6, S8, S10, C4, C5)", () => {
  it("does not recurse between the classes and class_members policies (S6)", async () => {
    const teacher = await userClient(teacher1.id);
    const classes = await teacher.query("select id, name from public.classes");
    expect(classes.rows.map((r) => r.id)).toContain(class1);
    expect(classes.rows.map((r) => r.id)).not.toContain(class2);
    const members = await teacher.query("select student_id from public.class_members where class_id = $1", [class1]);
    expect(members.rows.map((r) => r.student_id)).toContain(studentA.id);
    await teacher.end();

    const student = await userClient(studentA.id);
    const visible = await student.query("select class_id from public.class_members");
    expect(visible.rows).toHaveLength(1);
    expect(visible.rows[0].class_id).toBe(class1);
    await student.end();
  });

  it("hides the join code from every client column list", async () => {
    const student = await userClient(studentA.id);
    expect(await expectError(student, "select join_code from public.classes where id = $1", [class1])).toBe("42501");
    await student.end();
  });

  it("lets only the owning teacher read the join code", async () => {
    const owner = await userClient(teacher1.id);
    const res = await owner.query<{ code: string }>("select public.get_class_join_code($1) as code", [class1]);
    expect(res.rows[0]!.code).toBe("AAAA2222");
    await owner.end();

    const other = await userClient(teacher2.id);
    expect(await expectError(other, "select public.get_class_join_code($1)", [class1])).toBe("42501");
    await other.end();

    const student = await userClient(studentA.id);
    expect(await expectError(student, "select public.get_class_join_code($1)", [class1])).toBe("42501");
    await student.end();
  });

  it("blocks direct client inserts into class_members (join must go through the server)", async () => {
    const c = await userClient(studentB.id);
    expect(await expectError(c, "insert into public.class_members (class_id, student_id) values ($1, $2)", [class1, studentB.id])).toBe("42501");
    await c.end();
  });

  it("gives the teacher a roster for their own class only", async () => {
    const owner = await userClient(teacher1.id);
    const res = await owner.query<{ student_id: string; display_name: string }>("select * from public.get_class_roster($1)", [class1]);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.student_id).toBe(studentA.id);
    expect(res.rows[0]!.display_name).toBe("Asha");
    await owner.end();

    const other = await userClient(teacher2.id);
    expect(await expectError(other, "select * from public.get_class_roster($1)", [class1])).toBe("42501");
    await other.end();

    const student = await userClient(studentA.id);
    expect(await expectError(student, "select * from public.get_class_roster($1)", [class1])).toBe("42501");
    await student.end();
  });

  it("returns aggregate-only class insights and refuses other callers", async () => {
    const owner = await userClient(teacher1.id);
    const res = await owner.query<{ topic_name: string; learners_asking: string; learners_with_mistakes: string }>(
      "select topic_name, learners_asking, learners_with_mistakes from public.get_class_topic_insights($1)",
      [class1],
    );
    expect(res.rows.length).toBeGreaterThan(0);
    const row = res.rows.find((r) => r.topic_name === "Linear equations");
    expect(row).toBeTruthy();
    expect(Number(row!.learners_asking)).toBeGreaterThanOrEqual(1);
    const columns = res.fields.map((f) => f.name);
    expect(columns).not.toContain("user_id");
    expect(columns).not.toContain("student_id");

    const weekly = await owner.query("select * from public.get_class_weekly_activity($1)", [class1]);
    expect(weekly.rows.length).toBeGreaterThanOrEqual(0);
    await owner.end();

    const other = await userClient(teacher2.id);
    expect(await expectError(other, "select * from public.get_class_topic_insights($1)", [class1])).toBe("42501");
    await other.end();
  });

  it("lets the teacher remove a member of their own class only", async () => {
    const other = await userClient(teacher2.id);
    const n = await other.query("delete from public.class_members where class_id = $1", [class1]);
    expect(n.rowCount).toBe(0);
    await other.end();
  });
});

describe("assignments", () => {
  it("lets a teacher assign a published question to their own class", async () => {
    const t = await userClient(teacher1.id);
    const res = await t.query(
      "insert into public.assignments (class_id, title, question_ids, created_by) values ($1, 'Practice 1', $2::uuid[], $3)",
      [class1, [SEED_QUESTION], teacher1.id],
    );
    expect(res.rowCount).toBe(1);
    await t.end();

    const member = await userClient(studentA.id);
    const seen = await member.query("select id from public.assignments where class_id = $1", [class1]);
    expect(seen.rows.length).toBeGreaterThanOrEqual(1);
    await member.end();

    const outsider = await userClient(studentB.id);
    expect((await outsider.query("select id from public.assignments where class_id = $1", [class1])).rows).toHaveLength(0);
    await outsider.end();
  });

  it("refuses an assignment into a class the teacher does not own", async () => {
    const t = await userClient(teacher1.id);
    expect(
      await expectError(t, "insert into public.assignments (class_id, title, question_ids, created_by) values ($1, 'x', $2::uuid[], $3)", [class2, [SEED_QUESTION], teacher1.id]),
    ).toBe("42501");
    await t.end();
  });

  it("refuses question ids that are unknown or not the teacher's", async () => {
    const t = await userClient(teacher1.id);
    const code = await expectError(
      t,
      "insert into public.assignments (class_id, title, question_ids, created_by) values ($1, 'x', array['99999999-0000-4000-8000-000000000000']::uuid[], $2)",
      [class1, teacher1.id],
    );
    expect(code).toBe("23514");
    await t.end();
  });
});

describe("AI reports (C1)", () => {
  let reportId: string;

  it("lets a learner file a report about their own tutor answer", async () => {
    const c = await userClient(studentA.id);
    const res = await c.query<{ id: string }>(
      "insert into public.ai_reports (user_id, category, details, message_excerpt) values ($1, 'incorrect', 'The hint was wrong', 'excerpt') returning id",
      [studentA.id],
    );
    reportId = res.rows[0]!.id;
    expect(reportId).toBeTruthy();
    await c.end();
  });

  it("shows the report to the teacher of the reporter's class only", async () => {
    const owner = await userClient(teacher1.id);
    const seen = await owner.query("select id from public.ai_reports where id = $1", [reportId]);
    expect(seen.rows).toHaveLength(1);
    await owner.end();

    const other = await userClient(teacher2.id);
    expect((await other.query("select id from public.ai_reports where id = $1", [reportId])).rows).toHaveLength(0);
    await other.end();

    const classmate = await userClient(studentB.id);
    expect((await classmate.query("select id from public.ai_reports where id = $1", [reportId])).rows).toHaveLength(0);
    await classmate.end();
  });

  it("lets the teacher change the review status but not rewrite the report", async () => {
    const owner = await userClient(teacher1.id);
    const upd = await owner.query("update public.ai_reports set status = 'reviewing', reviewed_by = $1, reviewed_at = now() where id = $2", [teacher1.id, reportId]);
    expect(upd.rowCount).toBe(1);
    expect(await expectError(owner, "update public.ai_reports set details = 'rewritten' where id = $1", [reportId])).toBe("42501");
    await owner.end();
  });

  it("does not let the reporter change the status themselves", async () => {
    const c = await userClient(studentA.id);
    const res = await c.query("update public.ai_reports set status = 'resolved' where id = $1", [reportId]);
    expect(res.rowCount).toBe(0);
    await c.end();
  });
});

describe("rate limiting (decision 7)", () => {
  it("allows exactly the configured number of calls per window", async () => {
    const bucket = `test:${Date.now()}`;
    const results: boolean[] = [];
    for (let i = 0; i < 4; i += 1) {
      const r = await service.query<{ ok: boolean }>("select public.consume_rate_limit($1, 3, 60) as ok", [bucket]);
      results.push(r.rows[0]!.ok);
    }
    expect(results).toEqual([true, true, true, false]);
  });

  it("is atomic under concurrent calls", async () => {
    const bucket = `concurrent:${Date.now()}`;
    const calls = Array.from({ length: 20 }, () =>
      service.query<{ ok: boolean }>("select public.consume_rate_limit($1, 5, 60) as ok", [bucket]),
    );
    const results = await Promise.all(calls);
    const allowed = results.filter((r) => r.rows[0]!.ok).length;
    expect(allowed).toBe(5);
  });

  it("is not executable by a signed-in user or an anonymous visitor", async () => {
    const c = await userClient(studentA.id);
    expect(await expectError(c, "select public.consume_rate_limit('x', 5, 60)")).toBe("42501");
    await c.end();

    const a = await anonClient();
    expect(await expectError(a, "select public.consume_rate_limit('x', 5, 60)")).toBe("42501");
    await a.end();
  });

  it("keeps the rate limit table private", async () => {
    const c = await userClient(studentA.id);
    expect(await expectError(c, "select * from public.rate_limits")).toBe("42501");
    await c.end();
  });
});

describe("anonymous visitors (S13)", () => {
  it("cannot read any application table", async () => {
    const a = await anonClient();
    expect(await expectError(a, "select * from public.subjects")).toBe("42501");
    expect(await expectError(a, "select * from public.questions")).toBe("42501");
    expect(await expectError(a, "select * from public.profiles")).toBe("42501");
    await a.end();
  });
});

describe("storage policies (0003)", () => {
  it("lets a user upload only into their own folder", async () => {
    const c = await userClient(studentA.id);
    const ok = await c.query("insert into storage.objects (bucket_id, name, owner) values ('learning-documents', $1, $2)", [
      `${studentA.id}/notes.pdf`,
      studentA.id,
    ]);
    expect(ok.rowCount).toBe(1);
    expect(
      await expectError(c, "insert into storage.objects (bucket_id, name, owner) values ('learning-documents', $1, $2)", [
        `${studentB.id}/notes.pdf`,
        studentA.id,
      ]),
    ).toBe("42501");
    await c.end();
  });

  it("hides one user's uploads from another", async () => {
    const c = await userClient(studentB.id);
    const res = await c.query("select id from storage.objects where bucket_id = 'learning-documents'");
    expect(res.rows).toHaveLength(0);
    await c.end();
  });
});
