// Measures the signup -> dashboard flow in a real browser against the built app.
// Usage: node measure.mjs <label> <appUrl> <mockUrl>
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const label = process.argv[2] ?? "run";
const APP = process.argv[3] ?? "http://127.0.0.1:3100";
const MOCK = process.argv[4] ?? "http://127.0.0.1:54321";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stats() {
  const r = await fetch(`${MOCK}/__stats`);
  return r.json();
}
async function resetStats() {
  await fetch(`${MOCK}/__stats`, { method: "DELETE" });
}

const browser = await puppeteer.launch({
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function runOnce(run) {
  const email = `bench+${Date.now()}-${run}@example.com`;
  await resetStats();
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  const requests = [];
  page.on("request", (r) => {
    const u = r.url();
    if (u.startsWith(APP)) requests.push({ method: r.method(), url: u.replace(APP, ""), t: Date.now() });
  });

  const t0 = Date.now();
  await page.goto(`${APP}/signup`, { waitUntil: "networkidle0" });

  await page.type("#displayName", "Bench Learner");
  await page.type("#email", email);
  await page.type("#password", "bench-password-123");

  const tClick = Date.now();
  await page.click('button[type="submit"]');

  // Signup request completes (server action response).
  await page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().startsWith(APP) && r.status() < 400,
    { timeout: 30000 },
  );
  const tSignupDone = Date.now();

  // Authenticated: URL is /home.
  await page.waitForFunction(() => location.pathname === "/home", { timeout: 30000 });
  const tAtHome = Date.now();

  // First dashboard paint: the greeting heading with the learner's name.
  await page.waitForFunction(
    () => document.body.innerText.includes("Bench Learner") && document.body.innerText.includes("Home"),
    { timeout: 30000 },
  );
  const tFirstPaint = Date.now();

  // Fully loaded: the next-step card (server-loaded snapshot) is present.
  await page.waitForFunction(
    () => {
      const text = document.body.innerText;
      return text.includes("Nothing due right now") || text.includes("cards are ready") || text.includes("One card is ready");
    },
    { timeout: 30000 },
  );
  const tFull = Date.now();

  const s = await stats();
  const page1 = requests.filter((r) => r.url.startsWith("/home"));
  const homeRequests = page1.length;

  await page.close();
  await context.close();
  return {
    run,
    signupMs: tSignupDone - tClick,
    toSessionMs: tAtHome - tClick,
    toFirstPaintMs: tFirstPaint - tClick,
    toFullMs: tFull - tClick,
    homeDocumentRequests: homeRequests,
    supabaseCalls: s,
    totalSincePageLoad: tFull - t0,
  };
}

const runs = [];
for (let i = 0; i < 3; i += 1) {
  runs.push(await runOnce(i));
  await sleep(500);
}
await browser.close();

const med = (key) => {
  const v = runs.map((r) => r[key]).sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
};
const last = runs[runs.length - 1];
const summary = {
  label,
  median: {
    signupMs: med("signupMs"),
    toSessionMs: med("toSessionMs"),
    toFirstPaintMs: med("toFirstPaintMs"),
    toFullMs: med("toFullMs"),
  },
  runs,
  supabaseCallsLastRun: last.supabaseCalls,
};
fs.writeFileSync(`${process.env.PERF_OUT ?? "."}/result-${label}.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
