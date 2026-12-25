import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const URI_FILE = path.resolve(__dirname, "../../.pg-test-uri");

export function getTestDatabaseUri(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (existsSync(URI_FILE)) return readFileSync(URI_FILE, "utf8").trim();
  throw new Error(
    "No test database URI. Run through vitest (global setup starts an embedded PostgreSQL) or set DATABASE_URL.",
  );
}

/** Superuser / service connection. */
export async function adminClient(): Promise<Client> {
  const client = new Client({ connectionString: getTestDatabaseUri() });
  await client.connect();
  return client;
}

/** Service-role connection: bypasses RLS, like the server's service client. */
export async function serviceClient(): Promise<Client> {
  const client = await adminClient();
  await client.query("set role service_role");
  return client;
}

/**
 * A connection acting as a signed-in user: role `authenticated` plus the
 * Supabase JWT claims that auth.uid() reads.
 */
export async function userClient(userId: string): Promise<Client> {
  const client = await adminClient();
  await client.query("set role authenticated");
  await client.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  return client;
}

/** Anonymous visitor: role `anon`, no claims. */
export async function anonClient(): Promise<Client> {
  const client = await adminClient();
  await client.query("set role anon");
  await client.query("select set_config('request.jwt.claims', '', false)");
  return client;
}

export interface TestUser {
  id: string;
  email: string;
  displayName: string;
}

let counter = 0;

/** Create an auth user (fires the profile trigger) and return its ids. */
export async function createUser(admin: Client, opts: { role?: "student" | "teacher" | "admin"; displayName?: string } = {}): Promise<TestUser> {
  counter += 1;
  const email = `user-${Date.now()}-${counter}@test.local`;
  const displayName = opts.displayName ?? `Test ${counter}`;
  const res = await admin.query<{ id: string }>(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, JSON.stringify({ display_name: displayName })],
  );
  const id = res.rows[0]!.id;
  if (opts.role && opts.role !== "student") {
    await admin.query("update public.profiles set role = $1 where id = $2", [opts.role, id]);
  }
  return { id, email, displayName };
}

/** Run a query expecting it to fail; returns the SQLSTATE code. */
export async function expectError(client: Client, sql: string, params: unknown[] = []): Promise<string> {
  try {
    await client.query(sql, params);
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
  throw new Error(`Expected query to fail but it succeeded: ${sql}`);
}
