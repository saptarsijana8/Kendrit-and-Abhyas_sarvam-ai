// Verifies the dashboard error + retry states with a failing database.
import puppeteer from "puppeteer-core";
const APP="http://127.0.0.1:3100";
const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
await p.setViewport({width:1280,height:900});
await p.goto(`${APP}/signup`,{waitUntil:"networkidle0"});
await p.type("#displayName","Fail Learner"); await p.type("#email",`fail+${Date.now()}@example.com`); await p.type("#password","bench-password-123");
await p.click('button[type="submit"]');
await p.waitForFunction(()=>location.pathname==="/home",{timeout:30000});
await new Promise(r=>setTimeout(r,2500));
const text = await p.evaluate(()=>document.body.innerText);
console.log("SHELL:", text.includes("Fail Learner"));
console.log("RETRY_CARD:", text.includes("This part of your dashboard did not load"));
console.log("TRY_AGAIN_BUTTON:", await p.evaluate(()=>[...document.querySelectorAll("button")].some(b=>b.innerText.includes("Try again"))));
console.log("SHELL_INTENTION_VISIBLE:", text.includes("A small goal for most days") || text.includes("A quiet block of time"));
console.log("FALSE_EMPTY_STATE:", text.includes("Nothing due right now"));
await p.screenshot({path:"failure-state.png"});
await b.close();
