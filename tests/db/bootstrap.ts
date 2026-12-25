import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

export const TEST_DB_NAME = "kendrit_test";

function repoRoot(): string {
  return path.resolve(__dirname, "../..");
}

/** Replace the database name in a connection string (handles socket URIs). */
export function withDatabase(uri: string, dbName: string): string {
  const queryIndex = uri.indexOf("?");
  const base = queryIndex === -1 ? uri : uri.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : uri.slice(queryIndex);
  const lastSlash = base.lastIndexOf("/");
  return base.slice(0, lastSlash + 1) + dbName + query;
}

async function runFile(client: Client, file: string): Promise<void> {
  let sql = readFileSync(file, "utf8");
  // The embedded PostgreSQL build does not ship the pgcrypto extension.
  // gen_random_uuid() is built into PostgreSQL 13+, so 0001 still works.
  // A real Supabase project has pgcrypto and needs no rewrite.
  sql = sql.replace(
    /create extension if not exists pgcrypto;/i,
    "-- pgcrypto skipped in the test harness (gen_random_uuid is built in since PG 13)",
  );
  await client.query(sql);
}

/** Create a fresh test database, apply stubs, migrations and the demo seed. */
export async function bootstrapTestDatabase(baseUri: string): Promise<string> {
  const root = repoRoot();
  const admin = new Client({ connectionString: baseUri });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${TEST_DB_NAME} with (force)`);
    await admin.query(`create database ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  const uri = withDatabase(baseUri, TEST_DB_NAME);
  const client = new Client({ connectionString: uri });
  await client.connect();
  try {
    await runFile(client, path.join(root, "tests/db/supabase-stubs.sql"));

    const migrationsDir = path.join(root, "supabase/migrations");
    const migrations = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of migrations) {
      await runFile(client, path.join(migrationsDir, file));
    }

    await runFile(client, path.join(root, "supabase/seed.sql"));
  } finally {
    await client.end();
  }

  return uri;
}
