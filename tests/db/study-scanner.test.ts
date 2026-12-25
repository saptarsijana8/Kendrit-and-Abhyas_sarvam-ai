import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { adminClient, createUser, expectError, userClient } from "./connection";

/**
 * 0007 — a Study Scanner card can be saved to RECALL.
 * The schema check now allows source_type = 'study_scanner'; everything else
 * about flashcards (ownership, RLS, FSRS columns) is unchanged.
 */
describe("study scanner flashcards (migration 0007)", () => {
  let admin: Client;

  beforeAll(async () => {
    admin = await adminClient();
  });
  afterAll(async () => {
    await admin.end();
  });

  it("accepts source_type = 'study_scanner' for the card's owner", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      const res = await client.query(
        // due_at is not in the column-level grant for authenticated users (0002); the app sets it server-side.
        "insert into public.flashcards (user_id, front, back, source_type) values ($1, $2, $3, 'study_scanner') returning id, source_type",
        [user.id, "What is photosynthesis?", "Plants make food from sunlight."],
      );
      expect(res.rows[0].source_type).toBe("study_scanner");
    } finally {
      await client.end();
    }
  });

  it("still rejects an unknown source_type", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      const code = await expectError(
        client,
        "insert into public.flashcards (user_id, front, back, source_type) values ($1, 'a', 'b', 'not_a_source')",
        [user.id],
      );
      expect(code).toBe("23514"); // check_violation
    } finally {
      await client.end();
    }
  });

  it("keeps the card private to its owner", async () => {
    const owner = await createUser(admin);
    const other = await createUser(admin);
    const ownerClient = await userClient(owner.id);
    try {
      await ownerClient.query(
        "insert into public.flashcards (user_id, front, back, source_type) values ($1, 'front', 'back', 'study_scanner')",
        [owner.id],
      );
    } finally {
      await ownerClient.end();
    }

    const otherClient = await userClient(other.id);
    try {
      const res = await otherClient.query("select id from public.flashcards where source_type = 'study_scanner'");
      expect(res.rows).toHaveLength(0);
    } finally {
      await otherClient.end();
    }
  });

  it("refuses to insert a card for another user (RLS insert check)", async () => {
    const owner = await createUser(admin);
    const other = await createUser(admin);
    const otherClient = await userClient(other.id);
    try {
      const code = await expectError(
        otherClient,
        "insert into public.flashcards (user_id, front, back, source_type) values ($1, 'a', 'b', 'study_scanner')",
        [owner.id],
      );
      expect(code).toBe("42501"); // insufficient_privilege (RLS policy)
    } finally {
      await otherClient.end();
    }
  });
});
