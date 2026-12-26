// Records when the dashboard shell appears vs when its data-driven cards appear.
// Usage: node timeline.mjs <label>
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const label = process.argv[2] ?? "run";
const APP = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function run(i) {
  await fetch(`${MOCK}/__stats`, { method: "DELETE" });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(`${APP}/signup`, { waitUntil: "networkidle0" });
  await page.type("#displayName", "Timeline Learner");
  await page.type("#email", `tl+${Date.now()}-${i}@example.com`);
  await page.type("#password", "bench-password-123");

  await page.evaluate(() => {
    window.__marks = {};
    const t0 = performance.now();
    window.__t0 = t0;
    const check = () => {
      const text = document.body ? document.body.innerText : "";
      const h1 = document.querySelector("main h1");
      if (!window.__marks.shell && h1 && h1.innerText.includes("Timeline Learner")) window.__marks.shell = Math.round(performance.now() - t0);
      if (!window.__marks.cards && (text.includes("Nothing due right now") || text.includes("cards are ready")))
        window.__marks.cards = Math.round(performance.now() - t0);
      if (!window.__marks.skeletonSeen && document.querySelector('[aria-busy="true"]')) window.__marks.skeletonSeen = true;
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });

  await page.click('button[type="submit"]');
  await page.waitForFunction(() => location.pathname === "/home", { timeout: 30000 });
  await page.waitForFunction(
    () => {
      const t = document.body.innerText;
      return t.includes("Nothing due right now") || t.includes("cards are ready");
    },
    { timeout: 30000, polling: 20 },
  );
  await sleep(300);
  const marks = await page.evaluate(() => ({ ...window.__marks, t0: window.__t0 }));
  const stats = await (await fetch(`${MOCK}/__stats`)).json();
  delete stats["GET /__stats"];
  await ctx.close();
  return { run: i, shellMs: marks.shell, cardsMs: marks.cards, skeletonSeen: !!marks.skeletonSeen, supabaseCalls: stats };
}

const runs = [];
for (let i = 0; i < 3; i += 1) runs.push(await run(i));
await browser.close();
const median = (k) => {
  const v = runs.map((r) => r[k]).filter((x) => typeof x === "number").sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
};
const summary = { label, median: { shellMs: median("shellMs"), cardsMs: median("cardsMs") }, runs };
fs.writeFileSync(`${process.env.PERF_OUT ?? "."}/timeline-${label}.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
