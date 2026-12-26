// With Supabase Auth hanging (9s), the page must show a retry state, not spin forever.
import puppeteer from "puppeteer-core";
const APP="http://127.0.0.1:3100";
const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
await p.goto(`${APP}/signup`,{waitUntil:"networkidle0"});
await p.type("#displayName","Hang Learner"); await p.type("#email",`hang+${Date.now()}@example.com`); await p.type("#password","bench-password-123");
const t0=Date.now();
await p.click('button[type="submit"]');
await p.waitForFunction(()=>location.pathname==="/home",{timeout:30000});
console.log("at /home after", Date.now()-t0, "ms");
await p.waitForFunction(()=>document.body.innerText.includes("This page could not be loaded"),{timeout:30000, polling:100});
console.log("error boundary visible after", Date.now()-t0, "ms");
const text = await p.evaluate(()=>document.body.innerText);
console.log("HAS_TRY_AGAIN:", text.includes("Try again"));
console.log("STUCK_ON_LOGIN:", p.url().includes("/login"));
await b.close();
