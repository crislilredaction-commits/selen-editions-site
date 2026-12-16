import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("les nouvelles saisies privées sont exclues de l’accès direct, sans retirer le registre historique", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role authenticated; create role service_role bypassrls;
      create table public.daily_quality_actions (id int, source_type text);
      alter table public.daily_quality_actions enable row level security;
      create policy fixture_existing_grant on public.daily_quality_actions for all to authenticated using (true) with check (true);
      grant select, insert, update, delete on public.daily_quality_actions to authenticated, service_role;
      insert into public.daily_quality_actions values (1, null), (2, 'quality_register'), (3, 'session_quality_report');`);
    const migration = await readFile(new URL("../supabase/migrations/20261216164000_daily_private_session_quality_reports.sql", import.meta.url), "utf8");
    await db.exec(migration);
    await db.exec("set role authenticated");
    assert.deepEqual((await db.query("select id from public.daily_quality_actions order by id")).rows.map(row => row.id), [1, 2]);
    await assert.rejects(() => db.exec("insert into public.daily_quality_actions values (4, 'session_quality_report')"), /row-level security/);
    await db.exec("reset role; set role service_role");
    assert.deepEqual((await db.query("select id from public.daily_quality_actions order by id")).rows.map(row => row.id), [1, 2, 3]);
  } finally { await db.close(); }
});
