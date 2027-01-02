import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const formation = "40000000-0000-4000-8000-000000000001";
const otherFormation = "40000000-0000-4000-8000-000000000002";
const org = "40000000-0000-4000-8000-000000000003";
const otherOrg = "40000000-0000-4000-8000-000000000004";
const base = "https://selen.test";
const fixturePdf = "%PDF-1.7\nRéférence de recette\n%%EOF";
const migrations = "supabase/migrations/20261216123000_daily_private_formation_corrections.sql";

function fixture(options = {}) {
  const calls = [];
  const stored = new Map();
  const route = loadTypeScript("app/api/client/daily/formations/corriges/route.ts", {
    "next/server": { NextResponse: { json: (payload, response) => Response.json(payload, response) } },
    "@/lib/server/agentAssistance": { getAssistanceTokenFromRequest: (req) => req.headers.get("x-selen-agent-assistance") || new URL(req.url).searchParams.get("assistanceToken") },
    "@/lib/server/dailyOrganisationContext": {
      getDailyOrganisationContext: async (_req, capability) => {
        assert.equal(capability, "trainings");
        calls.push(["auth"]);
        if (options.denied) return { ok:false, status:options.denied, error:"Accès refusé" };
        return { ok:true, assisted:Boolean(options.assisted), organisationId:org, user:{ id:"actor" }, admin };
      },
    },
    "@/lib/dailyFormationCorrections": loadTypeScript("lib/dailyFormationCorrections.ts"),
  }, { Buffer, Response });

  const admin = {
    from(table) {
      const filters = {};
      let fields;
      return {
        select(value) { fields = value; return this; },
        eq(key,value) { filters[key] = value; return this; },
        neq(key,value) { filters[key] = ["not",value]; return this; },
        async maybeSingle() {
          calls.push(["read",table,fields,{...filters}]);
          if (table === "daily_formations") return {data: filters.id === formation && filters.organisation_id === org ? {id:formation} : null};
          const row = stored.get(filters.kind);
          return { data: row ? {pdf:row.pdf} : null };
        },
        async upsert(value, settings) {
          calls.push(["write",table,value,settings]);
          stored.set(value.kind, value);
          return {};
        },
        then(done) {
          calls.push(["list",table,fields,{...filters}]);
          return Promise.resolve({ data: [...stored.values()].map(({kind, updated_at})=>({kind,updated_at})) }).then(done);
        },
      };
    },
  };
  return { calls, route, stored };
}

const url = (id = formation, kind = "") => `${base}/api/client/daily/formations/corriges?formation=${id}${kind ? `&kind=${kind}` : ""}`;
const put = (id, kind, body = fixturePdf, headers = {}) => new Request(url(id, kind),
  { method:"PUT", headers: { origin:base, "content-type":"application/pdf", ...headers }, body });

