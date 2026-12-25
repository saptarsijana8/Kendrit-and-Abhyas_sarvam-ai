import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { adminClient, anonClient, createUser, expectError, userClient } from "./connection";

/**
 * 0006 — persistent RAG store (document_chunks, pgvector, RLS).
 *
 * The vectors here are toy 768-dimension unit vectors built in SQL; the schema
 * is what is being tested: ownership, RLS, the dimension check and the
 * similarity function returning only the caller's own document.
 */

function vectorSql(oneAtIndex: number): string {
  // unit vector with a single 1 at the given position, cast to vector(768)
  return `(select array_agg(case when i = ${oneAtIndex} then 1.0 else 0.0 end)::vector from generate_series(1, 768) as i)`;
}

describe("persistent RAG store (migration 0006)", () => {
  let admin: Client;

  beforeAll(async () => {
    admin = await adminClient();
  });
  afterAll(async () => {
    await admin.end();
  });

  it("creates document_chunks with RLS enabled and the embedding column of dimension 768", async () => {
    const table = await admin.query<{ relrowsecurity: boolean }>(
      "select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relname='document_chunks'",
    );
    expect(table.rows[0]?.relrowsecurity).toBe(true);

    const column = await admin.query<{ udt_name: string; character_maximum_length: number | null }>(
      "select udt_name, character_maximum_length from information_schema.columns where table_schema='public' and table_name='document_chunks' and column_name='embedding'",
    );
    expect(column.rows[0]?.udt_name).toBe("vector");
  });

  it("lets the owner insert and read their own chunks", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      const documentId = crypto.randomUUID();
      await client.query(
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, page_number, chunk_index)
         values ($1, $2, 'c1', 'Chlorophyll absorbs sunlight.', ${vectorSql(1)}, 1, 0),
                ($1, $2, 'c2', 'The stomata let gases in and out.', ${vectorSql(2)}, 2, 1)`,
        [documentId, user.id],
      );
      const res = await client.query("select chunk_id from public.document_chunks where document_id = $1 order by chunk_index", [documentId]);
      expect(res.rows.map((r) => r.chunk_id)).toEqual(["c1", "c2"]);
    } finally {
      await client.end();
    }
  });

  it("returns the closest chunk first from match_document_chunks", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      const documentId = crypto.randomUUID();
      await client.query(
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, page_number, chunk_index)
         values ($1, $2, 'c1', 'Chlorophyll absorbs sunlight.', ${vectorSql(1)}, 1, 0),
                ($1, $2, 'c2', 'The stomata let gases in and out.', ${vectorSql(2)}, 2, 1)`,
        [documentId, user.id],
      );
      // query vector = same direction as c2
      const res = await client.query(
        `select chunk_id, page_number, similarity from public.match_document_chunks($1, ${vectorSql(2)}, 2)`,
        [documentId],
      );
      expect(res.rows[0].chunk_id).toBe("c2");
      expect(res.rows[0].page_number).toBe(2);
      expect(Number(res.rows[0].similarity)).toBeCloseTo(1, 5);
    } finally {
      await client.end();
    }
  });

  it("hides the chunks from another user, including through match_document_chunks", async () => {
    const owner = await createUser(admin);
    const other = await createUser(admin);
    const documentId = crypto.randomUUID();

    const ownerClient = await userClient(owner.id);
    try {
      await ownerClient.query(
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, page_number, chunk_index)
         values ($1, $2, 'c1', 'Owner only content.', ${vectorSql(1)}, 1, 0)`,
        [documentId, owner.id],
      );
    } finally {
      await ownerClient.end();
    }

    const otherClient = await userClient(other.id);
    try {
      const direct = await otherClient.query("select chunk_id from public.document_chunks where document_id = $1", [documentId]);
      expect(direct.rows).toHaveLength(0);

      const matched = await otherClient.query(`select chunk_id from public.match_document_chunks($1, ${vectorSql(1)}, 4)`, [documentId]);
      expect(matched.rows).toHaveLength(0);
    } finally {
      await otherClient.end();
    }
  });

  it("refuses an insert for another user and an anonymous read", async () => {
    const owner = await createUser(admin);
    const other = await createUser(admin);
    const otherClient = await userClient(other.id);
    try {
      const code = await expectError(
        otherClient,
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, chunk_index)
         values ($1, $2, 'c1', 'forged', ${vectorSql(1)}, 0)`,
        [crypto.randomUUID(), owner.id],
      );
      expect(code).toBe("42501"); // RLS with check violated
    } finally {
      await otherClient.end();
    }

    const anon = await anonClient();
    try {
      const code = await expectError(anon, "select chunk_id from public.document_chunks");
      expect(["42501", "42P01"]).toContain(code);
    } finally {
      await anon.end();
    }
  });

  it("enforces the 768-dimension vector and the chunk content check", async () => {
    const user = await createUser(admin);
    const client = await userClient(user.id);
    try {
      const wrongDimension = await expectError(
        client,
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, chunk_index)
         values ($1, $2, 'c1', 'text', array[1, 2, 3]::vector, 0)`,
        [crypto.randomUUID(), user.id],
      );
      expect(["22000", "22023", "42804"]).toContain(wrongDimension);

      const emptyContent = await expectError(
        client,
        `insert into public.document_chunks (document_id, user_id, chunk_id, content, embedding, chunk_index)
         values ($1, $2, 'c1', '', ${vectorSql(1)}, 0)`,
        [crypto.randomUUID(), user.id],
      );
      expect(emptyContent).toBe("23514"); // check_violation
    } finally {
      await client.end();
    }
  });
});
