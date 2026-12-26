// Measures the server render path of /home for a freshly signed-up user:
// TTFB (shell streamed) and total time, plus Supabase calls made for that request.
import puppeteer from "puppeteer-core";
const APP="http://127.0.0.1:3100", MOCK="http://127.0.0.1:54321";
const label = process.argv[2] ?? "run";
const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const ctx=await b.createBrowserContext(); const p=await ctx.newPage();
await p.goto(`${APP}/signup`,{waitUntil:"networkidle0"});
await p.type("#displayName","SSR Learner"); await p.type("#email",`ssr+${Date.now()}@example.com`); await p.type("#password","bench-password-123");
await p.click('button[type="submit"]');
await p.waitForFunction(()=>location.pathname==="/home",{timeout:30000});
await p.waitForFunction(()=>document.body.innerText.includes("Nothing due right now"),{timeout:30000});
const cookies = await p.cookies();
const cookieHeader = cookies.map(c=>`${c.name}=${c.value}`).join("; ");
await b.close();

async function stats(){ return (await fetch(`${MOCK}/__stats`)).json(); }
async function one(tag){
  await fetch(`${MOCK}/__stats`,{method:"DELETE"});
  const t0=Date.now();
  const res = await fetch(`${APP}/home`, { headers: { cookie: cookieHeader, accept: "text/html" } });
  const ttfb = Date.now()-t0;
  const reader = res.body.getReader(); let bytes=0;
  while(true){ const {done,value}=await reader.read(); if(done) break; bytes+=value.length; }
  const total = Date.now()-t0;
  const s = await stats();
  const calls = Object.fromEntries(Object.entries(s).filter(([k])=>k!=="GET /__stats"));
  return { tag, status: res.status, ttfbMs: ttfb, totalMs: total, bytes, supabaseCalls: calls };
}
const out=[];
for (let i=0;i<3;i++) out.push(await one(`home-${i}`));
const med = (k)=> out.map(r=>r[k]).sort((a,b)=>a-b)[1];
console.log(JSON.stringify({label, median:{ttfbMs:med("ttfbMs"), totalMs:med("totalMs")}, runs: out}, null, 2));
