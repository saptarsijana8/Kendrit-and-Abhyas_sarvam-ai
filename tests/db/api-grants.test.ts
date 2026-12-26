import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { adminClient, createUser, expectError, serviceClient, userClient } from "./connection";

/**
 * 0009 — API role grants for projects created after Supabase stopped granting
 * privileges on new public tables automatically.
 *
 * The test removes every table privilege from anon / authenticated /
 * service_role (what such a project looks like), checks that reads fail with
 * 42501, then applies 0009 and checks that the app's access is restored —
 * including the narrowings (no client writes on learning evidence, nothing
 * for anon).
 */

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0009_api_role_grants.sql");

async function revokeEverything(admin: Client): Promise<void> {
  await admin.query("revoke all on all tables in schema public from anon, authenticated, service_role");
  await admin.query("revoke all on all sequences in schema public from anon, authenticated, service_role");
  await admin.query("revoke usage on schema public from anon, authenticated, service_role");
  await admin.query("grant usage on schema public to anon, authenticated, service_role");
}

describe("API role grants (migration 0009)", () => {
  let admin: Client;

  beforeAll(async () => {
    admin = await adminClient();
  });
  afterAll(async () => {
    await admin.end();
  });

  it("restores reads for the service role and the signed-in user, and keeps anon out", async () => {
    const user = await createUser(admin);

    // The state of a project created with Supabase's new defaults.
    await revokeEverything(admin);

    const service = await serviceClient();
    try {
      expect(await expectError(service, "select id from public.profiles limit 1")).toBe("42501");
    } finally {
      await service.end();
    }

    await admin.query(readFileSync(MIGRATION, "utf8"));

    const serviceAfter = await serviceClient();
    try {
      const res = await serviceAfter.query("select id from public.profiles where id = $1", [user.id]);
      expect(res.rowCount).toBe(1);
    } finally {
      await serviceAfter.end();
    }

    const client = await userClient(user.id);
    try {
      const res = await client.query("select id, role from public.profiles where id = $1", [user.id]);
      expect(res.rows[0]?.role).toBe("student");
    } finally {
      await client.end();
    }

    const anon = await adminClient();
    try {
      await anon.query("set role anon");
      expect(await expectError(anon, "select id from public.profiles limit 1")).toBe("42501");
    } finally {
      await anon.end();
    }
  });

  it("keeps the narrowings: a learner still cannot write learning evidence", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      expect(
        await expectError(
          client,
          "insert into public.learning_events (user_id, event_type) values ($1, 'tutor_question')",
          [user.id],
        ),
      ).toBe("42501");
    } finally {
      await client.end();
    }
  });
});
