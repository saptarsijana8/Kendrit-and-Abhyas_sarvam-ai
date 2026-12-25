import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { bootstrapTestDatabase, TEST_DB_NAME, withDatabase } from "./bootstrap";

const URI_FILE = path.resolve(__dirname, "../../.pg-test-uri");

function startEmbeddedPostgres(dataDir: string): Promise<{ child: ChildProcess; uri: string }> {
  return new Promise((resolve, reject) => {
    const python = process.env.PYTHON || "python3";
    const child = spawn(python, [path.resolve(__dirname, "embedded-postgres.py"), dataDir], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buffer = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("embedded postgres did not start within 120s"));
    }, 120_000);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const match = buffer.match(/^URI=(.+)$/m);
      if (match?.[1]) {
        clearTimeout(timer);
        resolve({ child, uri: match[1].trim() });
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      process.stderr.write(chunk);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`embedded postgres exited early with code ${code}`));
    });
  });
}

export default async function setup(): Promise<() => Promise<void>> {
  let child: ChildProcess | undefined;
  let dataDir: string | undefined;
  let baseUri = process.env.DATABASE_URL;

  if (!baseUri) {
    dataDir = mkdtempSync(path.join(tmpdir(), "kendrit-pg-"));
    const started = await startEmbeddedPostgres(dataDir);
    child = started.child;
    baseUri = started.uri;
  }

  const testUri = await bootstrapTestDatabase(baseUri);
  writeFileSync(URI_FILE, testUri, "utf8");
  process.env.DATABASE_URL = testUri;

  return async () => {
    rmSync(URI_FILE, { force: true });
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) => {
          if (code === 0) resolve();
          else reject(new Error(`embedded postgres exited during shutdown with code ${code}`));
        });
        child.stdin?.end();
      });
    }
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  };
}

export { TEST_DB_NAME, withDatabase };
