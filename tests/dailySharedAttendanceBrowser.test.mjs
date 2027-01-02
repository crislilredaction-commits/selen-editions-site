import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

function browserPath() {
  for (const candidate of [process.env.SELEN_TEST_CHROME, "google-chrome", "chromium"]) {
    if (candidate && spawnSync(candidate,["--version"],{timeout:5000}).status === 0) return candidate;
  }
}
async function waitFor(fn, description, ms = 15000) {
  const end = Date.now()+ms; let last;
  while (Date.now()<end) {
    try {const value=await fn();if(value)return value;} catch (err) {last=err;}
    await sleep(120);
  }
  throw Error("Recette : " + description,{cause:last});
}
async function freePort() {
  const server=createServer().listen(0,"127.0.0.1");
  await once(server,"listening");
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

const chrome=browserPath();
test("Chrome mobile : deux signatures au doigt, tracé et liste masqués entre apprenants",{
  timeout: 125000, skip: !chrome && process.env.GITHUB_ACTIONS!=="true" ? "Chromium non installé hors CI" : false,
},async()=>{
  assert.ok(chrome,"Le runner doit fournir Chrome pour la recette tactile");
  const root=await mkdtemp(join(tmpdir(),"selen-touch-test-"));
  const app=join(root,"app"),profile=join(root,"chrome");
  const netRoute=join(app,"api/client/daily/trainer-shared-attendance");
  const cleanup=[];
  try {
    await Promise.all([mkdir(netRoute,{recursive:true}),mkdir(join(root,"components/daily"),{recursive:true}),
      mkdir(profile),symlink(resolve("node_modules"),join(root,"node_modules"))]);
    const file=(path,content)=>writeFile(join(root,path),content);
    await Promise.all([
      cp("components/daily/DailyTrainerSharedAttendance.tsx",join(root,"components/daily/DailyTrainerSharedAttendance.tsx")),
      cp("components/daily/ApplicationSignature.tsx",join(root,"components/daily/ApplicationSignature.tsx")),
      file("components/AgentAssistanceBanner.tsx","export function getStoredAssistanceToken(){return null}"),
      file("package.json",'{"name":"selen-touch-recipe","private":true}'),
      file("tsconfig.json",'{"compilerOptions":{"baseUrl":".","paths":{"@/*":["./*"]},"jsx":"react-jsx"}}'),
      file("app/layout.tsx","import type {ReactNode} from 'react'; export default function Layout({children}:{children:ReactNode}){return <html lang='fr'><body>{children}</body></html>}"),
      file("app/page.tsx",`"use client"; import DailyTrainerSharedAttendance from "@/components/daily/DailyTrainerSharedAttendance";
        export default function Page(){return <DailyTrainerSharedAttendance sessionId="session-fixture" onSaved={()=>{}}/>}`),
      file("app/api/client/daily/trainer-shared-attendance/route.ts",`
        export const dynamic = "force-dynamic";
        const people = [{id:"p1",name:"Ari Recette",eligible:true,signed:false},{id:"p2",name:"Lou Recette",eligible:true,signed:false}];
        export function GET(req:Request){return Response.json(new URL(req.url).searchParams.has("slot_id")?{participants:people,consentText:"Je trace ma signature."}:{slots:[{id:"s1",slot_date:"2026-12-17",starts_at:"09:00",ends_at:"12:30"}]})}
        export async function POST(req:Request){const b=await req.json();const p=people.find(p=>p.id===b.enrolmentId);
          if(!p?.eligible||b.slotId!=="s1"||!b.trainerConfirmed||!b.consent||!b.signature.startsWith("data:image/png;base64,"))
            return Response.json({error:"Refus de recette."},{status:409});
          p.eligible=false;p.signed=true;return Response.json({ok:true});
        }`),
    ]);
    const port=await freePort(), origin="http://127.0.0.1:"+port;
    const next=spawn(process.execPath,[resolve("node_modules/next/dist/bin/next"),"dev","--webpack","-p",String(port),"-H","127.0.0.1"],
      {cwd:root,env:{PATH:process.env.PATH,HOME:root,NEXT_TELEMETRY_DISABLED:"1"},stdio:"ignore"});
    cleanup.push(()=>next.kill());
    await waitFor(async()=>{const r=await fetch(origin,{signal:AbortSignal.timeout(2000)});return r.ok;},"démarrage de la page fictive",45000);
    let chromeLogs="";
    const child=spawn(chrome,["--headless","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking",
      "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:["ignore","ignore","pipe"]});
    child.stderr.on("data", chunk=>{chromeLogs=(chromeLogs+chunk).slice(-1800);});
    child.on("error", err=>{chromeLogs=`${err.message}\n${chromeLogs}`;});
    cleanup.push(()=>child.kill());
    const cdpPort=await waitFor(async()=>{
      if(child.exitCode!==null) throw Error(`Chrome a quitté (${child.exitCode})`);
      return (await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0];
    },"démarrage du navigateur",30000).catch(err=>{
      throw Error(`${err.message}; sortie ${child.exitCode ?? "en cours"}\n${chromeLogs}`,{cause:err});
    });
    const tabs=await (await fetch("http://127.0.0.1:"+cdpPort+"/json/list")).json();
    const ws=new WebSocket(tabs.find(t=>t.type==="page").webSocketDebuggerUrl);
    cleanup.push(()=>ws.close());
    await new Promise((ok,fail)=>{ws.addEventListener("open",ok,{once:true});ws.addEventListener("error",fail,{once:true});});
    const pending=new Map();let seq=0;
    ws.addEventListener("message",e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m);}});
    const call=(method,params={})=>new Promise((yes,no)=>{const id=++seq;const timeout=setTimeout(()=>{pending.delete(id);no(Error("CDP "+method));},4000);
      pending.set(id,m=>{clearTimeout(timeout);m.error?no(Error(m.error.message)):yes(m.result);});
      ws.send(JSON.stringify({id,method,params}));});
    const get=async expression=>{const r=await call("Runtime.evaluate",{expression,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
    const click=label=>waitFor(()=>get(`(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.getAttribute("aria-label")||x.textContent.trim())===${JSON.stringify(label)}&&!x.disabled);if(!b)return false;b.click();return true})()`),label);
    await call("Emulation.setDeviceMetricsOverride",{width:390,height:790,deviceScaleFactor:1,mobile:true});
    await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
    await call("Page.navigate",{url:origin});
    await click("Ouvrir la feuille partagée");
    for (const name of ["Ari Recette","Lou Recette"]) {
      await click("Identité vérifiée : faire signer "+name);
      await waitFor(()=>get(`document.querySelector("dialog[open] h3")?.textContent.includes(${JSON.stringify(name)})`),"dialogue avec le bon nom");
      assert.equal(await get("document.querySelectorAll('li').length"),0);
      assert.equal(await get("[...document.querySelectorAll('dialog button')].find(x=>x.textContent==='Enregistrer ma signature').disabled"),true);
      await get("document.querySelector('dialog input[type=checkbox]').click()");
      const [x,y]=await get("(()=>{const c=document.querySelector('dialog canvas');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return [Math.floor(r.x)+20,Math.floor(r.y)+26]})()");
      for (const [type,touchPoints] of [["touchStart",[{x,y}]],["touchMove",[{x:x+65,y:y+30}]],["touchEnd",[]]])
        await call("Input.dispatchTouchEvent",{type,touchPoints});
      await click("Enregistrer ma signature");
      await waitFor(()=>get("!document.querySelector('dialog')&&document.body.textContent.includes('Signature enregistrée.')"),"signature enregistrée et tracé retiré");
      assert.equal(await get("document.querySelectorAll('canvas,li').length"),0);
      await click("Reprendre la feuille (formateur)");
      await waitFor(()=>get(`[...document.querySelectorAll('li')].some(l=>l.textContent.includes(${JSON.stringify(name+" · Signé")}))`),"état signé dans la feuille");
    }
  } finally {for(const stop of cleanup.reverse())try{stop();}catch{};await rm(root,{force:true,recursive:true,maxRetries:3,retryDelay:100});}
});
