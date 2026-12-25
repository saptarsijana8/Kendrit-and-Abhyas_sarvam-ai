import { describe, expect, it, beforeAll, afterAll } from "vitest";
import type { Client } from "pg";
import { adminClient, createUser, userClient } from "./connection";

describe("migration bootstrap (smoke)", () => {
  let admin: Client;
  beforeAll(async () => {
    admin = await adminClient();
  });
  afterAll(async () => {
    await admin.end();
  });

  it("applies 0001–0003 and the seed without error", async () => {
    const tables = await admin.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1",
    );
    const names = tables.rows.map((r) => r.table_name);
    expect(names).toContain("profiles");
    expect(names).toContain("ai_reports");
    expect(names).toContain("rate_limits");
    expect(names).toContain("question_answer_keys");

    const rls = await admin.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'",
    );
    for (const row of rls.rows) {
      if (row.relname === "rate_limits" || row.relname === "ai_reports") {
        expect(row.relrowsecurity).toBe(true);
      }
    }
  });

  it("creates a student profile on auth signup", async () => {
    const user = await createUser(admin, { displayName: "Asha" });
    const res = await admin.query("select display_name, role, preferred_language from public.profiles where id=$1", [user.id]);
    expect(res.rows[0]).toEqual({ display_name: "Asha", role: "student", preferred_language: "en" });
  });

  it("lets a signed-in user read only their own profile", async () => {
    const a = await createUser(admin);
    const b = await createUser(admin);
    const c = await userClient(a.id);
    const res = await c.query("select id from public.profiles");
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].id).toBe(a.id);
    await c.end();
    expect(b.id).toBeTruthy();
  });
});
