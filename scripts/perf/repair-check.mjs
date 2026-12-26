// Deletes the profile row right after signup and reloads /home: the session
// layer must repair it server-side instead of bouncing /login <-> /home.
import puppeteer from "puppeteer-core";
const APP="http://127.0.0.1:3100", MOCK="http://127.0.0.1:54321";
const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
await p.goto(`${APP}/signup`,{waitUntil:"networkidle0"});
await p.type("#displayName","Repair Learner"); await p.type("#email",`rep+${Date.now()}@example.com`); await p.type("#password","bench-password-123");
await p.click('button[type="submit"]');
await p.waitForFunction(()=>location.pathname==="/home",{timeout:30000});
await p.waitForFunction(()=>document.body.innerText.includes("Nothing due right now"),{timeout:30000});

await fetch(`${MOCK}/__drop-profiles`,{method:"POST"});
await p.goto(`${APP}/home`,{waitUntil:"domcontentloaded"});
await new Promise(r=>setTimeout(r,2000));
console.log("URL after reload:", p.url().replace(APP,""));
console.log("DASHBOARD_RENDERED:", (await p.evaluate(()=>document.body.innerText)).includes("Nothing due right now"));
const profile = await (await fetch(`${MOCK}/__stats`)).json();
console.log("CALLS:", JSON.stringify(profile));
await b.close();