test("deux références privées indépendantes, téléchargement en pièce jointe et liste sans contenu", async () => {
  const { calls, stored, route } = fixture();
  for (const [kind, suffix] of [["positioning","- A"],["final_assessment","- B"]]) {
    const saved = await route.PUT(put(formation,kind,fixturePdf + suffix));
    assert.equal(saved.status,200);
    assert.deepEqual(Object.keys(await saved.json()).sort(),["kind","updated_at"]);
    const downloaded = await route.GET(new Request(url(formation,kind)));
    assert.equal(downloaded.status,200);
    assert.equal(downloaded.headers.get("cache-control"),"private, no-store");
    assert.match(downloaded.headers.get("content-disposition"),/^attachment; filename="corrige-/);
    assert.equal(await downloaded.text(),fixturePdf + suffix);
  }
  assert.equal(stored.size,2);
  assert.match(stored.get("positioning").pdf,/^\\x255044462d/);
  const updated = await route.PUT(put(formation,"final_assessment",fixturePdf + " - C"));
  assert.equal(updated.status,200);
  assert.equal(stored.size,2);
  assert.equal(await (await route.GET(new Request(url(formation,"positioning")))).text(),fixturePdf + "- A");
  const metadata = await (await route.GET(new Request(url()))).json();
  assert.equal(metadata.corrections.length,2);
  assert.ok(metadata.corrections.every((row)=>Object.keys(row).sort().join() === "kind,updated_at"));
  assert.ok(calls.filter(([op])=>op === "write").every(([,table,row,opts]) =>
    table === "daily_private_formation_corrections" && row.formation_id === formation && row.organisation_id === org &&
    opts.onConflict === "organisation_id,formation_id,kind"));
});

test("non connecté, rôles sans droit, délégation ou mauvaise organisation : aucun accès au fichier", async () => {
  for (const options of [{denied:401}, {denied:403}, {assisted:true}]) {
    const {calls,route} = fixture(options);
    assert.equal((await route.GET(new Request(url(formation,"positioning")))).status, options.denied ?? 403);
    assert.equal((await route.PUT(put(formation,"positioning"))).status, options.denied ?? 403);
    assert.ok(calls.every(([op])=>op === "auth"));
  }
  const {calls,route} = fixture();
  assert.equal((await route.GET(new Request(url(formation,"positioning")+"&assistanceToken=fixture"))).status,403);
  assert.equal((await route.GET(new Request(url(otherFormation,"positioning")))).status,404);
  assert.equal((await route.PUT(put(otherFormation,"positioning"))).status,404);
  assert.ok(calls.every(([op,table]) => op === "auth" || table === "daily_formations"));
});

test("refuse l’écriture externe, le type inattendu et les gros fichiers même sans longueur annoncée", async () => {
  const { calls, route } = fixture();
  assert.equal((await route.PUT(put(formation,"positioning",fixturePdf,{origin:"https://externe.test"}))).status,403);
  assert.equal((await route.PUT(put(formation,"bad"))).status,400);
  assert.equal((await route.PUT(put(formation,"positioning",fixturePdf,{"content-type":"text/plain"}))).status,415);
  assert.equal((await route.PUT(put(formation,"positioning","pas un PDF"))).status,415);
  assert.equal((await route.PUT(put(formation,"positioning",fixturePdf,{"content-length":"2097153"}))).status,413);
  assert.equal((await route.PUT(put(formation,"positioning",fixturePdf + "x".repeat(2097153)))).status,413);
  assert.equal((await route.PUT(put(formation,"positioning"))).status,200);
  assert.equal(calls.filter(([op]) => op === "write").length,1);
});

test("la migration conserve l’isolation Postgres et refuse rôle public, OF différent ou mauvais type", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.daily_formations(id uuid primary key, organisation_id uuid);");
    await db.query("insert into public.daily_formations values ($1,$2)",[formation,org]);
    await db.exec(readFileSync(migrations,"utf8"));
    for (const role of ["anon","authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.exec("select * from public.daily_private_formation_corrections"),/permission denied/);
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    const insert = (organisation,kind,pdf=fixturePdf) => db.query(
      "insert into public.daily_private_formation_corrections(organisation_id,formation_id,kind,pdf) values ($1,$2,$3,convert_to($4,'UTF8'))",
      [organisation,formation,kind,pdf]);
    await insert(org,"positioning");
    await insert(org,"final_assessment");
    await assert.rejects(insert(otherOrg,"positioning"),/foreign key/);
    await assert.rejects(insert(org,"public"),/check constraint/);
    await assert.rejects(insert(org,"positioning","Not a PDF"),/check constraint/);
    assert.equal((await db.query("select kind from public.daily_private_formation_corrections")).rows.length,2);
    await db.exec("reset role");
    await assert.rejects(db.query("delete from public.daily_formations where id=$1",[formation]),/foreign key/);
  } finally { await db.close(); }
});

test("les surfaces candidature, preuves et partages ne lisent pas le nouveau stockage", () => {
  for (const path of [
    "app/api/daily-registration/[token]/route.ts",
    "app/api/daily-portal/[token]/assessment/route.ts",
    "app/api/daily-portal/[token]/document/route.ts",
  ]) assert.doesNotMatch(readFileSync(path,"utf8"),/formations\/corriges|daily_private_formation_corrections/);
  const editor = readFileSync("app/client/daily/formations/evaluation/page.tsx","utf8");
  assert.match(editor,/DailyPrivateFormationCorrections key=\{selected.id\} formationId=\{selected.id\}/);
});
