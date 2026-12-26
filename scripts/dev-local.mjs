// Starts the local demo: an in-memory Supabase stand-in and the Next.js dev
// server on http://localhost:3000. Values here override .env.local, so no real
// keys are needed and no real data is touched.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

const mock = spawn(process.execPath, ["scripts/perf/mock-supabase.mjs"], {
  cwd: root,
  stdio: "inherit",
});

const next = spawn(process.execPath, [nextBin, "dev", "-p", "3000"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-placeholder",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    // No AI key in demo mode, so no credits can be spent by accident.
    SARVAM_API_KEY: "",
  },
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of [next, mock]) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
next.on("exit", (code) => stop(code ?? 0));
mock.on("exit", (code) => stop(code ?? 0));
