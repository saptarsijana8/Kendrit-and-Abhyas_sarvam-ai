// Minimal Supabase (GoTrue + PostgREST) stand-in for latency measurement.
// Not production code: it exists so the Next.js app can run a real
// signup -> /home flow with a fixed, known per-request latency.
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 54321);
const AUTH_LATENCY_MS = Number(process.env.MOCK_AUTH_LATENCY_MS ?? 120);
const DB_LATENCY_MS = Number(process.env.MOCK_DB_LATENCY_MS ?? 60);
const FAIL_TABLES = (process.env.MOCK_FAIL_TABLES ?? "").split(",").filter(Boolean);
const AUTH_HANG_MS = Number(process.env.MOCK_AUTH_HANG_MS ?? 0);

const users = new Map(); // email -> user
const usersById = new Map();
const profiles = new Map(); // id -> profile row
const tables = new Map(); // table name -> rows (for every non-profile table)
const counts = new Map();

function tableRows(name) {
  if (!tables.has(name)) tables.set(name, []);
  return tables.get(name);
}

tableRows("topics").push(
  { id: "11111111-1111-4111-8111-111111111111", name: "Fractions", description: "Parts of a whole" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Photosynthesis", description: "How plants make food" },
);

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}
function makeJwt(user) {
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const payload = b64url({
    sub: user.id,
    email: user.email,
    aud: "authenticated",
    role: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
    iat: Math.floor(Date.now() / 1000),
  });
  return `${header}.${payload}.mock-signature`;
}
function sessionFor(user) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: makeJwt(user),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: `refresh-${user.id}`,
    user,
  };
}
function newUser(email, password, metadata) {
  const id = crypto.randomUUID();
  const user = {
    id,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: new Date().toISOString(),
    phone: "",
    confirmed_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: metadata ?? {},
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  };
  users.set(email, { user, password });
  usersById.set(id, user);
  // Mirrors the on_auth_user_created trigger.
  profiles.set(id, {
    id,
    display_name: String(metadata?.display_name ?? "Learner").slice(0, 80) || "Learner",
    role: "student",
    preferred_language: "en",
    daily_intention: null,
    onboarding_completed_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  return user;
}
function userFromRequest(req) {
  const auth = req.headers.authorization ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token === "anon-key-placeholder" || token === "service-role-placeholder") return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return usersById.get(payload.sub) ?? null;
  } catch {
    return null;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  const key = `${req.method} ${path}`;
  counts.set(key, (counts.get(key) ?? 0) + 1);

  const json = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", connection: "keep-alive" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };

  if (path === "/__drop-profiles" && req.method === "POST") {
    profiles.clear();
    return json(200, { dropped: true });
  }

  if (path === "/__stats") {
    if (req.method === "DELETE") {
      counts.clear();
      return json(200, { cleared: true });
    }
    return json(200, Object.fromEntries(counts));
  }

  const isAuth = path.startsWith("/auth/v1");
  if (isAuth && AUTH_HANG_MS > 0 && path === "/auth/v1/user") {
    await sleep(AUTH_HANG_MS);
  } else {
    await sleep(isAuth ? AUTH_LATENCY_MS : DB_LATENCY_MS);
  }

  // ---------------- GoTrue ----------------
  if (path === "/auth/v1/signup" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)) || "{}");
    if (users.has(body.email)) return json(422, { code: 422, msg: "User already registered" });
    const user = newUser(body.email, body.password, body.data);
    return json(200, sessionFor(user));
  }

  if (path === "/auth/v1/token" && req.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const entry = users.get(body.email);
      if (!entry || entry.password !== body.password) {
        return json(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      }
      return json(200, sessionFor(entry.user));
    }
    if (grant === "refresh_token") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const id = String(body.refresh_token ?? "").replace("refresh-", "");
      const user = usersById.get(id);
      if (!user) return json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      return json(200, sessionFor(user));
    }
    return json(400, { msg: "unsupported grant" });
  }

  if (path === "/auth/v1/user" && req.method === "GET") {
    const user = userFromRequest(req);
    if (!user) return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return json(200, user);
  }

  if (path === "/auth/v1/logout" && req.method === "POST") return json(204);

  // ---------------- PostgREST ----------------
  if (path.startsWith("/rest/v1/rpc/")) {
    const fn = path.slice("/rest/v1/rpc/".length);
    await readBody(req);
    if (fn === "consume_rate_limit") return json(200, true);
    if (fn === "record_card_review") return json(200, { status: "ok" });
    return json(200, null);
  }
  if (path.startsWith("/rest/v1/")) {
    const table = path.slice("/rest/v1/".length);
    const accept = String(req.headers.accept ?? "");
    const wantObject = accept.includes("pgrst.object+json");
    const respondRows = (rows) => {
      if (wantObject) {
        if (rows.length === 1) return json(200, rows[0]);
        return json(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: null, hint: null });
      }
      return json(200, rows);
    };

    const matchesFilters = (row) => {
      for (const [key, value] of url.searchParams) {
        if (["select", "order", "limit", "offset", "columns", "or", "on_conflict"].includes(key)) continue;
        if (value.startsWith("eq.") && String(row[key] ?? "") !== value.slice(3)) return false;
        if (value.startsWith("neq.") && String(row[key] ?? "") === value.slice(4)) return false;
        if (value.startsWith("gte.") && String(row[key] ?? "") < value.slice(4)) return false;
        if (value.startsWith("lte.") && String(row[key] ?? "") > value.slice(4)) return false;
        if (value.startsWith("in.(")) {
          const list = value.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, ""));
          if (!list.includes(String(row[key] ?? ""))) return false;
        }
      }
      return true;
    };

    const selectRows = (name) => {
      if (name === "profiles") {
        const idFilter = url.searchParams.get("id") ?? "";
        const id = idFilter.startsWith("eq.") ? idFilter.slice(3) : null;
        const row = id ? profiles.get(id) : null;
        return row ? [row] : [];
      }
      let rows = tableRows(name).filter(matchesFilters);
      const order = url.searchParams.get("order");
      if (order) {
        const [col, dir] = order.split(".");
        rows = rows.slice().sort((a, b) => String(a[col] ?? "").localeCompare(String(b[col] ?? "")));
        if (dir === "desc") rows.reverse();
      }
      const limit = Number(url.searchParams.get("limit") ?? 0);
      if (limit > 0) rows = rows.slice(0, limit);
      return rows;
    };

    if (req.method === "GET") {
      if (FAIL_TABLES.includes(table)) {
        return json(500, { code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null });
      }
      return respondRows(selectRows(table));
    }

    if (req.method === "POST") {
      const raw = await readBody(req);
      const rows = raw ? JSON.parse(raw) : null;
      if (table === "profiles" && rows) {
        const list = Array.isArray(rows) ? rows : [rows];
        for (const row of list) {
          if (row?.id && !profiles.has(row.id)) {
            profiles.set(row.id, {
              daily_intention: null,
              onboarding_completed_at: null,
              preferred_language: "en",
              role: "student",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...row,
            });
          }
        }
        return json(201, null);
      }
      const list = rows == null ? [] : Array.isArray(rows) ? rows : [rows];
      const now = new Date().toISOString();
      const inserted = list.map((row) => {
        const next = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...row };
        if (!next.created_at) next.created_at = now;
        if (!next.updated_at) next.updated_at = now;
        tableRows(table).push(next);
        return next;
      });
      if (wantObject) return respondRows(inserted.slice(0, 1));
      return json(201, inserted);
    }
    if (req.method === "PATCH") {
      const raw = await readBody(req);
      const patch = raw ? JSON.parse(raw) : {};
      const idFilter = url.searchParams.get("id") ?? "";
      const id = idFilter.startsWith("eq.") ? idFilter.slice(3) : null;
      if (table === "profiles") {
        if (id && profiles.has(id)) profiles.set(id, { ...profiles.get(id), ...patch, updated_at: new Date().toISOString() });
        return json(204);
      }
      const updated = [];
      for (const row of selectRows(table)) {
        Object.assign(row, patch, { updated_at: new Date().toISOString() });
        updated.push(row);
      }
      if (wantObject) return respondRows(updated.slice(0, 1));
      return json(204);
    }
    if (req.method === "DELETE") {
      if (table !== "profiles") {
        const keep = tableRows(table).filter((row) => !matchesFilters(row));
        tables.set(table, keep);
      }
      return json(204);
    }
  }

  return json(404, { msg: `mock: no route for ${key}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock supabase on http://127.0.0.1:${PORT} (auth ${AUTH_LATENCY_MS}ms, db ${DB_LATENCY_MS}ms)`);
});
